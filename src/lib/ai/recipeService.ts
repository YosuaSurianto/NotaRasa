import { z } from 'zod';
import type { ExtractErrorCode, ExtractMeta, ParseRecipeResponse } from '../../types/notarasa';
import { boundaryOf, countParts, filesOf, isSameOrigin, readBodyLimited, readMedia } from './multipart';
import { buildRecipeRequest, RECIPE_LIMITS } from './recipeParser';
import { clientIp, type RateLimiter } from './rateLimit';
import { createProvider, getAiMode, toMetaAttempts, type AIProvider } from './provider';
import type { MediaInput } from './prompts';

/**
 * Logika /api/parse-recipe (SCRUM-18). route.ts hanya membungkus fungsi ini.
 *
 * Kontrak sama dengan /api/extract: respons SELALU JSON ParseRecipeResponse, tidak pernah teks
 * error mentah atau pesan penyedia AI. Kegagalan AI atau gangguan server menjadi
 * { ok:false, fallback:'MANUAL' } berstatus 200. Kesalahan input memakai status 400, 413, 415.
 * Hasil ok:true adalah DRAF: tampilkan untuk dicek pemilik, lalu simpan lewat upsertRecipe.
 *
 * Form (multipart/form-data):
 *   text        kalimat resep santai (opsional bila ada foto)
 *   photo       0 atau 1 foto catatan resep
 *   existingIds opsional, JSON ["id-resep", ...] supaya id baru tidak menimpa resep lain
 */

const MiB = 1024 * 1024;

export const PARSE_RECIPE_LIMITS = {
  maxPhotos: 1,
  maxFileBytes: 3.5 * MiB,
  maxRequestBytes: 4 * MiB,
  maxParts: 8,
  readTimeoutMs: 15_000,
  totalBudgetMs: 55_000,
} as const;

const ExistingIdsSchema = z
  .array(z.string().trim().regex(/^[A-Za-z0-9_-]{1,80}$/))
  .max(RECIPE_LIMITS.maxExistingIds);

export interface ParseRecipeDeps {
  provider?: AIProvider;
  /** Satu baris JSON per permintaan (tanpa isi teks resep atau key). */
  log?: (line: string) => void;
  readTimeoutMs?: number;
  limiter?: RateLimiter;
}

const USER_MESSAGES: Record<ExtractErrorCode, string> = {
  NO_API_KEY: 'Layanan AI belum dikonfigurasi. Isi resep secara manual di halaman Resep.',
  AUTH: 'Layanan AI menolak akses. Isi resep secara manual di halaman Resep.',
  ALL_MODELS_FAILED: 'AI sedang sibuk atau tidak merespons. Isi resep secara manual di halaman Resep.',
  PROVIDER_NOT_CONFIGURED: 'Penyedia AI belum dikonfigurasi. Isi resep secara manual di halaman Resep.',
  FORBIDDEN_ORIGIN: 'Permintaan dari situs lain tidak diizinkan.',
  RATE_LIMITED: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi, atau isi resep secara manual.',
  INVALID_INPUT: 'Input tidak valid.',
  PAYLOAD_TOO_LARGE: 'Foto terlalu besar. Kompres foto hingga di bawah 3,5 MB.',
  UNSUPPORTED_MEDIA: 'Format foto tidak didukung. Gunakan JPG, PNG, WebP, atau HEIC.',
  INTERNAL: 'Terjadi gangguan di server. Isi resep secara manual di halaman Resep.',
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
  INTERNAL: 200,
};

