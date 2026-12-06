import type { AIExtractionResult, QuotedField } from '../../types/notarasa';
import {
  daysBetween,
  isRealDate,
  isValidPricePerBox,
  isValidQuantity,
  isValidTime,
  MAX_PRICE_PER_BOX,
  weekdayOf,
} from '../engine/validation';

/**
 * Penjaga anti-halusinasi yang dijalankan di KODE setelah AI menjawab (SCRUM-16).
 * Prompt tidak menjamin model patuh, jadi hal yang bisa diperiksa mesin diperiksa di sini:
 *  - nilai tanpa kutipan, kutipan yang tidak ada di chat, dan kutipan yang tidak relevan
 *    dengan nilainya ditandai perlu dicek,
 *  - format dan kewajaran tanggal, jam, jumlah, dan harga divalidasi silang dengan kutipan,
 *  - aturan kamus yang bisa dicek mesin ditegakkan (pedes sitik, dus sing apik, sapaan),
 *  - id resep di luar daftar menjadi null, baseline Sebelum vs Sesudah memakai jumlah akhir.
 * Fungsi murni: tidak melempar, mengembalikan salinan baru, dan hanya MENAMBAH tanda
 * perlu dicek (tidak pernah menghapusnya). Ia tidak menghitung uang.
 *
 * Batasan yang diketahui: kutipan pada addons dan cancelledRevisions tidak punya field
 * needsReview di skema, jadi tidak bisa ditandai. Voice note dan screenshot tidak bisa
 * dibandingkan dengan teks chat.
 */

export interface GroundingContext {
  /** Teks chat yang dikirim ke AI (sudah disanitasi, sama persis dengan yang dilihat model). */
  chatText: string;
  /** true bila ada screenshot chat atau voice note: kutipan bisa berasal dari sana. Foto nota tidak dihitung. */
  hasChatMedia: boolean;
  /** false secara eksplisit bila tidak ada foto nota belanja: ocrReceiptItems akan dikosongkan. */
  hasReceiptPhoto?: boolean;
  /** Id resep yang valid. */
  recipeIds: readonly string[];
  /** Tanggal hari ini WIB (YYYY-MM-DD), untuk menolak tanggal kirim yang sudah lewat. */
  todayIso: string;
}

const QUOTED_KEYS = [
  'customerName',
  'menuName',
  'quantity',
  'deliveryDate',
  'deliveryTime',
  'packagingType',
  'packagingNote',
  'agreedUnitPrice',
] as const;

type QuotedKey = (typeof QUOTED_KEYS)[number];

