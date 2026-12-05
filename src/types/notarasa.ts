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

/** `ons` (1 ons = 100 gram) ditambahkan atas kartu SCRUM-9, nota belanja sering memakainya. */
export const UnitTypeSchema = z.enum(['kg', 'ons', 'gram', 'liter', 'ml', 'pcs', 'paket']);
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

/**
 * Catatan khusus pesanan (contoh "Tidak pedas", "Sambal dipisah"). Berobjek, bukan string biasa,
 * supaya punya kutipan sumber dan bisa ditandai perlu dicek (kartu SCRUM-16: "pedes sitik" ambigu).
 * Perubahan kontrak: sebelumnya specialNotes: string[].
 */
export const SpecialNoteSchema = z.object({
  text: z.string().describe('Catatan yang sudah dirapikan, contoh "Tidak pedas" atau "Sambal dipisah".'),
  sourceQuote: z.string().describe('Kutipan PERSIS dari chat, dengan ejaan asli.'),
  needsReview: z.boolean().describe('true jika maksud catatan ambigu, contoh "pedes sitik".'),
  reviewReason: z.string().optional().describe('Alasan singkat jika needsReview true.'),
});
export type SpecialNote = z.infer<typeof SpecialNoteSchema>;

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
  specialNotes: z.array(SpecialNoteSchema),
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
  /**
   * Jumlah dan kemasan yang DIPAKAI hitungan. Dokumen (Faktur, SPK) membaca dari sini,
   * bukan dari extraction, supaya tidak berbeda dari angka bila pemilik mengedit di Langkah 2.
   * Tambahan Dev 1 di luar PRD.
   */
  quantity: number;
  packagingType: PackagingType;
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

/** Peringatan dari hitungan. blocking = harus diperbaiki, mencentang saja tidak membukanya. */
export interface CalcWarning {
  /** Contoh: "recipe:empty", "quantity", "price:santan", "packaging". */
  key: string;
  label: string;
  message: string;
  blocking: boolean;
}

/** Hasil hitung satu pesanan oleh engine (hppCalculator.calculateOrder). */
export interface OrderCalculation {
  quantity: number;
  packagingType: PackagingType;
  warnings: CalcWarning[];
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
  /** Kunci stabil: "field:quantity", "note:0", "recipe", "ocr:0", "item:ayam-karkas", "price:santan". */
  key: string;
  label: string;
  reason: string;
  /**
   * true: nilai kosong atau tidak valid, HARUS diperbaiki. Mencentang kuncinya tidak membuka
   * tombol terbit. false atau kosong: ragu atau estimasi, boleh dicentang pemilik.
   */
  blocking?: boolean;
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
  /** Hanya ada bila ok:false. Kode mesin yang stabil untuk UI dan log, bukan pesan error mentah. */
  errorCode?: ExtractErrorCode;
}

/** Alasan /api/extract tidak mengembalikan hasil AI. */
export type ExtractErrorCode =
  | 'NO_API_KEY'
  | 'AUTH'
  | 'ALL_MODELS_FAILED'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'FORBIDDEN_ORIGIN'
  | 'RATE_LIMITED'
  | 'INVALID_INPUT'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA'
  | 'INTERNAL';

export type ExtractResponse =
  | { ok: true; data: AIExtractionResult; meta: ExtractMeta }
  | { ok: false; fallback: 'MANUAL'; reason: string; meta: ExtractMeta };

// ---------------------------------------------------------------------------
// /api/parse-recipe (AI Recipe Onboarding)
// ---------------------------------------------------------------------------

/** Satu bahan hasil bacaan AI (skema yang dikirim ke Gemini). AI tidak mengisi id, harga, atau uang. */
export const RecipeDraftIngredientSchema = z.object({
  name: z.string().describe('Nama bahan sesuai tulisan pemilik, tanpa takaran. Contoh "Ayam karkas".'),
  quantity: z
    .number()
    .nullable()
    .describe('Takaran untuk basePortions dalam satuan unit. null bila tidak disebut (contoh "secukupnya").'),
  unit: UnitTypeSchema,
  stall: MarketStallSchema,
  fixedPerOrder: z
    .boolean()
    .describe('true hanya bila jelas disebut tetap per pesanan berapa pun jumlah porsi (contoh gas). Selain itu false.'),
  sourceQuote: z.string().describe('Kutipan PERSIS dari teks resep dengan ejaan asli. Dari foto: tulisan yang terbaca.'),
  needsReview: z.boolean().describe('true bila takaran atau satuan ambigu atau tulisan sulit dibaca.'),
  reviewReason: z.string().optional().describe('Alasan singkat jika needsReview true.'),
});

export const RecipeDraftSchema = z.object({
  name: z.string().describe('Nama resep atau menu. Contoh "Nasi Ayam Bakar Sambal Bawang".'),
  basePortions: z
    .number()
    .nullable()
    .describe('Jumlah porsi atau box yang dimaksud oleh takaran semua bahan. null bila tidak disebut.'),
  basePortionsQuote: z.string().describe('Kutipan persis yang menyebut jumlah porsi, atau "" bila tidak disebut.'),
  defaultSellPrice: z.number().nullable().describe('Harga jual per porsi dalam rupiah bila disebut, selain itu null.'),
  sellPriceQuote: z.string().describe('Kutipan persis yang menyebut harga jual, atau "" bila tidak disebut.'),
  ingredients: z.array(RecipeDraftIngredientSchema),
});
export type RecipeDraft = z.infer<typeof RecipeDraftSchema>;

/** Catatan per bahan untuk UI: bahan mana yang perlu dicek dan apakah harganya sudah ada di tabel pasar. */
export interface ParsedRecipeIngredientNote {
  ingredientId: string;
  needsReview: boolean;
  reviewReason?: string;
  sourceQuote: string;
  /** PASAR: harga ada di tabel pasar Jogja. MANUAL: pemilik harus mengisi harga sebelum resep bisa dihitung. */
  priceSource: 'PASAR' | 'MANUAL';
}

export interface ParseRecipeData {
  /** Siap disimpan lewat upsertRecipe dan dipakai di /resep dan engine. */
  recipe: Recipe;
  notes: ParsedRecipeIngredientNote[];
  /** Bahan yang terbaca tetapi TIDAK dimasukkan ke resep, supaya tidak diam-diam mengubah HPP. */
  skipped: Array<{ name: string; reason: string; sourceQuote: string }>;
  warnings: string[];
  /** true bila ada peringatan, bahan dilewati, atau bahan yang perlu dicek: tampilkan sebelum menyimpan. */
  needsReview: boolean;
}

export type ParseRecipeResponse =
  | { ok: true; data: ParseRecipeData; meta: ExtractMeta }
  | { ok: false; fallback: 'MANUAL'; reason: string; meta: ExtractMeta };
