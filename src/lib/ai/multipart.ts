import { sniffMedia, toBase64, type MediaKind } from './media';
import type { MediaInput } from './prompts';

/**
 * Helper permintaan multipart yang dipakai bersama oleh /api/extract dan /api/parse-recipe.
 * Dipindah apa adanya dari extractService.ts supaya kedua endpoint memakai satu salinan kode
 * keamanan (batas ukuran, boundary tunggal, hitung part, cek origin, sniff isi file).
 */

/** Jumlah part multipart yang wajar untuk satu permintaan. */
export const DEFAULT_MAX_PARTS = 24;

interface FileLike {
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export function isFile(v: FormDataEntryValue | null): v is File {
  return typeof v === 'object' && v !== null && typeof (v as unknown as FileLike).arrayBuffer === 'function';
}

/** Field file kosong (input file tanpa pilihan) dikirim browser sebagai File berukuran 0: anggap tidak ada. */
export function filesOf(form: FormData, name: string): File[] {
  return form.getAll(name).filter(isFile).filter((f) => f.size > 0);
}

/**
 * Tolak permintaan lintas-situs (CSRF dan penyalahgunaan kuota oleh situs/skrip pihak ketiga).
 * - Di production, header Origin wajib ada pada POST agar skrip tanpa Origin tidak bebas menembak AI.
 * - Sec-Fetch-Site (bila dikirim browser) wajib same-origin atau none.
 * - Skema HTTPS dijaga agar Origin HTTP tidak lolos ke endpoint HTTPS.
 * - x-forwarded-host hanya dipercaya saat berjalan di balik proksi Vercel (VERCEL=1).
 */
export function isSameOrigin(request: Request, options?: { requireOrigin?: boolean }): boolean {
  const fetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return false;
  }

  const requireOrigin = options?.requireOrigin ?? process.env.NODE_ENV === 'production';
  const origin = request.headers.get('origin')?.trim();
  if (!origin) return !requireOrigin;

  let parsedOrigin: URL;
  let requestUrl: URL;
  try {
    parsedOrigin = new URL(origin);
    requestUrl = new URL(request.url);
  } catch {
    return false;
  }

  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
    return false;
  }

  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const expectedProto =
    forwardedProto === 'https' || forwardedProto === 'http' ? `${forwardedProto}:` : requestUrl.protocol;
  if (expectedProto === 'https:' && parsedOrigin.protocol !== 'https:') {
    return false;
  }

  const forwardedHost =
    process.env.VERCEL === '1'
      ? request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
      : undefined;
  const expectedHost = forwardedHost || request.headers.get('host')?.trim() || requestUrl.host;
  return parsedOrigin.host.toLowerCase() === expectedHost.toLowerCase();
}

/**
 * Ambil boundary dari header Content-Type, atau null bila bukan multipart/form-data, boundary
 * tidak ada, tidak terbaca, atau ganda (parser berbeda bisa memilih yang lain). Null = tolak.
 */
export function boundaryOf(contentType: string | null): string | null {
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
export function countParts(bytes: Uint8Array, boundary: string, maxParts: number = DEFAULT_MAX_PARTS): number {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const needle = `--${boundary}`;
  let count = 0;
  let from = 0;
  while (count <= maxParts + 1) {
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
export async function readBodyLimited(
  request: Request,
  max: number,
  timeoutMs: number,
): Promise<Uint8Array | 'TOO_LARGE' | 'TIMEOUT'> {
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

/** Isi file yang menentukan jenisnya, bukan MIME atau nama dari klien. Null bila bukan jenis yang diharapkan. */
export async function readMedia(file: File, expected: MediaKind): Promise<MediaInput | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffMedia(bytes);
  if (!sniffed || sniffed.kind !== expected) return null;
  return { mimeType: sniffed.mimeType, base64: toBase64(bytes) };
}
