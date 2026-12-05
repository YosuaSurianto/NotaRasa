/**
 * Validasi nilai pesanan yang murni dan tanpa dependensi. Dipakai bersama oleh engine
 * (gerbang manusia) dan penjaga AI (grounding), supaya satu aturan dipakai di semua jalur.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3])\.[0-5]\d WIB$/;

export const MAX_QUANTITY = 10_000;
export const MIN_PRICE_PER_BOX = 1_000;
export const MAX_PRICE_PER_BOX = 10_000_000;

/** "2026-12-12" yang nyata di kalender (2026-02-30 dan 2026-13-01 ditolak). */
export function isRealDate(iso: string): boolean {
  if (typeof iso !== 'string' || !DATE_RE.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** "08.00 WIB" dengan jam 00-23 dan menit 00-59. */
export function isValidTime(s: string): boolean {
  return typeof s === 'string' && TIME_RE.test(s);
}

/** Hari dalam minggu 0 (Minggu) sampai 6 (Sabtu) dari tanggal ISO yang nyata. */
export function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Selisih hari kalender (b - a) antara dua tanggal ISO nyata. */
export function daysBetween(aIso: string, bIso: string): number {
  const [ay, am, ad] = aIso.split('-').map(Number);
  const [by, bm, bd] = bIso.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** Tanggal hari ini menurut WIB (UTC+7), walau server berjalan di UTC. */
export function todayWibIso(now: Date): string {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Jumlah box yang masuk akal: bilangan bulat 1 sampai MAX_QUANTITY. */
export function isValidQuantity(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= MAX_QUANTITY;
}

/** Harga per box yang masuk akal: bilangan bulat rupiah dalam rentang wajar. */
export function isValidPricePerBox(n: number): boolean {
  return Number.isInteger(n) && n >= MIN_PRICE_PER_BOX && n <= MAX_PRICE_PER_BOX;
}
