import { z } from 'zod';

/**
 * Kontrak data bersama NotaRasa (Dev 1 dan Dev 2).
 *
 * Aturan pemakaian:
 * - Dev 2 (frontend) cukup `import type { ... } from '@/types/notarasa'`.
 * - Skema zod di bawah adalah sumber kebenaran untuk hasil ekstraksi AI. Tipe
 *   TypeScript diturunkan dengan z.infer dan memakai nama yang sama seperti PRD.
 * - Skema ini dikirim ke Gemini lewat z.toJSONSchema(), jadi jangan pakai
 *   minimum/maximum/minItems/maxItems/pattern (diabaikan atau menambah
 *   kompleksitas). Validasi ulang selalu dengan .parse() setelah respons.
 */

// ---------------------------------------------------------------------------
// Enum dasar
// ---------------------------------------------------------------------------

export const PriceLayerSchema = z.enum(['PORTAL_RESMI', 'NOTA_UMKM', 'ESTIMASI']);
export type PriceLayer = z.infer<typeof PriceLayerSchema>;

export const MarketStallSchema = z.enum([
  'AYAM_DAGING',
  'SAYUR_CABAI',
  'SEMBAKO',
  'KEMASAN',
  'LAINNYA',
]);
export type MarketStall = z.infer<typeof MarketStallSchema>;

export const UnitTypeSchema = z.enum(['kg', 'gram', 'liter', 'ml', 'pcs', 'paket']);
export type UnitType = z.infer<typeof UnitTypeSchema>;

export const PackagingTypeSchema = z.enum(['BIASA', 'PREMIUM']);
export type PackagingType = z.infer<typeof PackagingTypeSchema>;

// ---------------------------------------------------------------------------
// Hasil ekstraksi AI (dikirim ke Gemini sebagai responseJsonSchema)
// ---------------------------------------------------------------------------

/** Pembungkus field dengan bukti kutipan dan penanda perlu dicek. */
function quoted<T extends z.ZodType>(value: T) {
  return z.object({
    value,
    sourceQuote: z
      .string()
      .describe('Kutipan PERSIS dari chat atau VN sebagai bukti. Kosongkan jika tidak disebut.'),
    needsReview: z
      .boolean()
      .describe('true jika AI ragu, informasi ambigu, atau tidak disebut di chat.'),
    reviewReason: z.string().optional().describe('Alasan singkat jika needsReview true.'),
  });
}

export type QuotedField<T> = {
  value: T;
  sourceQuote: string;
  needsReview: boolean;
  reviewReason?: string;
};

export const CancelledRevisionSchema = z.object({
  field: z.string().describe('Nama field yang direvisi, misal "Jumlah", "Kemasan", "Jam Antar".'),
  oldValue: z.string().describe('Nilai lama yang dibatalkan, misal "30 box".'),
  newValue: z.string().describe('Nilai pengganti pada revisi itu, misal "60 box".'),
  sourceQuote: z.string().describe('Kutipan persis dari chat.'),
});
export type CancelledRevision = z.infer<typeof CancelledRevisionSchema>;

export const OcrReceiptItemSchema = z.object({
  rawName: z.string().describe('Nama barang persis seperti tertulis di nota.'),
  matchedIngredientId: z
    .string()
    .optional()
    .describe('ingredientId dari daftar bahan yang dikirim, jika cocok.'),
  unitPrice: z.number().describe('Harga satuan di nota dalam rupiah. Jangan menghitung total.'),
  unit: UnitTypeSchema,
  confidence: z.enum(['HIGH', 'LOW']),
  isBlurry: z.boolean().describe('true jika tulisan nota buram atau miring sehingga ragu.'),
});
export type OcrReceiptItem = z.infer<typeof OcrReceiptItemSchema>;

export const AddonSchema = z.object({
  name: z.string().describe('Nama tambahan, misal "Lalapan".'),
  costType: z.enum(['PER_BOX', 'PER_ORDER']),
  estimatedUnitCost: z
    .number()
    .describe(
      'Tebakan biaya, boleh 0. Engine memakai katalog add-on di kode jika nama cocok. AI dilarang menghitung uang.',
    ),
  sourceQuote: z.string().describe('Kutipan persis dari chat.'),
});
export type Addon = z.infer<typeof AddonSchema>;

