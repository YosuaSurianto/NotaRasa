import { z } from 'zod';
import { DEFAULT_RECIPES } from '../../data/defaultRecipes';
import type { ExtractErrorCode, ExtractMeta, ExtractResponse } from '../../types/notarasa';
import { todayWibIso } from '../engine/validation';
import { sniffMedia, toBase64, type MediaKind } from './media';
import { clientIp, type RateLimiter } from './rateLimit';
import { buildExtractRequest, type MediaInput, type RecipeRef } from './prompts';
import { createProvider, getAiMode, toMetaAttempts, type AIProvider } from './provider';

/**
 * Logika /api/extract (SCRUM-12). route.ts hanya membungkus fungsi ini, karena file route
 * di Next.js tidak boleh mengekspor selain method HTTP dan config segmen.
 *
 * Kontrak untuk UI: respons SELALU berupa ExtractResponse (JSON), tidak pernah teks error
 * mentah, tidak pernah meneruskan pesan penyedia AI. Kegagalan AI jadi
 * { ok:false, fallback:'MANUAL' } berstatus 200. Kesalahan input (terlalu besar, format
 * salah) memakai badan JSON yang sama dengan status 400, 413, atau 415, sehingga klien
 * cukup selalu membaca JSON lalu memeriksa ok.
 *
 * Form (multipart/form-data):
 *   chat        teks chat WhatsApp (opsional bila ada screenshot atau voice note)
 *   screenshots 0 sampai 3 gambar
 *   receipt     0 atau 1 foto nota belanja
 *   voiceNote   0 atau 1 audio
 *   recipes     opsional, JSON [{id,name}] untuk resep kustom, bawaan = 4 master resep
 */

const MiB = 1024 * 1024;

export const EXTRACT_LIMITS = {
  maxScreenshots: 3,
  maxReceipts: 1,
  /** Batas VN dari PRD. */
  maxVoiceNoteBytes: 1.5 * MiB,
  /** Total semua file, batas PRD (anti 413 Vercel Hobby 4,5 MB). */
  maxTotalFileBytes: 3.5 * MiB,
  /** Header Content-Length yang masih diproses, cadangan untuk field teks dan batas multipart. */
  maxRequestBytes: 4 * MiB,
  maxChatChars: 20_000,
  maxRecipes: 30,
  /** Jumlah part multipart yang wajar (chat, 3 screenshot, nota, VN, recipes, dan sedikit cadangan). */
  maxParts: 24,
  /** Batas waktu membaca upload, mencegah klien menetes data pelan-pelan. */
  readTimeoutMs: 15_000,
  /** maxDuration route (60 dtk) dikurangi cadangan 5 dtk: anggaran seluruh permintaan. */
  totalBudgetMs: 55_000,
} as const;

const RecipesFieldSchema = z
  .array(
    z.object({
      // id berupa slug: tanpa tanda kutip atau spasi, tidak bisa menyisipkan teks ke prompt
      id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,80}$/),
      name: z.string().trim().min(1).max(120),
    }),
  )
  .min(1)
  .max(EXTRACT_LIMITS.maxRecipes);

export interface ExtractDeps {
  provider?: AIProvider;
  now?: () => Date;
  /** Satu baris JSON per permintaan (tanpa isi chat, nama, atau key). */
  log?: (line: string) => void;
  /** Untuk test: timpa batas waktu baca upload. */
  readTimeoutMs?: number;
  /** Pembatas laju per IP dan global. Tanpa ini tidak ada pembatasan (dipakai test). */
  limiter?: RateLimiter;
}

const USER_MESSAGES: Record<ExtractErrorCode, string> = {
  NO_API_KEY: 'Layanan AI belum dikonfigurasi. Isi pesanan secara manual di Langkah 2.',
  AUTH: 'Layanan AI menolak akses. Isi pesanan secara manual di Langkah 2.',
  ALL_MODELS_FAILED: 'AI sedang sibuk atau tidak merespons. Isi pesanan secara manual di Langkah 2.',
  PROVIDER_NOT_CONFIGURED: 'Penyedia AI belum dikonfigurasi. Isi pesanan secara manual di Langkah 2.',
  FORBIDDEN_ORIGIN: 'Permintaan dari situs lain tidak diizinkan.',
  RATE_LIMITED: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi, atau isi pesanan secara manual di Langkah 2.',
  INVALID_INPUT: 'Input tidak valid.',
  PAYLOAD_TOO_LARGE: 'File terlalu besar. Kompres foto dan pastikan total di bawah 3,5 MB, voice note di bawah 1,5 MB.',
  UNSUPPORTED_MEDIA: 'Format file tidak didukung. Gunakan JPG, PNG, WebP, HEIC untuk gambar dan OGG, MP3, WAV, M4A untuk audio.',
  INTERNAL: 'Terjadi gangguan di server. Isi pesanan secara manual di Langkah 2.',
};

