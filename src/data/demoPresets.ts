import type { AIExtractionResult } from '../types/notarasa';

/**
 * 2 preset contoh kasus untuk tombol demo (0 kuota API, cache statis).
 * Semua nama dan chat adalah data simulasi tersamar, bukan pelanggan asli.
 * Setiap sourceQuote HARUS berupa potongan persis dari chatText.
 *
 * Dev 2: pakai `extraction` sebagai mock JSON hasil /api/extract sebelum API siap.
 */

export interface DemoVoiceNoteSample {
  label: string;
  language: string;
  durationHintSec: number;
  assetPath: string;
  transcript: string;
}

export interface DemoScreenshotSample {
  label: string;
  customerName: string;
  assetPath: string;
  summary: string;
}

export interface DemoReceiptSample {
  label: string;
  sourceMarket: string;
  items: readonly {
    rawText: string;
    matchedIngredientId: string;
    pricePerUnit: number;
    unit: string;
    note?: string;
  }[];
}

export interface DemoPreset {
  id: string;
  label: string;
  description: string;
  chatText: string;
  extraction: AIExtractionResult;
  sampleVoiceNote?: DemoVoiceNoteSample;
  sampleReceipt?: DemoReceiptSample;
}

const CHAT_AYAM_BAKAR = [
  'Bu Rina: Bu, saya mau pesan nasi ayam bakar sambal bawang 30 box ya, buat acara kantor Sabtu depan',
  'Penjual: Siap bu, 30 box ya. Dikirim jam berapa?',
  'Bu Rina: Jam 10 pagi bu. Eh nambah jadi 60 box wae ya',
  'Bu Rina: Waduh sidane 50 box mawon bu, 60 kebanyakan',
  'Penjual: Nggih bu, 50 box. Harga seperti biasa Rp18.000 per box ya',
  'Bu Rina: Boxnya sing apik ya bu, dus kraft. Terus tambah lalapan. Sambal dipisah',
  'Penjual: Siap bu, box premium + lalapan, sambal dipisah',
  'Bu Rina: Oke fix. Kirim jam 10.00 ya bu, ojo kesiangan',
].join('\n');

const CHAT_SNACK_BOX = [
  'Pak Budi: Mbak, snack box tradisional 60 box ya buat pengajian Minggu depan, kirim jam 10 esuk',
  'Penjual: Siap pak. 60 box, dikirim jam 10 pagi nggih',
  'Pak Budi: Jadi 75 box wae mbak, kirim maju jam 8 esuk, kuenya ojo terlalu manis',
  'Penjual: Nggih pak, 75 box jam 8 pagi',
].join('\n');

const EXTRACTION_AYAM_BAKAR: AIExtractionResult = {
  customerName: { value: 'Rina', sourceQuote: 'Bu Rina', needsReview: false },
  matchedRecipeId: 'nasi-ayam-bakar-sambal-bawang',
  menuName: {
    value: 'Nasi Ayam Bakar Sambal Bawang',
    sourceQuote: 'nasi ayam bakar sambal bawang',
    needsReview: false,
  },
  quantity: { value: 50, sourceQuote: 'sidane 50 box mawon', needsReview: false },
  deliveryDate: {
    value: '2026-12-12',
    sourceQuote: 'Sabtu depan',
    needsReview: true,
    reviewReason: 'Tanggal dihitung dari "Sabtu depan". Cek ulang tanggal kirim.',
  },
  deliveryTime: { value: '10.00 WIB', sourceQuote: 'Kirim jam 10.00 ya bu', needsReview: false },
  packagingType: {
    value: 'PREMIUM',
    sourceQuote: 'Boxnya sing apik ya bu, dus kraft',
    needsReview: false,
  },
  packagingNote: { value: 'Dus kraft', sourceQuote: 'dus kraft', needsReview: false },
  agreedUnitPrice: { value: 18000, sourceQuote: 'Rp18.000 per box', needsReview: false },
  addons: [
    { name: 'Lalapan', costType: 'PER_ORDER', estimatedUnitCost: 0, sourceQuote: 'tambah lalapan' },
  ],
  specialNotes: [{ text: 'Sambal dipisah', sourceQuote: 'Sambal dipisah', needsReview: false }],
  cancelledRevisions: [
    {
      field: 'Jumlah',
      oldValue: '30 box',
      newValue: '60 box',
      sourceQuote: 'nambah jadi 60 box wae',
    },
    {
      field: 'Jumlah',
      oldValue: '60 box',
      newValue: '50 box',
      sourceQuote: 'sidane 50 box mawon',
    },
  ],
  ocrReceiptItems: [],
  beforeRevisionBaseline: { quantity: 50, packagingType: 'BIASA', hadAddons: false },
};