export const BeforeRevisionBaselineSchema = z.object({
  quantity: z.number(),
  packagingType: PackagingTypeSchema,
  hadAddons: z.boolean(),
});
export type BeforeRevisionBaseline = z.infer<typeof BeforeRevisionBaselineSchema>;

/** Skema yang dikirim ke Gemini (responseJsonSchema). Nama sama dengan PRD: AIExtractionResult. */
export const ExtractSchema = z.object({
  customerName: quoted(z.string()),
  matchedRecipeId: z
    .string()
    .nullable()
    .describe('Hanya salah satu id resep yang dikirim pada konteks, atau null jika tidak ada yang cocok.'),
  menuName: quoted(z.string()),
  quantity: quoted(z.number()),
  deliveryDate: quoted(z.string()).describe('Format YYYY-MM-DD.'),
  deliveryTime: quoted(z.string()).describe('Format seperti "10.00 WIB".'),
  packagingType: quoted(PackagingTypeSchema),
  packagingNote: quoted(z.string()),
  agreedUnitPrice: quoted(z.number().nullable()),
  addons: z.array(AddonSchema),
  specialNotes: z.array(z.string()).describe('Catatan khusus, misal "Sambal dipisah".'),
  cancelledRevisions: z.array(CancelledRevisionSchema),
  ocrReceiptItems: z.array(OcrReceiptItemSchema),
  beforeRevisionBaseline: BeforeRevisionBaselineSchema.optional().describe(
    'Kondisi sebelum revisi, untuk komparasi margin Before/After.',
  ),
});
export type AIExtractionResult = z.infer<typeof ExtractSchema>;

// ---------------------------------------------------------------------------
// Resep dan belanja (tidak dikirim ke AI, jadi interface biasa)
// ---------------------------------------------------------------------------

export interface RecipeIngredient {
  ingredientId: string;
  name: string;
  /** Takaran untuk basePortions, dalam `unit`. */
  quantityPerBase: number;
  unit: UnitType;
  stall: MarketStall;
  /**
   * true: jumlah TETAP per pesanan (contoh bumbu/gas Rp20.000), tidak ikut jumlah box.
   * Default (tidak diisi atau false): diskalakan per porsi.
   * Tambahan Dev 1 di luar PRD, dari kartu SCRUM-8.
   */
  fixedPerOrder?: boolean;
}

export interface Recipe {
  id: string;
  name: string;
  /** Contoh: 50 box. */
  basePortions: number;
  /** Harga jual default per porsi, contoh: 18000. */
  defaultSellPrice: number;
  ingredients: RecipeIngredient[];
}

/** Satuan dasar setelah normalisasi: kg dan gram jadi gram, liter dan ml jadi ml. */
export type BaseUnit = 'gram' | 'ml' | 'pcs' | 'paket';

export interface ShoppingLineItem {
  ingredientId: string;
  name: string;
  stall: MarketStall;
  /** Disimpan dalam gram / ml / pcs / paket (lihat baseUnit). */
  normalizedBaseQty: number;
  /** Satuan dari normalizedBaseQty. Tambahan Dev 1 di luar PRD. */
  baseUnit: BaseUnit;
  /** Contoh: "6 kg", "500 g", "50 pcs". Naik ke kg/liter bila >= 1000. */
  displayQty: string;
  /** Harga per satu priceUnit (contoh: 34000 per kg). */
  unitPrice: number;
  /** Satuan dari unitPrice. Tambahan Dev 1 di luar PRD. */
  priceUnit: UnitType;
  subtotal: number;
  priceLayer: PriceLayer;
  /** Contoh: "Beringharjo (2 Des 2026)". */
  sourceLabel: string;
  needsConfirmation: boolean;
  /** Checkbox "Sudah Ada di Rumah". */
  alreadyInStock: boolean;
}

export interface ApprovedOrder {
  /** Contoh: "NR-261205-01". */
  orderId: string;
  createdAt: string;
  extraction: AIExtractionResult;
  sellPricePerBox: number;
  /** Tenaga kerja + listrik + ongkir (opsional). */
  overheadOptional: number;
  totalRevenue: number;
  /** TIDAK berubah oleh checkbox stok rumah. */
  totalHppBahan: number;
  /** Hanya menjumlah item alreadyInStock === false. */
  totalMarketCashNeeded: number;
  grossMarginPct: number;
  netMarginPct: number;
  shoppingItems: ShoppingLineItem[];
  status: 'MENUNGGU_DP' | 'SIAP_MASAK' | 'SELESAI';
}

