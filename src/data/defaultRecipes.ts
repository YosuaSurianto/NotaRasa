import type { Recipe } from '../types/notarasa';

/**
 * 4 resep master Jogja. quantityPerBase adalah takaran untuk basePortions.
 * Skala order: requiredQty = (quantityPerBase / basePortions) * orderQty.
 *
 * Resep 1 (Nasi Ayam Bakar Sambal Bawang) diturunkan dari angka PRD dan HARUS
 * menghasilkan total Rp410.050 sebelum revisi (box biasa, tanpa lalapan) untuk
 * 50 box. Resep 2 sampai 4 adalah DATA CONTOH: takaran belum divalidasi pemilik
 * katering, dan sebagian harga bahannya masih ESTIMASI (kuning).
 *
 * Per box (diskalakan) vs tetap per pesanan (SCRUM-8):
 * - Per box: semua bahan dan kemasan, kecuali yang bertanda fixedPerOrder.
 * - Tetap per pesanan: paket-bumbu-gas di resep 1 (Rp20.000), dan add-on lalapan
 *   (Rp25.000) di addonCatalog.ts.
 *
 * Resep menyertakan box-biasa. Kemasan premium dan add-on dihitung engine dari
 * addonCatalog.ts, bukan ditulis di resep.
 */

export const DEFAULT_RECIPES: readonly Recipe[] = [
  {
    id: 'nasi-ayam-bakar-sambal-bawang',
    name: 'Nasi Ayam Bakar Sambal Bawang',
    basePortions: 50,
    defaultSellPrice: 18000,
    ingredients: [
      { ingredientId: 'ayam-karkas', name: 'Ayam karkas', quantityPerBase: 6, unit: 'kg', stall: 'AYAM_DAGING' },
      { ingredientId: 'beras', name: 'Beras', quantityPerBase: 5, unit: 'kg', stall: 'SEMBAKO' },
      { ingredientId: 'cabai-merah-besar', name: 'Cabai merah besar', quantityPerBase: 0.5, unit: 'kg', stall: 'SAYUR_CABAI' },
      { ingredientId: 'cabai-rawit-merah', name: 'Cabai rawit merah', quantityPerBase: 0.25, unit: 'kg', stall: 'SAYUR_CABAI' },
      { ingredientId: 'bawang-putih', name: 'Bawang putih', quantityPerBase: 0.3, unit: 'kg', stall: 'SAYUR_CABAI' },
      { ingredientId: 'bawang-merah', name: 'Bawang merah', quantityPerBase: 0.5, unit: 'kg', stall: 'SAYUR_CABAI' },
      { ingredientId: 'minyak-goreng-premium', name: 'Minyak goreng kemasan', quantityPerBase: 1.2, unit: 'liter', stall: 'SEMBAKO' },
      // Tetap per pesanan, bukan per box (SCRUM-8): Rp20.000 berapa pun jumlah box.
      { ingredientId: 'paket-bumbu-gas', name: 'Paket bumbu dan gas', quantityPerBase: 1, unit: 'paket', stall: 'LAINNYA', fixedPerOrder: true },
      { ingredientId: 'box-biasa', name: 'Box mika biasa', quantityPerBase: 50, unit: 'pcs', stall: 'KEMASAN' },
    ],
  },
  {
    id: 'nasi-kuning-tumpeng-mini',
    name: 'Nasi Kuning Tumpeng Mini',
    basePortions: 50,
    defaultSellPrice: 20000,
    ingredients: [
      { ingredientId: 'beras', name: 'Beras', quantityPerBase: 4, unit: 'kg', stall: 'SEMBAKO' },
      { ingredientId: 'santan', name: 'Santan kelapa', quantityPerBase: 3, unit: 'liter', stall: 'SEMBAKO' },
      { ingredientId: 'kunyit', name: 'Kunyit', quantityPerBase: 0.3, unit: 'kg', stall: 'SAYUR_CABAI' },
      { ingredientId: 'ayam-karkas', name: 'Ayam karkas (suwir)', quantityPerBase: 4, unit: 'kg', stall: 'AYAM_DAGING' },
      { ingredientId: 'telur-ayam', name: 'Telur ayam (dadar iris)', quantityPerBase: 2, unit: 'kg', stall: 'AYAM_DAGING' },
      { ingredientId: 'minyak-goreng', name: 'Minyak goreng', quantityPerBase: 2, unit: 'liter', stall: 'SEMBAKO' },
      { ingredientId: 'paket-bumbu-nasi-kuning', name: 'Paket bumbu nasi kuning', quantityPerBase: 1, unit: 'paket', stall: 'LAINNYA' },
      { ingredientId: 'box-biasa', name: 'Box mika biasa', quantityPerBase: 50, unit: 'pcs', stall: 'KEMASAN' },
    ],
  },
  {
    id: 'paket-snack-box-tradisional',
    name: 'Paket Snack Box Tradisional (3 kue + air)',
    basePortions: 50,
    defaultSellPrice: 15000,
    ingredients: [
      { ingredientId: 'kue-tradisional', name: 'Kue tradisional (3 per box)', quantityPerBase: 150, unit: 'pcs', stall: 'LAINNYA' },
      { ingredientId: 'air-mineral-gelas', name: 'Air mineral gelas', quantityPerBase: 50, unit: 'pcs', stall: 'SEMBAKO' },
      { ingredientId: 'box-biasa', name: 'Box mika biasa', quantityPerBase: 50, unit: 'pcs', stall: 'KEMASAN' },
    ],
  },
  {
    id: 'hampers-kue-kering-brownies-nataru',
    name: 'Hampers Kue Kering dan Brownies Nataru',
    basePortions: 20,
    defaultSellPrice: 85000,
    ingredients: [
      { ingredientId: 'tepung-terigu', name: 'Tepung terigu', quantityPerBase: 5, unit: 'kg', stall: 'SEMBAKO' },
      { ingredientId: 'gula-pasir', name: 'Gula pasir', quantityPerBase: 3, unit: 'kg', stall: 'SEMBAKO' },
      { ingredientId: 'telur-ayam', name: 'Telur ayam', quantityPerBase: 3, unit: 'kg', stall: 'AYAM_DAGING' },
      { ingredientId: 'margarin', name: 'Margarin', quantityPerBase: 3, unit: 'kg', stall: 'SEMBAKO' },
      { ingredientId: 'coklat-batang', name: 'Coklat batang masak', quantityPerBase: 2, unit: 'kg', stall: 'LAINNYA' },
      { ingredientId: 'keju-cheddar', name: 'Keju cheddar', quantityPerBase: 1, unit: 'kg', stall: 'LAINNYA' },
      { ingredientId: 'box-hampers', name: 'Box hampers + pita', quantityPerBase: 20, unit: 'pcs', stall: 'KEMASAN' },
    ],
  },
];

export const DEFAULT_RECIPE_BY_ID: ReadonlyMap<string, Recipe> = new Map(
  DEFAULT_RECIPES.map((r) => [r.id, r]),
);
