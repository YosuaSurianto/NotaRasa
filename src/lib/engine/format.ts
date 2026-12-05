import { round2, roundHalfAwayFromZero } from './rounding';

/** Format tampilan gaya Indonesia: titik ribuan, koma desimal. Deterministik, tanpa Intl. */

export function formatThousands(n: number): string {
  const r = Math.abs(roundHalfAwayFromZero(n));
  return String(r).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** 485050 menjadi "Rp485.050". Negatif menjadi "-Rp1.000". NaN dan tak hingga menjadi "Rp0". */
export function formatRupiah(n: number): string {
  const r = roundHalfAwayFromZero(n);
  return `${r < 0 ? '-' : ''}Rp${formatThousands(r)}`;
}

/** 0.5 menjadi "0,5". Maksimal 2 desimal (setengah menjauhi nol), nol di belakang dibuang. */
export function formatDecimal(n: number, maxDigits = 2): string {
  if (maxDigits === 2) return String(round2(n)).replace('.', ',');
  const f = 10 ** maxDigits;
  const r = roundHalfAwayFromZero(n * f) / f;
  return String(r).replace('.', ',');
}

/** 46.11 menjadi "46,1%". */
export function formatPercent(n: number, digits = 1): string {
  return `${(Number.isFinite(n) ? n : 0).toFixed(digits).replace('.', ',')}%`;
}
