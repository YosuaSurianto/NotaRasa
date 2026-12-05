import type { MarketPrice, PriceLayer, UnitType } from '../types/notarasa';

/**
 * Snapshot harga pasar Jogja, tanggal data 2 Des 2026 (SCRUM-7).
 * TIDAK ada scraping live: portal berbasis JavaScript tanpa API resmi dan syarat
 * pemakaian datanya tidak ditemukan. Angka di sini disalin tangan sekali, lalu
 * dibekukan dengan sumber, pasar, dan tanggal per bahan.
 *
 * Sumber:
 * - hargapangan.jogjakota.go.id (Pasar Beringharjo dan Pasar Prawirotaman),
 *   status "Terverifikasi", tanggal data 2 Des 2026.
 * - PIHPS BI (bi.go.id/hargapangan), rata-rata DI Yogyakarta, tanggal data 2 Des 2026.
 *
 * Aturan label:
 * - Cabai merah besar Rp50.000 diberi label PIHPS rata-rata DIY, BUKAN Beringharjo.
 *   Alasan kartu SCRUM-7: Beringharjo 26 Nov masih Rp36.000-37.000 (lonjakan sehari
 *   di Beringharjo bukan tren). CATATAN: angka rata-rata DIY ini belum diverifikasi
 *   independen lewat API PIHPS (endpoint grid menolak koneksi). Cek manual di
 *   bi.go.id/hargapangan sebelum dipakai di slide.
 * - Beras Rp14.000 adalah Beras Cap C4 (medium) Pasar Prawirotaman. Di Beringharjo
 *   Cap C4 Rp13.500, jadi 5 kg tidak akan menghasilkan Rp70.000.
 * - Bawang merah dan minyak untuk Nasi Ayam Bakar dipecah jadi 2 baris yang jumlahnya
 *   tetap Rp39.000: bawang merah 0,5 kg x Rp30.000 (Prawirotaman) = Rp15.000 dan
 *   minyak goreng kemasan 1,2 liter x Rp20.000 (Beringharjo) = Rp24.000. Jumlah 1,2 liter
 *   dihitung mundur agar totalnya tepat Rp39.000, bukan takaran dari pemilik.
 * - Box biasa Rp500, box premium Rp1.500, bumbu/gas Rp20.000, dan semua bahan di bawah
 *   garis "estimasi" tidak punya sumber: layer ESTIMASI (kuning).
 *
 * Satu baris per ingredientId. Harga per `unit` (kg, liter, pcs, atau paket).
 */

const PORTAL = 'hargapangan.jogjakota.go.id';
const SNAPSHOT_DATE = '2026-12-02';

interface PriceSource {
  source: string;
  market: string;
  sourceDate: string;
  priceLayer: PriceLayer;
  sourceLabel: string;
}

const BERINGHARJO: PriceSource = {
  source: PORTAL,
  market: 'Pasar Beringharjo',
  sourceDate: SNAPSHOT_DATE,
  priceLayer: 'PORTAL_RESMI',
  sourceLabel: 'Beringharjo (2 Des 2026)',
};
const PRAWIROTAMAN: PriceSource = {
  source: PORTAL,
  market: 'Pasar Prawirotaman',
  sourceDate: SNAPSHOT_DATE,
  priceLayer: 'PORTAL_RESMI',
  sourceLabel: 'Prawirotaman (2 Des 2026)',
};
const PIHPS_DIY: PriceSource = {
  source: 'PIHPS BI (bi.go.id/hargapangan)',
  market: 'Rata-rata DIY',
  sourceDate: SNAPSHOT_DATE,
  priceLayer: 'PORTAL_RESMI',
  sourceLabel: 'PIHPS BI rata-rata DIY (2 Des 2026)',
};
const ESTIMASI_TIM: PriceSource = {
  source: 'Estimasi tim',
  market: 'Estimasi tim',
  sourceDate: '',
  priceLayer: 'ESTIMASI',
  sourceLabel: 'Estimasi tim (belum ada sumber)',
};

function row(
  ingredientId: string,
  name: string,
  unit: UnitType,
  pricePerUnit: number,
  src: PriceSource,
): MarketPrice {
  return { ingredientId, name, unit, pricePerUnit, ...src };
}

export const MARKET_PRICES_JOGJA: readonly MarketPrice[] = [
  // --- Lapis 1: portal resmi dan PIHPS ---
  row('ayam-karkas', 'Daging ayam ras karkas', 'kg', 34000, BERINGHARJO),
  row('beras', 'Beras Cap C4 (medium)', 'kg', 14000, PRAWIROTAMAN),
  row('cabai-merah-besar', 'Cabai merah besar', 'kg', 50000, PIHPS_DIY),
  row('cabai-rawit-merah', 'Cabai rawit merah', 'kg', 65000, BERINGHARJO),
  row('bawang-putih', 'Bawang putih kating', 'kg', 36000, BERINGHARJO),
  row('bawang-merah', 'Bawang merah', 'kg', 30000, PRAWIROTAMAN),
  row('minyak-goreng-premium', 'Minyak goreng kemasan premium', 'liter', 20000, BERINGHARJO),
  row('minyak-goreng', 'Minyakita', 'liter', 15700, BERINGHARJO),
  row('telur-ayam', 'Telur ayam ras', 'kg', 26000, BERINGHARJO),
  row('gula-pasir', 'Gula pasir', 'kg', 17500, BERINGHARJO),
  row('tepung-terigu', 'Tepung terigu', 'kg', 12000, BERINGHARJO),

  // --- Lapis 3: estimasi (kuning, wajib dikonfirmasi pemilik) ---
  row('box-biasa', 'Box mika biasa', 'pcs', 500, ESTIMASI_TIM),
  row('box-premium', 'Box kraft premium', 'pcs', 1500, ESTIMASI_TIM),
  row('paket-bumbu-gas', 'Paket bumbu dan gas', 'paket', 20000, ESTIMASI_TIM),
  row('santan', 'Santan kelapa', 'liter', 18000, ESTIMASI_TIM),
  row('kunyit', 'Kunyit', 'kg', 20000, ESTIMASI_TIM),
  row('paket-bumbu-nasi-kuning', 'Paket bumbu nasi kuning', 'paket', 25000, ESTIMASI_TIM),
  row('kue-tradisional', 'Kue tradisional (lemper, risoles, dll)', 'pcs', 2500, ESTIMASI_TIM),
  row('air-mineral-gelas', 'Air mineral gelas', 'pcs', 700, ESTIMASI_TIM),
  row('margarin', 'Margarin', 'kg', 40000, ESTIMASI_TIM),
  row('coklat-batang', 'Coklat batang masak', 'kg', 70000, ESTIMASI_TIM),
  row('keju-cheddar', 'Keju cheddar', 'kg', 120000, ESTIMASI_TIM),
  row('box-hampers', 'Box hampers + pita', 'pcs', 12000, ESTIMASI_TIM),
];

/** Pencarian cepat harga per ingredientId. */
export const MARKET_PRICE_BY_ID: ReadonlyMap<string, MarketPrice> = new Map(
  MARKET_PRICES_JOGJA.map((p) => [p.ingredientId, p]),
);