function json(body: ParseRecipeResponse, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

const INTERNAL_AI_CODES: ReadonlySet<ExtractErrorCode> = new Set([
  'NO_API_KEY',
  'AUTH',
  'PROVIDER_NOT_CONFIGURED',
  'INTERNAL',
]);

function isProdEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

function failure(
  code: ExtractErrorCode,
  latencyMs: number,
  attempts: ExtractMeta['attempts'] = [],
  detail?: string,
): { response: Response; code: ExtractErrorCode } {
  const redact = isProdEnv();
  const publicCode: ExtractErrorCode = redact && INTERNAL_AI_CODES.has(code) ? 'ALL_MODELS_FAILED' : code;
  const meta: ExtractMeta = {
    modelUsed: null,
    source: 'MANUAL_FALLBACK',
    latencyMs,
    attempts: redact ? [] : attempts,
    errorCode: publicCode,
  };
  const reason = detail ? `${USER_MESSAGES[publicCode]} ${detail}` : USER_MESSAGES[publicCode];
  return { response: json({ ok: false, fallback: 'MANUAL', reason, meta }, STATUS[publicCode]), code };
}

export async function handleParseRecipe(request: Request, deps: ParseRecipeDeps = {}): Promise<Response> {
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  const log = deps.log ?? ((line: string) => console.info(line));
  let outcome: { response: Response; code?: ExtractErrorCode } | undefined;
  let modelUsed: string | null = null;
  let attemptsMeta: ExtractMeta['attempts'] = [];
  const stats = { photo: false, ingredients: 0, skipped: 0 };

  try {
    outcome = await run();
  } catch {
    outcome = failure('INTERNAL', elapsed());
  }

  log(
    JSON.stringify({
      evt: 'parse-recipe',
      ok: outcome.code === undefined,
      modelUsed,
      latencyMs: elapsed(),
      attempts: attemptsMeta,
      errorCode: outcome.code ?? null,
      mode: getAiMode(),
      ...stats,
    }),
  );
  return outcome.response;

  async function run(): Promise<{ response: Response; code?: ExtractErrorCode }> {
    if (!isSameOrigin(request)) return failure('FORBIDDEN_ORIGIN', elapsed());

    const ipKey = clientIp(request.headers);
    const ipDecision = deps.limiter?.checkIp ? deps.limiter.checkIp(ipKey) : deps.limiter?.check(ipKey);
    if (ipDecision && !ipDecision.allowed) {
      const limited = failure('RATE_LIMITED', elapsed());
      limited.response.headers.set('Retry-After', String(ipDecision.retryAfterSec));
      return limited;
    }

    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > PARSE_RECIPE_LIMITS.maxRequestBytes) {
      return failure('PAYLOAD_TOO_LARGE', elapsed());
    }

    const bodyBytes = await readBodyLimited(request, PARSE_RECIPE_LIMITS.maxRequestBytes, deps.readTimeoutMs ?? PARSE_RECIPE_LIMITS.readTimeoutMs);
    if (bodyBytes === 'TOO_LARGE') return failure('PAYLOAD_TOO_LARGE', elapsed());
    if (bodyBytes === 'TIMEOUT') return failure('INVALID_INPUT', elapsed(), [], 'Upload terlalu lama, coba lagi dengan koneksi yang lebih stabil.');
    // Gagal tertutup: tanpa boundary tunggal yang terbaca, jangan serahkan ke parser lain
    const contentType = request.headers.get('content-type');
    const boundary = boundaryOf(contentType);
    if (!boundary) return failure('INVALID_INPUT', elapsed(), [], 'Kirim sebagai multipart/form-data dengan satu boundary.');
    if (countParts(bodyBytes, boundary, PARSE_RECIPE_LIMITS.maxParts) > PARSE_RECIPE_LIMITS.maxParts) {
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
    if ([...form.keys()].length > PARSE_RECIPE_LIMITS.maxParts) {
      return failure('INVALID_INPUT', elapsed(), [], 'Terlalu banyak bagian dalam form.');
    }

    const rawText = form.get('text');
    if (rawText !== null && typeof rawText !== 'string') {
      return failure('INVALID_INPUT', elapsed(), [], 'Field text harus teks.');
    }
    const text = rawText ?? '';
    if (text.length > RECIPE_LIMITS.maxTextChars) {
      return failure('INVALID_INPUT', elapsed(), [], `Teks resep terlalu panjang (maksimal ${RECIPE_LIMITS.maxTextChars} karakter).`);
    }

    const photoFiles = filesOf(form, 'photo');
    if (photoFiles.length > PARSE_RECIPE_LIMITS.maxPhotos) {
      return failure('INVALID_INPUT', elapsed(), [], 'Maksimal 1 foto catatan resep.');
    }
    stats.photo = photoFiles.length > 0;
    if ((photoFiles[0]?.size ?? 0) > PARSE_RECIPE_LIMITS.maxFileBytes) return failure('PAYLOAD_TOO_LARGE', elapsed());

    if (text.trim() === '' && photoFiles.length === 0) {
      return failure('INVALID_INPUT', elapsed(), [], 'Tulis resepnya atau unggah foto catatan resep.');
    }

    let existingIds: string[] = [];
    const rawIds = form.get('existingIds');
    if (typeof rawIds === 'string' && rawIds.trim() !== '') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawIds);
      } catch {
        return failure('INVALID_INPUT', elapsed(), [], 'Field existingIds bukan JSON yang valid.');
      }
      const checked = ExistingIdsSchema.safeParse(parsed);
      if (!checked.success) {
        return failure('INVALID_INPUT', elapsed(), [], `Field existingIds harus berisi paling banyak ${RECIPE_LIMITS.maxExistingIds} id berupa slug.`);
      }
      existingIds = checked.data;
    }

    const photos: MediaInput[] = [];
    for (const f of photoFiles) {
      const m = await readMedia(f, 'image');
      if (!m) return failure('UNSUPPORTED_MEDIA', elapsed());
      photos.push(m);
    }

    const req = buildRecipeRequest({ text, photos, existingIds });
    req.budgetMs = Math.max(0, PARSE_RECIPE_LIMITS.totalBudgetMs - elapsed());
    req.signal = request.signal;

    // Cek batas global tepat sebelum memanggil AI agar request tidak valid tidak menghabiskan kuota pengguna lain
    if (deps.limiter?.checkGlobal) {
      const globalDecision = deps.limiter.checkGlobal();
      if (!globalDecision.allowed) {
        const limited = failure('RATE_LIMITED', elapsed());
        limited.response.headers.set('Retry-After', String(globalDecision.retryAfterSec));
        return limited;
      }
    }

    const provider = deps.provider ?? createProvider();
    const result = await provider.generateJson(req);
    attemptsMeta = toMetaAttempts(result.attempts);

    if (!result.ok) return failure(result.reason, elapsed(), attemptsMeta);
    modelUsed = result.model;
    const redact = isProdEnv();
    const meta: ExtractMeta = {
      modelUsed: redact ? null : result.model,
      source: 'AI',
      latencyMs: elapsed(),
      attempts: redact ? [] : attemptsMeta,
    };

    // Draf ditolak pemeriksa (contoh jumlah porsi tidak disebut): pesan yang bisa ditindaklanjuti, bukan error teknis
    if (!result.data.ok) {
      const failed: ExtractMeta = { ...meta, source: 'MANUAL_FALLBACK', errorCode: 'INVALID_INPUT' };
      return {
        response: json({ ok: false, fallback: 'MANUAL', reason: result.data.message, meta: failed }, 200),
        code: 'INVALID_INPUT',
      };
    }
    stats.ingredients = result.data.data.recipe.ingredients.length;
    stats.skipped = result.data.data.skipped.length;
    return { response: json({ ok: true, data: result.data.data, meta }, 200) };
  }
}
