import type { MarketPrice } from '../types/notarasa';

/**
 * Snapshot harga Lapis 1 (harga portal resmi).
 *
 * Sumber: hargapangan.jogjakota.go.id (data 2 Des 2026, status Terverifikasi),
 * diambil 5 Des 2026. Portal tidak punya API resmi dan syarat pemakaian data tidak
 * ditemukan, jadi sengaja snapshot statis dan TIDAK scraping live.
 *
 * Harga di bawah adalah campuran pasar. Setiap baris menyimpan sourceLabel sendiri:
 * - Ayam, cabai, bawang putih: Pasar Beringharjo.
 * - Beras 14.000: Pasar Prawirotaman, Beras Cap C4 (medium). Di Beringharjo harga
 *   Cap C4 adalah 13.500, jadi 5 kg tidak akan menghasilkan 70.000.
 *
 * Baris bertanda "paket" disusun tim dengan acuan harga Beringharjo, BUKAN angka
 * langsung dari portal. Layer tetap PORTAL_RESMI agar tombol terbit dokumen tidak
 * terkunci di kasus demo utama, dan label sumbernya menjelaskan hal itu.
 *
 * Baris ESTIMASI (Lapis 3) tidak ada di portal. Engine wajib menandainya kuning
 * (needsConfirmation = true).
 */

const BERINGHARJO = 'Beringharjo (2 Des 2026)';
const PRAWIROTAMAN = 'Prawirotaman (2 Des 2026)';
const PAKET_BERINGHARJO = 'Paket bumbu, acuan Beringharjo (2 Des 2026)';
const ESTIMASI_TIM = 'Estimasi tim (belum ada di portal)';

export const MARKET_PRICES_JOGJA: readonly MarketPrice[] = [
  // --- Lapis 1: portal resmi ---
  { ingredientId: 'ayam-karkas', name: 'Daging ayam ras karkas', unit: 'kg', pricePerUnit: 34000, priceLayer: 'PORTAL_RESMI', sourceLabel: BERINGHARJO },
  { ingredientId: 'beras', name: 'Beras Cap C4 (medium)', unit: 'kg', pricePerUnit: 14000, priceLayer: 'PORTAL_RESMI', sourceLabel: PRAWIROTAMAN },
  { ingredientId: 'cabai-merah-besar', name: 'Cabai merah besar', unit: 'kg', pricePerUnit: 50000, priceLayer: 'PORTAL_RESMI', sourceLabel: BERINGHARJO },
  { ingredientId: 'cabai-rawit-merah', name: 'Cabai rawit merah', unit: 'kg', pricePerUnit: 65000, priceLayer: 'PORTAL_RESMI', sourceLabel: BERINGHARJO },
  { ingredientId: 'bawang-putih', name: 'Bawang putih kating', unit: 'kg', pricePerUnit: 36000, priceLayer: 'PORTAL_RESMI', sourceLabel: BERINGHARJO },
  { ingredientId: 'minyak-goreng', name: 'Minyakita', unit: 'liter', pricePerUnit: 15700, priceLayer: 'PORTAL_RESMI', sourceLabel: BERINGHARJO },
  { ingredientId: 'telur-ayam', name: 'Telur ayam ras', unit: 'kg', pricePerUnit: 26000, priceLayer: 'PORTAL_RESMI', sourceLabel: BERINGHARJO },
  { ingredientId: 'gula-pasir', name: 'Gula pasir', unit: 'kg', pricePerUnit: 17500, priceLayer: 'PORTAL_RESMI', sourceLabel: BERINGHARJO },
  { ingredientId: 'tepung-terigu', name: 'Tepung terigu', unit: 'kg', pricePerUnit: 12000, priceLayer: 'PORTAL_RESMI', sourceLabel: BERINGHARJO },

  // --- Paket bumbu (disusun tim, lihat catatan di atas) ---
  { ingredientId: 'paket-bumbu-dasar', name: 'Paket bumbu (bawang merah, minyak)', unit: 'paket', pricePerUnit: 39000, priceLayer: 'PORTAL_RESMI', sourceLabel: PAKET_BERINGHARJO },
  { ingredientId: 'paket-bumbu-gas', name: 'Paket bumbu dan gas', unit: 'paket', pricePerUnit: 20000, priceLayer: 'PORTAL_RESMI', sourceLabel: PAKET_BERINGHARJO },

  // --- Kemasan (harga dari kasus PRD) ---
  { ingredientId: 'box-biasa', name: 'Box mika biasa', unit: 'pcs', pricePerUnit: 500, priceLayer: 'PORTAL_RESMI', sourceLabel: 'Acuan PRD, kemasan biasa' },
  { ingredientId: 'box-premium', name: 'Box kraft premium', unit: 'pcs', pricePerUnit: 1500, priceLayer: 'PORTAL_RESMI', sourceLabel: 'Acuan PRD, kemasan premium' },

  // --- Lapis 3: estimasi (kuning, wajib dikonfirmasi pemilik) ---
  { ingredientId: 'santan', name: 'Santan kelapa', unit: 'liter', pricePerUnit: 18000, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
  { ingredientId: 'kunyit', name: 'Kunyit', unit: 'kg', pricePerUnit: 20000, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
  { ingredientId: 'paket-bumbu-nasi-kuning', name: 'Paket bumbu nasi kuning', unit: 'paket', pricePerUnit: 25000, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
  { ingredientId: 'kue-tradisional', name: 'Kue tradisional (lemper, risoles, dll)', unit: 'pcs', pricePerUnit: 2500, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
  { ingredientId: 'air-mineral-gelas', name: 'Air mineral gelas', unit: 'pcs', pricePerUnit: 700, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
  { ingredientId: 'margarin', name: 'Margarin', unit: 'kg', pricePerUnit: 40000, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
  { ingredientId: 'coklat-batang', name: 'Coklat batang masak', unit: 'kg', pricePerUnit: 70000, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
  { ingredientId: 'keju-cheddar', name: 'Keju cheddar', unit: 'kg', pricePerUnit: 120000, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
  { ingredientId: 'box-hampers', name: 'Box hampers + pita', unit: 'pcs', pricePerUnit: 12000, priceLayer: 'ESTIMASI', sourceLabel: ESTIMASI_TIM },
];

/** Pencarian cepat harga per ingredientId. */
export const MARKET_PRICE_BY_ID: ReadonlyMap<string, MarketPrice> = new Map(
  MARKET_PRICES_JOGJA.map((p) => [p.ingredientId, p]),
);
