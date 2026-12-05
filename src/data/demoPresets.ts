import type { AIExtractionResult } from '../types/notarasa';

/**
 * 2 preset contoh kasus untuk tombol demo (0 kuota API, cache statis).
 * Semua nama dan chat adalah data simulasi tersamar, bukan pelanggan asli.
 * Setiap sourceQuote HARUS berupa potongan persis dari chatText.
 *
 * Dev 2: pakai `extraction` sebagai mock JSON hasil /api/extract sebelum API siap.
 */

export interface DemoPreset {
  id: string;
  label: string;
  description: string;
  chatText: string;
  extraction: AIExtractionResult;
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
  'Pak Budi: Mbak, snack box tradisional 60 box ya buat pengajian Minggu depan',
  'Penjual: Siap pak. Jam berapa dikirim?',
  'Pak Budi: Jadi 75 box wae mbak, kirim maju jam 8 esuk, kuenya ojo terlalu manis',
  'Penjual: Nggih pak, 75 box jam 8 pagi',
].join('\n');

const EXTRACTION_AYAM_BAKAR: AIExtractionResult = {
  customerName: { value: 'Bu Rina', sourceQuote: 'Bu Rina', needsReview: false },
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
    { name: 'Lalapan', costType: 'PER_BOX', estimatedUnitCost: 0, sourceQuote: 'tambah lalapan' },
  ],
  specialNotes: ['Sambal dipisah'],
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
  customerName: { value: 'Pak Budi', sourceQuote: 'Pak Budi', needsReview: false },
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
  specialNotes: ['Kue jangan terlalu manis'],
  cancelledRevisions: [
    {
      field: 'Jumlah',
      oldValue: '60 box',
      newValue: '75 box',
      sourceQuote: 'Jadi 75 box wae',
    },
  ],
  ocrReceiptItems: [],
  beforeRevisionBaseline: { quantity: 60, packagingType: 'BIASA', hadAddons: false },
};

export const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: 'demo-ayam-bakar-50-box',
    label: 'Contoh 1: Ayam Bakar 50 box (revisi bertumpuk)',
    description: 'Chat campur Jawa, jumlah 30 ke 60 ke 50, box premium, tambah lalapan.',
    chatText: CHAT_AYAM_BAKAR,
    extraction: EXTRACTION_AYAM_BAKAR,
  },
  {
    id: 'demo-snack-box-75',
    label: 'Contoh 2: Snack Box 75 box',
    description: 'Chat singkat Jawa, jumlah 60 ke 75, jam antar dimajukan.',
    chatText: CHAT_SNACK_BOX,
    extraction: EXTRACTION_SNACK_BOX,
  },
];
