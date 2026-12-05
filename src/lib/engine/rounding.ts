/**
 * Pembulatan deterministik, tanpa dependensi. Math.round mentah punya dua jebakan
 * (diverifikasi di Node dan spesifikasi ECMA-262): setengah dibulatkan ke arah +tak hingga
 * (Math.round(-2.5) = -2) dan bisa menghasilkan -0.
 */

/**
 * Bulat ke bilangan bulat, setengah menjauhi nol (2,5 jadi 3 dan -2,5 jadi -3), tidak pernah -0.
 * Nilai tak hingga atau NaN menjadi 0 (masukan seperti itu harus sudah ditolak di hulu).
 */
export function roundHalfAwayFromZero(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const r = Math.sign(x) * Math.round(Math.abs(x));
  return r === 0 ? 0 : r;
}

/**
 * Bulatkan ke maksimal 2 desimal, setengah menjauhi nol.
 * Perkalian x * 100 di floating point sering meleset sedikit di bawah setengah
 * (1,005 * 100 = 100.49999999999999, 2,175 * 100 = 217.49999999999997), jadi hasil kali
 * dibersihkan ke 15 digit signifikan sebelum dibulatkan. Number.EPSILON saja tidak cukup
 * untuk nilai di atas 2 (QA menemukan sekitar 6 persen kasus setengah meleset).
 */
export function round2(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const scaled = Number((Math.abs(x) * 100).toPrecision(15));
  const r = (Math.sign(x) * Math.round(scaled)) / 100;
  return r === 0 ? 0 : r;
}
