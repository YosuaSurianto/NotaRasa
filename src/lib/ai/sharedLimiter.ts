import { createRateLimiter } from './rateLimit';

/**
 * Batas laju yang sama untuk semua endpoint AI (/api/extract dan /api/parse-recipe):
 * 20 per menit per IP dan 120 per menit total, longgar supaya banyak juri di satu WiFi tidak saling memblokir.
 *
 * Catatan jujur: Next.js boleh membundel tiap route terpisah, jadi instance ini belum tentu satu objek
 * di memori yang sama antar route, dan di serverless memori tidak dibagi antar instance. Ini pengaman
 * kasar, bukan jaminan. Perlindungan kuota yang sebenarnya adalah memisahkan key dev dan key demo.
 */
export const aiLimiter = createRateLimiter({ windowMs: 60_000, perIp: 20, global: 120 });