const INVISIBLE_UNICODE_RE = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const CONTROL_OR_BIDI_RE = /[\u0000-\u001f\u007f\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

const MAX_FIELD_LEN = 120;
const MAX_NOTE_LEN = 240;
const MAX_QUOTE_LEN = 300;
const MAX_ADDONS = 20;
const MAX_SPECIAL_NOTES = 20;
const MAX_CANCELLED_REVISIONS = 30;
const MAX_OCR_ITEMS = 50;

function cleanLine(s: string, max: number): string {
  const cleaned = s.normalize('NFC').replace(CONTROL_OR_BIDI_RE, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.length > max ? cleaned.slice(0, max).trim() : cleaned;
}

/**
 * Samakan huruf besar kecil, spasi, karakter tak terlihat (ZWSP, LRM dari ekspor WhatsApp),
 * bentuk Unicode (NFC), dan tanda kutip lengkung. Ejaan tetap dibandingkan apa adanya.
 */
export function normalizeText(s: string): string {
  return s
    .normalize('NFC')
    .replace(INVISIBLE_UNICODE_RE, '')
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function flag<T>(field: QuotedField<T>, reason: string): QuotedField<T> {
  return {
    ...field,
    needsReview: true,
    reviewReason: field.reviewReason && field.reviewReason.trim() ? field.reviewReason : reason,
  };
}

function hasValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== '';
}

// ---------------------------------------------------------------------------
// Bilangan Jawa dan Indonesia (varian ejaan toleran, hasil riset SCRUM-16)
// ---------------------------------------------------------------------------

const NUMBER_WORDS: ReadonlyArray<readonly [string, number]> = [
  ['sepuluh', 10],
  ['rong puluh', 20],
  ['dua puluh', 20],
  ['selawe', 25],
  ['salawe', 25],
  ['telung puluh', 30],
  ['tiga puluh', 30],
  ['patang puluh', 40],
  ['empat puluh', 40],
  ['seket', 50],
  ['siket', 50],
  ['sèket', 50],
  ['lima puluh', 50],
  ['sewidak', 60],
  ['swidak', 60],
  ['sawidak', 60],
  ['suwidak', 60],
  ['enam puluh', 60],
  ['pitung puluh', 70],
  ['tujuh puluh', 70],
  ['wolung puluh', 80],
  ['delapan puluh', 80],
  ['sangang puluh', 90],
  ['sembilan puluh', 90],
  ['satus', 100],
  ['seratus', 100],
];

/**
 * Ubah nilai berupa SATU kata bilangan Jawa atau Indonesia plus satuan opsional
 * ("seket box" menjadi "50 box"). Bilangan majemuk ("satus seket", "rong puluh lima")
 * dibiarkan apa adanya: mengganti sebagian kata menghasilkan angka salah ("100 50").
 */
export function numberWordsToDigits(text: string): string {
  const tokens = text.trim().toLowerCase().split(/\s+/);
  const unit = QUANTITY_UNITS.has(tokens[tokens.length - 1]) ? tokens.pop() : undefined;
  const hit = NUMBER_WORDS.find(([w]) => w === tokens.join(' '));
  if (!hit) return text;
  return unit ? `${hit[1]} ${unit}` : String(hit[1]);
}

const QUANTITY_UNITS: ReadonlySet<string | undefined> = new Set(['box', 'dus', 'porsi', 'pcs', 'bungkus', 'buah']);

/** Field revisi yang memuat JUMLAH pesanan (bukan "Jumlah Lalapan" atau yang lain). */
const isQuantityField = (field: string): boolean => /^\s*jumlah\s*$/i.test(field);

/** Angka pertama di teks, dengan pemisah ribuan ("1.200" menjadi 1200). */
function firstNumber(text: string): number | null {
  const m = text.match(/\d+(?:[.,]\d{3})*/);
  return m ? Number(m[0].replace(/[.,]/g, '')) : null;
}

/** Apakah kutipan memuat angka n (digit atau kata bilangan Jawa atau Indonesia). */
function quoteMentionsNumber(quoteNorm: string, n: number): boolean {
  // Angka polos dan angka dengan pemisah ribuan ("1.200" dibaca 1200, bukan 1 dan 200)
  const digits = [...(quoteNorm.match(/\d+/g) ?? []), ...(quoteNorm.match(/\d+(?:[.,]\d{3})+/g) ?? []).map((d) => d.replace(/[.,]/g, ''))];
  if (digits.some((d) => Number(d) === n)) return true;
  return NUMBER_WORDS.some(([word, v]) => v === n && new RegExp(`(^|[^a-z])${word}([^a-z]|$)`).test(quoteNorm));
}

/** Apakah kutipan memuat harga: 18.000, 18000, 18rb, 18 ribu, 18 ewu, 18k. */
function quoteMentionsPrice(quoteNorm: string, price: number): boolean {
  const nums = (quoteNorm.match(/\d[\d.,]*/g) ?? []).map((s) => Number(s.replace(/[.,]/g, '')));
  if (nums.some((v) => v === price)) return true;
  // 18rb, 18 ribu, 25 ewu, 18k, 18.5rb
  const shorthand = quoteNorm.match(/(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|ewu|èwu|k)\b/g) ?? [];
  return shorthand.some((m) => {
    const num = Number(m.replace(/[^\d.,]/g, '').replace(',', '.'));
    return Math.round(num * 1000) === price;
  });
}

// ---------------------------------------------------------------------------
// Tanggal dan jam yang diperiksa silang dengan kutipan
// ---------------------------------------------------------------------------

const WEEKDAYS: ReadonlyArray<readonly [RegExp, number]> = [
  [/\bsenin\b/, 1],
  [/\bselasa\b/, 2],
  [/\brabu\b/, 3],
  [/\bkamis\b/, 4],
  [/\bjum'?at\b/, 5],
  [/\bsabtu\b/, 6],
];

const RELATIVE_RE = /\b(besok|lusa|depan|nanti|kemarin|senin|selasa|rabu|kamis|jum'?at|sabtu|minggu|ahad)\b/;
const EXPLICIT_DATE_RE =
  /\b(tgl|tanggal)\b|\b\d{1,2}\s*[/-]\s*\d{1,2}\b|\b\d{1,2}\s+(jan|feb|mar|apr|mei|jun|jul|agu|ags|sep|okt|nov|des)[a-z]*\b|\d{4}-\d{2}-\d{2}/;

const MORNING_RE = /\b(isuk|esuk|enjang|pagi)\b/;
const NOON_RE = /\b(awan|siang)\b/;
const EVENING_RE = /\b(sore|sonten|wengi|bengi|ndalu|malam)\b/;

/** Pesan masalah bila jam pada value tidak cocok dengan kutipan, atau null. */
function timeMismatch(valueTime: string, quoteNorm: string): string | null {
  const m = valueTime.match(/^(\d{2})\.(\d{2}) WIB$/);
  const q = quoteNorm.match(/\bjam\s*(\d{1,2})(?:[.:](\d{2}))?/);
  if (!m || !q) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const qh = Number(q[1]);
  const candidates = new Set<number>([qh]);
  if (qh < 12) candidates.add(qh + 12);
  if (qh === 12) candidates.add(0);
  if (!candidates.has(hh)) return 'Jam tidak cocok dengan kutipan.';
  if (q[2] !== undefined && Number(q[2]) !== mm) return 'Menit tidak cocok dengan kutipan.';
  if (MORNING_RE.test(quoteNorm) && hh >= 12) return 'Kutipan menyebut pagi, tetapi jam di atas 12.';
  if (EVENING_RE.test(quoteNorm) && hh < 15) return 'Kutipan menyebut sore atau malam, tetapi jam sebelum 15.00.';
  if (NOON_RE.test(quoteNorm) && (hh < 11 || hh > 15)) return 'Kutipan menyebut siang, tetapi jam di luar 11.00 sampai 15.00.';
  return null;
}

// ---------------------------------------------------------------------------
// Aturan kamus yang bisa ditegakkan mesin
// ---------------------------------------------------------------------------

const GREETING_ONLY_RE = /^\s*(mbak|mas|bu|ibu|pak|bapak|kak|kakak|sis|bro)\s*[.,!]?\s*$/;
const PEDES_SITIK_RE = /\bped(?:h)?es\s+(?:sitik|sithik|sethithik|sedikit)\b/;
const NO_SPICY_RE = /\b(?:ora|ojo|aja|ampun|tidak|jangan)\s+ped(?:h)?es\b/;
const DUS_SING_APIK_RE = /\b(?:dus|kardus|dos|box|kotak)\s+sing\s+apik\b|\bsing\s+apik\b/;
const PREMIUM_HINT_RE = /premium|kraft|\brp\s*\.?\s*\d|\d+\s*(?:rb|ribu|ewu|èwu|k)\b|harga/;

export function applyGuards(data: AIExtractionResult, ctx: GroundingContext): AIExtractionResult {
  const out: AIExtractionResult = { ...data };
  const chat = normalizeText(ctx.chatText);
  // Tanpa screenshot atau voice note, setiap kutipan HARUS ada di teks chat (chat kosong berarti tidak ada yang cocok)
  const verifyAgainstChat = !ctx.hasChatMedia;

  // --- Kutipan: kosong, tidak ada di chat, terlalu pendek ---
  for (const key of QUOTED_KEYS) {
    const field = out[key] as QuotedField<unknown>;
    let next = field;
    const rawQuote = field.sourceQuote ?? '';
    const quote = normalizeText(rawQuote);

    if (quote === '') {
      if (hasValue(field.value)) {
        next = flag(next, 'Tidak ada kutipan sumber untuk nilai ini.');
      } else if (key !== 'packagingNote') {
        next = flag(next, 'Tidak disebut di chat.');
      }
    } else if (quote.length < 2) {
      next = flag(next, 'Kutipan terlalu pendek untuk jadi bukti.');
    } else if (verifyAgainstChat && !chat.includes(quote)) {
      next = flag(next, 'Kutipan tidak ditemukan di chat.');
    } else if (!hasValue(field.value) && key !== 'packagingNote') {
      next = flag(next, 'Nilai kosong padahal ada kutipan, isi atau cek ulang.');
    }
    (out as unknown as Record<QuotedKey, QuotedField<unknown>>)[key] = next;
  }

  // --- Jumlah ---
  const qty = out.quantity.value;
  if (!isValidQuantity(qty)) {
    out.quantity = flag(out.quantity, 'Jumlah harus bilangan bulat 1 sampai 10.000.');
  } else if (normalizeText(out.quantity.sourceQuote) !== '' && !quoteMentionsNumber(normalizeText(out.quantity.sourceQuote), qty)) {
    out.quantity = flag(out.quantity, 'Kutipan tidak memuat angka jumlah tersebut.');
  }

  // --- Revisi jumlah: bersihkan kontrol/baris baru, ubah kata bilangan Jawa jadi digit ---
  out.cancelledRevisions = out.cancelledRevisions.slice(0, MAX_CANCELLED_REVISIONS).map((r) => {
    const field = cleanLine(r.field, MAX_FIELD_LEN);
    const oldRaw = cleanLine(r.oldValue, MAX_FIELD_LEN);
    const newRaw = cleanLine(r.newValue, MAX_FIELD_LEN);
    const sourceQuote = cleanLine(r.sourceQuote, MAX_QUOTE_LEN);
    return isQuantityField(field)
      ? { field, oldValue: numberWordsToDigits(oldRaw), newValue: numberWordsToDigits(newRaw), sourceQuote }
      : { field, oldValue: oldRaw, newValue: newRaw, sourceQuote };
  });

  // --- Konsistensi rantai revisi: nilai akhir revisi Jumlah harus sama dengan jumlah aktif ---
  const lastQty = [...out.cancelledRevisions].reverse().find((r) => isQuantityField(r.field));
  const chainEnd = lastQty ? firstNumber(lastQty.newValue) : null;
  if (chainEnd !== null && isValidQuantity(qty) && chainEnd !== qty) {
    const msg = `Revisi jumlah terakhir di chat berakhir di ${chainEnd}, tetapi jumlah aktif ${qty}. Cek urutan pesan.`;
    const existing = out.quantity.reviewReason?.trim();
    // Alasan dari model dipertahankan, alasan penjaga ditambahkan (jangan hilang diam-diam)
    out.quantity = {
      ...out.quantity,
      needsReview: true,
      reviewReason: existing ? `${existing} ${msg}` : msg,
    };
  }

  // --- Harga ---
  const price = out.agreedUnitPrice.value;
  if (price !== null) {
    if (!isValidPricePerBox(price)) {
      out.agreedUnitPrice = flag(out.agreedUnitPrice, 'Harga per box tidak masuk akal (bulat rupiah, minimal Rp1.000).');
    } else if (
      normalizeText(out.agreedUnitPrice.sourceQuote) !== '' &&
      !quoteMentionsPrice(normalizeText(out.agreedUnitPrice.sourceQuote), price)
    ) {
      out.agreedUnitPrice = flag(out.agreedUnitPrice, 'Kutipan tidak memuat harga tersebut.');
    }
  }

  // --- Tanggal kirim ---
  const date = out.deliveryDate.value;
  const dateQuote = normalizeText(out.deliveryDate.sourceQuote);
  if (hasValue(date)) {
    if (!isRealDate(date)) {
      out.deliveryDate = flag(out.deliveryDate, 'Format tanggal tidak valid, isi ulang.');
    } else {
      if (isRealDate(ctx.todayIso)) {
        const d = daysBetween(ctx.todayIso, date);
        if (d < 0) out.deliveryDate = flag(out.deliveryDate, 'Tanggal kirim sudah lewat.');
        else if (d > 366) out.deliveryDate = flag(out.deliveryDate, 'Tanggal kirim lebih dari setahun lagi, cek ulang.');
      }
      for (const [re, day] of WEEKDAYS) {
        if (re.test(dateQuote) && weekdayOf(date) !== day) {
          out.deliveryDate = flag(out.deliveryDate, 'Hari pada kutipan tidak cocok dengan tanggal.');
          break;
        }
      }
      // Tanggal relatif (besok, Sabtu depan, nama hari) SELALU perlu dicek, apa pun kata AI
      if (RELATIVE_RE.test(dateQuote) && !EXPLICIT_DATE_RE.test(dateQuote)) {
        out.deliveryDate = flag(out.deliveryDate, 'Tanggal dihitung dari kata relatif pada kutipan, cek ulang.');
      }
    }
  }

  // --- Jam kirim ---
  const time = out.deliveryTime.value;
  if (hasValue(time)) {
    if (!isValidTime(time)) {
      out.deliveryTime = flag(out.deliveryTime, 'Format jam harus seperti 08.00 WIB.');
    } else {
      const bad = timeMismatch(time, normalizeText(out.deliveryTime.sourceQuote));
      if (bad) out.deliveryTime = flag(out.deliveryTime, bad);
    }
  }

  // --- Sapaan bukan nama ---
  if (GREETING_ONLY_RE.test(normalizeText(out.customerName.value))) {
    out.customerName = {
      ...out.customerName,
      value: '',
      needsReview: true,
      reviewReason: 'Hanya sapaan, tidak ada nama pelanggan.',
    };
  }

  // --- Dus sing apik: PREMIUM hanya bila ada kata premium, kraft, atau harga ---
  const packagingQuote = normalizeText(`${out.packagingType.sourceQuote} ${out.packagingNote.sourceQuote} ${out.packagingNote.value}`);
  if (DUS_SING_APIK_RE.test(packagingQuote) && !PREMIUM_HINT_RE.test(packagingQuote)) {
    out.packagingType = flag(out.packagingType, 'Jenis kemasan belum jelas ("sing apik" tanpa kata premium, kraft, atau harga).');
  }

  // --- Add-on: bersihkan teks, batasi jumlah, dan cegah angka estimasi ekstrem ---
  out.addons = out.addons.slice(0, MAX_ADDONS).map((a) => ({
    ...a,
    name: cleanLine(a.name, MAX_FIELD_LEN),
    sourceQuote: cleanLine(a.sourceQuote, MAX_QUOTE_LEN),
    estimatedUnitCost:
      Number.isFinite(a.estimatedUnitCost) && a.estimatedUnitCost >= 0 && a.estimatedUnitCost <= MAX_PRICE_PER_BOX
        ? a.estimatedUnitCost
        : 0,
  }));

  // --- Catatan khusus ---
  out.specialNotes = out.specialNotes.slice(0, MAX_SPECIAL_NOTES).map((n) => {
    const q = normalizeText(n.sourceQuote);
    let note = { ...n, text: cleanLine(n.text, MAX_NOTE_LEN), sourceQuote: cleanLine(n.sourceQuote, MAX_QUOTE_LEN) };
    if (q === '') {
      note = { ...note, needsReview: true, reviewReason: note.reviewReason || 'Tidak ada kutipan sumber untuk catatan ini.' };
    } else if (verifyAgainstChat && !chat.includes(q)) {
      note = { ...note, needsReview: true, reviewReason: note.reviewReason || 'Kutipan tidak ditemukan di chat.' };
    }
    // "ora pedes" artinya tidak pedas, BUKAN tanpa sambal
    if (NO_SPICY_RE.test(q) && /tanpa sambal/i.test(note.text)) {
      note = { ...note, text: 'Tidak pedas' };
    }
    // "pedes sitik": tingkat pedas tidak jelas
    if (PEDES_SITIK_RE.test(q)) {
      note = { ...note, needsReview: true, reviewReason: note.reviewReason || 'Tingkat pedas tidak jelas.' };
    }
    return note;
  });

  // --- Bersihkan karakter kontrol dan baris baru pada field teks bebas (anti injeksi baris WA/UI) ---
  out.customerName = {
    ...out.customerName,
    value: cleanLine(out.customerName.value, MAX_FIELD_LEN),
    sourceQuote: cleanLine(out.customerName.sourceQuote, MAX_QUOTE_LEN),
  };
  out.menuName = {
    ...out.menuName,
    value: cleanLine(out.menuName.value, MAX_FIELD_LEN),
    sourceQuote: cleanLine(out.menuName.sourceQuote, MAX_QUOTE_LEN),
  };
  out.packagingNote = {
    ...out.packagingNote,
    value: cleanLine(out.packagingNote.value, MAX_NOTE_LEN),
    sourceQuote: cleanLine(out.packagingNote.sourceQuote, MAX_QUOTE_LEN),
  };

  // --- Nota: tanpa foto nota, kosongkan hasil OCR karangan; harga tidak valid selalu ditandai buram ---
  if (ctx.hasReceiptPhoto === false) {
    out.ocrReceiptItems = [];
  } else {
    out.ocrReceiptItems = out.ocrReceiptItems.slice(0, MAX_OCR_ITEMS).map((it) => {
      const cleanRawName = cleanLine(it.rawName, MAX_FIELD_LEN);
      const validPrice = Number.isFinite(it.unitPrice) && it.unitPrice > 0 && it.unitPrice <= MAX_PRICE_PER_BOX;
      return validPrice
        ? { ...it, rawName: cleanRawName }
        : { ...it, rawName: cleanRawName, isBlurry: true, confidence: 'LOW' as const };
    });
  }

  // --- Baseline Sebelum vs Sesudah memakai jumlah AKHIR, agar yang dibandingkan hanya kemasan dan tambahan ---
  if (out.beforeRevisionBaseline && isValidQuantity(out.quantity.value)) {
    out.beforeRevisionBaseline = { ...out.beforeRevisionBaseline, quantity: out.quantity.value };
  }

  // --- Resep hanya dari daftar ---
  if (out.matchedRecipeId !== null && !ctx.recipeIds.includes(out.matchedRecipeId)) {
    out.matchedRecipeId = null;
  }

  return out;
}
