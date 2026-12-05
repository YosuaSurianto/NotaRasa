/** Format tampilan gaya Indonesia: titik ribuan, koma desimal. Deterministik, tanpa Intl. */

export function formatThousands(n: number): string {
  const r = Math.round(Math.abs(n));
  return String(r).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** 485050 menjadi "Rp485.050". Negatif menjadi "-Rp1.000". */
export function formatRupiah(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? '-' : ''}Rp${formatThousands(r)}`;
}

/** 0.5 menjadi "0,5". Maksimal maxDigits desimal, nol di belakang dibuang. */
export function formatDecimal(n: number, maxDigits = 2): string {
  const f = 10 ** maxDigits;
  const r = Math.round(n * f) / f;
  return String(r).replace('.', ',');
}

/** 46.11 menjadi "46,1%". */
export function formatPercent(n: number, digits = 1): string {
  return `${n.toFixed(digits).replace('.', ',')}%`;
}