const STATUS: Record<ExtractErrorCode, number> = {
  NO_API_KEY: 200,
  AUTH: 200,
  ALL_MODELS_FAILED: 200,
  PROVIDER_NOT_CONFIGURED: 200,
  FORBIDDEN_ORIGIN: 403,
  RATE_LIMITED: 429,
  INVALID_INPUT: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA: 415,
  // Gangguan server pun menjadi fallback manual berstatus 200: klien yang menganggap non-2xx sebagai gagal tetap membaca JSON-nya
  INTERNAL: 200,
};

function json(body: ExtractResponse, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function failure(
  code: ExtractErrorCode,
  latencyMs: number,
  attempts: ExtractMeta['attempts'] = [],
  detail?: string,
): { response: Response; code: ExtractErrorCode } {
  const meta: ExtractMeta = { modelUsed: null, source: 'MANUAL_FALLBACK', latencyMs, attempts, errorCode: code };
  const reason = detail ? `${USER_MESSAGES[code]} ${detail}` : USER_MESSAGES[code];
  return { response: json({ ok: false, fallback: 'MANUAL', reason, meta }, STATUS[code]), code };
}

interface FileLike {
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

function isFile(v: FormDataEntryValue | null): v is File {
  return typeof v === 'object' && v !== null && typeof (v as unknown as FileLike).arrayBuffer === 'function';
}

/** Field file kosong (input file tanpa pilihan) dikirim browser sebagai File berukuran 0: anggap tidak ada. */
function filesOf(form: FormData, name: string): File[] {
  return form.getAll(name).filter(isFile).filter((f) => f.size > 0);
}

/**
 * Tolak permintaan browser dari situs lain (CSRF dan pemakaian kuota oleh halaman pihak ketiga).
 * Header Origin dikirim browser pada POST lintas-situs dan tidak bisa dipalsukan oleh skrip halaman.
 * Tanpa Origin (curl, server ke server) diizinkan: ini bukan autentikasi, hanya penutup celah browser.
 */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Ambil boundary dari header Content-Type, atau null bila bukan multipart/form-data, boundary
 * tidak ada, tidak terbaca, atau ganda (parser berbeda bisa memilih yang lain). Null = tolak.
 */
function boundaryOf(contentType: string | null): string | null {
  if (!contentType || !/^\s*multipart\/form-data\s*(;|$)/i.test(contentType)) return null;
  const all = [...contentType.matchAll(/boundary=(?:"([^"]+)"|([^;\s]+))/gi)];
  if (all.length !== 1) return null;
  return all[0][1] ?? all[0][2] ?? null;
}

/**
 * Hitung part multipart dari pembatas "--boundary" (tidak peka huruf besar-kecil seperti header),
 * berhenti begitu melewati batas, sebelum parsing penuh. Pembatas penutup ikut terhitung, jadi
 * jumlah part = kemunculan - 1.
 */
function countParts(bytes: Uint8Array, boundary: string): number {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const needle = `--${boundary}`;
  let count = 0;
  let from = 0;
  while (count <= EXTRACT_LIMITS.maxParts + 1) {
    const i = buf.indexOf(needle, from, 'latin1');
    if (i < 0) break;
    count += 1;
    from = i + needle.length;
  }
  return Math.max(0, count - 1);
}

/**
 * Baca body dengan batas ukuran, berhenti begitu melewati batas. Header Content-Length bisa
 * tidak ada (chunked) atau bohong, jadi ukuran sebenarnya dihitung saat membaca.
 */
async function readBodyLimited(request: Request, max: number, timeoutMs: number): Promise<Uint8Array | 'TOO_LARGE' | 'TIMEOUT'> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const left = deadline - Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'TIMEOUT'>((resolve) => {
      timer = setTimeout(() => resolve('TIMEOUT'), Math.max(0, left));
    });
    const step = await Promise.race([reader.read(), timedOut]);
    clearTimeout(timer);
    if (step === 'TIMEOUT') {
      await reader.cancel().catch(() => {});
      return 'TIMEOUT';
    }
    const { done, value } = step;
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return 'TOO_LARGE';
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function readMedia(file: File, expected: MediaKind): Promise<MediaInput | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffMedia(bytes);
  // Isi file yang menentukan, bukan MIME atau nama dari klien
  if (!sniffed || sniffed.kind !== expected) return null;
  return { mimeType: sniffed.mimeType, base64: toBase64(bytes) };
}

export async function handleExtract(request: Request, deps: ExtractDeps = {}): Promise<Response> {
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  const log = deps.log ?? ((line: string) => console.info(line));
  let outcome: { response: Response; code?: ExtractErrorCode } | undefined;
  let modelUsed: string | null = null;
  let attemptsMeta: ExtractMeta['attempts'] = [];
  const counts = { screenshots: 0, receipts: 0, voiceNote: 0, bytes: 0 };

  try {
    outcome = await run();
  } catch {
    // Tidak pernah membocorkan isi error ke klien
    outcome = failure('INTERNAL', elapsed());
  }

  log(
    JSON.stringify({
      evt: 'extract',
      ok: outcome.code === undefined,
      modelUsed,
      latencyMs: elapsed(),
      attempts: attemptsMeta,
      errorCode: outcome.code ?? null,
      mode: getAiMode(),
      files: counts,
    }),
  );
  return outcome.response;

  async function run(): Promise<{ response: Response; code?: ExtractErrorCode }> {
    if (!isSameOrigin(request)) return failure('FORBIDDEN_ORIGIN', elapsed());

    const decision = deps.limiter?.check(clientIp(request.headers));
    if (decision && !decision.allowed) {
      const limited = failure('RATE_LIMITED', elapsed());
      limited.response.headers.set('Retry-After', String(decision.retryAfterSec));
      return limited;
    }

    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > EXTRACT_LIMITS.maxRequestBytes) {
      return failure('PAYLOAD_TOO_LARGE', elapsed());
    }

    const bodyBytes = await readBodyLimited(request, EXTRACT_LIMITS.maxRequestBytes, deps.readTimeoutMs ?? EXTRACT_LIMITS.readTimeoutMs);
    if (bodyBytes === 'TOO_LARGE') return failure('PAYLOAD_TOO_LARGE', elapsed());
    if (bodyBytes === 'TIMEOUT') return failure('INVALID_INPUT', elapsed(), [], 'Upload terlalu lama, coba lagi dengan koneksi yang lebih stabil.');
    // Gagal tertutup: tanpa boundary tunggal yang terbaca, jangan serahkan ke parser lain
    const contentType = request.headers.get('content-type');
    const boundary = boundaryOf(contentType);
    if (!boundary) return failure('INVALID_INPUT', elapsed(), [], 'Kirim sebagai multipart/form-data dengan satu boundary.');
    if (countParts(bodyBytes, boundary) > EXTRACT_LIMITS.maxParts) {
      return failure('INVALID_INPUT', elapsed(), [], 'Terlalu banyak bagian dalam form.');
    }

    let form: FormData;
    try {
      const rebuilt = new Request(request.url, {
        method: 'POST',
        headers: { 'content-type': contentType ?? '' },
        body: bodyBytes as BodyInit,
      });
      form = await rebuilt.formData();
    } catch {
      return failure('INVALID_INPUT', elapsed(), [], 'Kirim sebagai multipart/form-data.');
    }
    // Pertahanan berlapis: jumlah entri hasil parse runtime dicek lagi, apa pun hitungan boundary kita
    if ([...form.keys()].length > EXTRACT_LIMITS.maxParts) {
      return failure('INVALID_INPUT', elapsed(), [], 'Terlalu banyak bagian dalam form.');
    }

    const rawChat = form.get('chat');
    if (rawChat !== null && typeof rawChat !== 'string') {
      return failure('INVALID_INPUT', elapsed(), [], 'Field chat harus teks.');
    }
    const chatText = rawChat ?? '';
    if (chatText.length > EXTRACT_LIMITS.maxChatChars) {
      return failure('INVALID_INPUT', elapsed(), [], `Chat terlalu panjang (maksimal ${EXTRACT_LIMITS.maxChatChars} karakter).`);
    }

    const screenshotFiles = filesOf(form, 'screenshots');
    const receiptFiles = filesOf(form, 'receipt');
    const voiceFiles = filesOf(form, 'voiceNote');
    if (screenshotFiles.length > EXTRACT_LIMITS.maxScreenshots) {
      return failure('INVALID_INPUT', elapsed(), [], `Maksimal ${EXTRACT_LIMITS.maxScreenshots} screenshot.`);
    }
    if (receiptFiles.length > EXTRACT_LIMITS.maxReceipts) {
      return failure('INVALID_INPUT', elapsed(), [], 'Maksimal 1 foto nota.');
    }
    if (voiceFiles.length > 1) {
      return failure('INVALID_INPUT', elapsed(), [], 'Maksimal 1 voice note.');
    }

    // Ukuran dicek dari metadata, sebelum isi file dibaca ke memori
    const all = [...screenshotFiles, ...receiptFiles, ...voiceFiles];
    const totalBytes = all.reduce((sum, f) => sum + f.size, 0);
    counts.screenshots = screenshotFiles.length;
    counts.receipts = receiptFiles.length;
    counts.voiceNote = voiceFiles.length;
    counts.bytes = totalBytes;
    if (totalBytes > EXTRACT_LIMITS.maxTotalFileBytes || (voiceFiles[0]?.size ?? 0) > EXTRACT_LIMITS.maxVoiceNoteBytes) {
      return failure('PAYLOAD_TOO_LARGE', elapsed());
    }

    if (chatText.trim() === '' && screenshotFiles.length === 0 && voiceFiles.length === 0) {
      return failure('INVALID_INPUT', elapsed(), [], 'Isi teks chat, screenshot, atau voice note. Foto nota saja tidak cukup.');
    }

    let recipes: readonly RecipeRef[] = DEFAULT_RECIPES;
    const rawRecipes = form.get('recipes');
    if (typeof rawRecipes === 'string' && rawRecipes.trim() !== '') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawRecipes);
      } catch {
        return failure('INVALID_INPUT', elapsed(), [], 'Field recipes bukan JSON yang valid.');
      }
      const checked = RecipesFieldSchema.safeParse(parsed);
      if (!checked.success) {
        return failure('INVALID_INPUT', elapsed(), [], 'Field recipes harus berisi 1 sampai 30 objek {id, name}.');
      }
      recipes = checked.data;
    }

    const screenshots: MediaInput[] = [];
    for (const f of screenshotFiles) {
      const m = await readMedia(f, 'image');
      if (!m) return failure('UNSUPPORTED_MEDIA', elapsed());
      screenshots.push(m);
    }
    const receipts: MediaInput[] = [];
    for (const f of receiptFiles) {
      const m = await readMedia(f, 'image');
      if (!m) return failure('UNSUPPORTED_MEDIA', elapsed());
      receipts.push(m);
    }
    let voiceNote: MediaInput | undefined;
    if (voiceFiles[0]) {
      const m = await readMedia(voiceFiles[0], 'audio');
      if (!m) return failure('UNSUPPORTED_MEDIA', elapsed());
      voiceNote = m;
    }

    // Tanggal dari jam server (WIB), bukan dari klien: bahan tanggal relatif dan tidak bisa disuntik
    const todayIso = todayWibIso(deps.now?.() ?? new Date());
    const req = buildExtractRequest({ chatText, todayIso, screenshots, receipts, voiceNote, recipes });
    // Sisa waktu setelah upload dibaca, dan pembatalan bila klien memutus koneksi
    req.budgetMs = Math.max(0, EXTRACT_LIMITS.totalBudgetMs - elapsed());
    req.signal = request.signal;

    const provider = deps.provider ?? createProvider();
    const result = await provider.generateJson(req);
    attemptsMeta = toMetaAttempts(result.attempts);

    if (result.ok) {
      modelUsed = result.model;
      const meta: ExtractMeta = { modelUsed: result.model, source: 'AI', latencyMs: elapsed(), attempts: attemptsMeta };
      return { response: json({ ok: true, data: result.data, meta }, 200) };
    }
    return failure(result.reason, elapsed(), attemptsMeta);
  }
}
