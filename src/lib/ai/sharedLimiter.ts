import { createRateLimiter } from './rateLimit';

/**
 * Batas laju yang sama untuk semua endpoint AI (/api/extract dan /api/parse-recipe):
 * 12 per menit per IP (validasi + upload) dan 25 per menit global (hanya yang benar-benar memanggil AI),
 * cukup longgar untuk beberapa juri di WiFi venue yang sama sekaligus mendekati batas 15 RPM free tier.
 *
 * Catatan jujur: Next.js boleh membundel tiap route terpisah, jadi instance ini belum tentu satu objek
 * di memori yang sama antar route, dan di serverless memori tidak dibagi antar instance. Ini pengaman
 * kasar, bukan jaminan. Perlindungan kuota yang sebenarnya adalah memisahkan key dev dan key demo
 * serta menambahkan Custom WAF Rate Limit di Vercel Firewall.
 */
export const aiLimiter = createRateLimiter({ windowMs: 60_000, perIp: 12, global: 25 });
