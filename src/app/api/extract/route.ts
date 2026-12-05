import { handleExtract } from '../../../lib/ai/extractService';
import { createRateLimiter } from '../../../lib/ai/rateLimit';

/**
 * Batas waktu fungsi Vercel (detik). Rantai model dibatasi anggaran 40 dtk di provider.ts,
 * sisanya untuk membaca upload. Jangan menambah `export const runtime`: tidak didukung
 * saat Cache Components aktif.
 */
export const maxDuration = 60;

// Batas longgar: 20 per menit per IP dan 120 per menit total (banyak juri di satu WiFi tidak saling memblokir)
const limiter = createRateLimiter({ windowMs: 60_000, perIp: 20, global: 120 });

export async function POST(request: Request): Promise<Response> {
  return handleExtract(request, { limiter });
}