// ---------------------------------------------------------------------------
// Tambahan Dev 1 di luar PRD (data harga dan katalog)
// ---------------------------------------------------------------------------

/** Satu baris harga di snapshot pasar. Harga per `unit` (kg, liter, pcs, atau paket). */
export interface MarketPrice {
  ingredientId: string;
  name: string;
  unit: UnitType;
  pricePerUnit: number;
  priceLayer: PriceLayer;
  /** Sumber data, contoh "hargapangan.jogjakota.go.id" atau "PIHPS BI". "Estimasi tim" bila tidak ada sumber. */
  source: string;
  /** Pasar atau cakupan, contoh "Pasar Beringharjo" atau "Rata-rata DIY". */
  market: string;
  /** Tanggal data YYYY-MM-DD. Kosong untuk estimasi tanpa tanggal. */
  sourceDate: string;
  /** Contoh: "Beringharjo (2 Des 2026)". Wajib per bahan karena pasar bisa campuran. */
  sourceLabel: string;
}

/** Add-on yang dikenali kode. Harga selalu dari sini, bukan dari AI. */
export interface AddonCatalogEntry {
  id: string;
  name: string;
  /** Lapak di pasar tempat add-on dibeli (untuk daftar belanja). */
  stall: MarketStall;
  /** Kata kunci huruf kecil untuk mencocokkan nama add-on dari AI. */
  keywords: string[];
  costType: 'PER_BOX' | 'PER_ORDER';
  unitCost: number;
  /** ESTIMASI bila tidak ada sumber resmi: item jadi kuning sampai dicentang pemilik. */
  priceLayer: PriceLayer;
  sourceLabel: string;
}

/** Pilihan kemasan. Engine menukar bahan kemasan di resep sesuai tipe. */
export interface PackagingOption {
  type: PackagingType;
  ingredientId: string;
  label: string;
}

/** AMAN bila margin kotor >= target, PERINGATAN (merah) bila di bawah target. */
export type MarginStatus = 'AMAN' | 'PERINGATAN';

/** Hasil hitung satu pesanan oleh engine (hppCalculator.calculateOrder). */
export interface OrderCalculation {
  quantity: number;
  sellPricePerBox: number;
  totalRevenue: number;
  /** Modal bahan. TIDAK berubah oleh checkbox "Sudah Ada di Rumah". */
  totalHppBahan: number;
  hppPerBox: number;
  grossProfit: number;
  grossMarginPct: number;
  overheadOptional: number;
  netProfit: number;
  netMarginPct: number;
  targetMarginPct: number;
  marginStatus: MarginStatus;
  /** Saran harga jual per box, kelipatan Rp500. */
  recommendedSellPricePerBox: number;
  /** Uang Belanja Pasar: hanya item yang alreadyInStock === false. */
  totalMarketCashNeeded: number;
  shoppingItems: ShoppingLineItem[];
  /** Item kuning (estimasi) yang belum dikonfirmasi pemilik. */
  unconfirmedItemIds: string[];
}

/** Satu hal yang harus dicek pemilik sebelum dokumen boleh terbit (Aturan #6). */
export interface ReviewFlag {
  /** Kunci stabil: "field:quantity", "recipe", "ocr:0", "item:ayam-karkas". */
  key: string;
  label: string;
  reason: string;
}

/** Hasil /api/extract. Kegagalan AI tidak pernah melempar 429/500 mentah ke klien. */
export interface ExtractMeta {
  /** Model yang akhirnya berhasil, atau null jika semua gagal. */
  modelUsed: string | null;
  /** Dari mana jawaban berasal. */
  source: 'PRESET_CACHE' | 'CLIENT_CACHE' | 'AI' | 'MANUAL_FALLBACK';
  latencyMs: number;
  /** Model yang dilewati dan alasannya, untuk log dan debug. */
  attempts: Array<{ model: string; outcome: 'OK' | 'TIMEOUT' | 'RATE_LIMIT' | 'OVERLOADED' | 'ERROR' }>;
}

export type ExtractResponse =
  | { ok: true; data: AIExtractionResult; meta: ExtractMeta }
  | { ok: false; fallback: 'MANUAL'; reason: string; meta: ExtractMeta };