const EXTRACTION_SNACK_BOX: AIExtractionResult = {
  customerName: { value: 'Budi', sourceQuote: 'Pak Budi', needsReview: false },
  matchedRecipeId: 'paket-snack-box-tradisional',
  menuName: {
    value: 'Paket Snack Box Tradisional',
    sourceQuote: 'snack box tradisional',
    needsReview: false,
  },
  quantity: { value: 75, sourceQuote: 'Jadi 75 box wae', needsReview: false },
  deliveryDate: {
    value: '2026-12-13',
    sourceQuote: 'Minggu depan',
    needsReview: true,
    reviewReason: 'Tanggal dihitung dari "Minggu depan". Cek ulang tanggal kirim.',
  },
  deliveryTime: { value: '08.00 WIB', sourceQuote: 'kirim maju jam 8 esuk', needsReview: false },
  packagingType: {
    value: 'BIASA',
    sourceQuote: '',
    needsReview: true,
    reviewReason: 'Kemasan tidak disebut di chat, dianggap biasa.',
  },
  packagingNote: { value: '', sourceQuote: '', needsReview: false },
  agreedUnitPrice: {
    value: null,
    sourceQuote: '',
    needsReview: true,
    reviewReason: 'Harga tidak disebut, pakai harga jual default resep.',
  },
  addons: [],
  specialNotes: [
    { text: 'Kue jangan terlalu manis', sourceQuote: 'kuenya ojo terlalu manis', needsReview: false },
  ],
  cancelledRevisions: [
    {
      field: 'Jumlah',
      oldValue: '60 box',
      newValue: '75 box',
      sourceQuote: 'Jadi 75 box wae',
    },
    // Jam antar Before vs After (kriteria SCRUM-16): 10.00 dimajukan ke 08.00
    {
      field: 'Jam Antar',
      oldValue: '10.00 WIB',
      newValue: '08.00 WIB',
      sourceQuote: 'kirim maju jam 8 esuk',
    },
  ],
  ocrReceiptItems: [],
  // jumlah baseline = jumlah aktif akhir (75), supaya Sebelum vs Sesudah hanya membandingkan kemasan dan tambahan
  beforeRevisionBaseline: { quantity: 75, packagingType: 'BIASA', hadAddons: false },
};

export const DEMO_VN_SAMPLE: DemoVoiceNoteSample = {
  label: 'Contoh VN WA asli (konfirmasi DP 50%)',
  language: 'id-ID',
  durationHintSec: 8,
  assetPath: '/demo/vn-dp-konfirmasi.ogg',
  transcript:
    'Oke siap mas, nanti DP 50%-nya akan saya transfer ya. Sebelumnya terima kasih mas.',
};

export const DEMO_SCREENSHOT_SAMPLES: readonly DemoScreenshotSample[] = [
  {
    label: 'Screenshot WA Agus (30 nasi kotak, 25 ewu)',
    customerName: 'Agus',
    assetPath: '/demo/screenshot-wa-agus-30-nasi-kotak.jpg',
    summary: 'Chat WA Jawa: 30 nasi kotak @ 25 ewu (total 750 ewu).',
  },
  {
    label: 'Screenshot WA Rahma (40 snack + minum, 30 ribu)',
    customerName: 'Rahma',
    assetPath: '/demo/screenshot-wa-rahma-40-snack-box.jpg',
    summary: 'Chat WA pengajian: 40 kotak snack + minum @ 30 ribu (total 1.200.000).',
  },
];

export const DEMO_RECEIPT_SAMPLE: DemoReceiptSample = {
  label: 'Contoh Nota Belanja Pasar Beringharjo (Lapis 2 OCR)',
  sourceMarket: 'Pasar Beringharjo',
  items: [
    {
      rawText: 'Ayam karkas 6 kg @34.000',
      matchedIngredientId: 'ayam-karkas',
      pricePerUnit: 34000,
      unit: 'kg',
    },
    {
      rawText: 'Cabai rawit merah 1/4 kg @65.000',
      matchedIngredientId: 'cabai-rawit-merah',
      pricePerUnit: 65000,
      unit: 'kg',
    },
    {
      rawText: 'Bawang putih kating 3 ons @36.000',
      matchedIngredientId: 'bawang-putih',
      pricePerUnit: 36000,
      unit: 'kg',
      note: 'Tulisan tangan agak buram, wajib dicek pemilik (gerbang manusia)',
    },
  ],
};

export const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: 'demo-ayam-bakar-50-box',
    label: 'Contoh 1: Ayam Bakar 50 box (revisi bertumpuk)',
    description: 'Chat campur Jawa, jumlah 30 ke 60 ke 50, box premium, tambah lalapan.',
    chatText: CHAT_AYAM_BAKAR,
    extraction: EXTRACTION_AYAM_BAKAR,
    sampleVoiceNote: DEMO_VN_SAMPLE,
    sampleReceipt: DEMO_RECEIPT_SAMPLE,
  },
  {
    id: 'demo-snack-box-75',
    label: 'Contoh 2: Snack Box 75 box',
    description: 'Chat singkat Jawa, jumlah 60 ke 75, jam antar dimajukan.',
    chatText: CHAT_SNACK_BOX,
    extraction: EXTRACTION_SNACK_BOX,
  },
];

export const DEMO_PRESET_BY_ID: ReadonlyMap<string, DemoPreset> = new Map(
  DEMO_PRESETS.map((preset) => [preset.id, preset]),
);

/** Normalisasi teks chat preset agar spasi tepi dan CRLF tidak memecah kecocokan cache. */
export function normalizePresetChat(rawChat: string): string {
  return rawChat
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

const PRESET_BY_NORMALIZED_CHAT: ReadonlyMap<string, DemoPreset> = new Map(
  DEMO_PRESETS.map((preset) => [normalizePresetChat(preset.chatText), preset]),
);

function clonePresetExtraction(extraction: AIExtractionResult): AIExtractionResult {
  if (typeof structuredClone === 'function') {
    return structuredClone(extraction);
  }
  return JSON.parse(JSON.stringify(extraction)) as AIExtractionResult;
}

/**
 * Cari preset demo statis (0 kuota API, O(1) Map lookup < 1 ms).
 * Mengembalikan salinan baru `extraction` supaya edit juri di Langkah 2 tidak pernah memutasi cache statis.
 */
export function matchDemoPreset(rawChat: string): DemoPreset | null {
  const normalized = normalizePresetChat(rawChat);
  if (!normalized) {
    return null;
  }
  const hit = PRESET_BY_NORMALIZED_CHAT.get(normalized);
  if (!hit) {
    return null;
  }
  return {
    ...hit,
    extraction: clonePresetExtraction(hit.extraction),
  };
}
