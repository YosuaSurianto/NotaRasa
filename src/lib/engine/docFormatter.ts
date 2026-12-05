import { PACKAGING_OPTIONS } from '../../data/addonCatalog';
import type { ApprovedOrder, MarketStall, Recipe, ShoppingLineItem } from '../../types/notarasa';
import { calculateDownPayment, DEFAULT_DP_PCT } from './hppCalculator';
import { formatRupiah } from './format';
import { isRealDate, todayWibIso, weekdayOf } from './validation';

/**
 * Pembuat 3 dokumen dari SATU sumber: ApprovedOrder.
 *  - Faktur DP (untuk pembeli): ada harga, DP, sisa. TIDAK ada HPP atau margin.
 *  - SPK Dapur: TIDAK ada harga atau profit sama sekali.
 *  - Daftar Belanja Pasar: per lapak, dengan checkbox "Sudah Ada di Rumah".
 * Setiap dokumen punya versi struktur (untuk kartu ekspor PNG) dan versi teks WhatsApp.
 */

export const BANK_ACCOUNT_FICTIVE = 'BCA 1234 5678 90 a.n. Dapur Contoh (rekening fiktif untuk demo)';

export const STALL_ORDER: readonly MarketStall[] = ['AYAM_DAGING', 'SAYUR_CABAI', 'SEMBAKO', 'KEMASAN', 'LAINNYA'];

export const STALL_LABEL: Readonly<Record<MarketStall, string>> = {
  AYAM_DAGING: 'Ayam & Daging',
  SAYUR_CABAI: 'Sayur & Cabai',
  SEMBAKO: 'Sembako',
  KEMASAN: 'Kemasan',
  LAINNYA: 'Lainnya',
};

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/**
 * "2026-12-12" menjadi "Sabtu, 12 Des 2026". Tanggal yang tidak nyata di kalender
 * (2026-13-01, 2026-02-30) dan format lain dikembalikan apa adanya.
 */
export function formatDateId(iso: string): string {
  if (!isRealDate(iso)) return iso;
  const [y, mo, d] = iso.split('-');
  return `${HARI[weekdayOf(iso)]}, ${Number(d)} ${BULAN[Number(mo) - 1]} ${y}`;
}

/**
 * Nomor pesanan "NR-261205-01". Memakai tanggal WIB (UTC+7) walau server berjalan di UTC.
 * Urutan tidak valid (negatif, pecahan, NaN) dipaksa menjadi bilangan bulat minimal 1.
 */
export function makeOrderId(now: Date, sequence: number): string {
  const wib = todayWibIso(now); // YYYY-MM-DD
  const seq = Number.isFinite(sequence) ? Math.max(1, Math.floor(sequence)) : 1;
  return `NR-${wib.slice(2, 4)}${wib.slice(5, 7)}${wib.slice(8, 10)}-${String(seq).padStart(2, '0')}`;
}

/** Tautan wa.me dengan teks siap kirim. Tanpa nomor, pengguna memilih kontak sendiri. */
export function waLink(text: string, phone?: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Kata yang menandakan catatan bebas memuat uang: tidak boleh muncul di SPK Dapur. */
const MONEY_IN_TEXT = /\brp\s*\.?\s*\d|\d+\s*(?:rb|ribu|k)\b|\bdp\b|\bharga\b|\bbayar\b|\btransfer\b/i;

function orderDetails(order: ApprovedOrder): { packaging: string; addons: string[]; notes: string[] } {
  const ex = order.extraction;
  // Kemasan memakai angka hitung (order.packagingType), bukan extraction, supaya sama dengan HPP
  const option = PACKAGING_OPTIONS[order.packagingType];
  const note = ex.packagingNote.value.trim();
  return {
    packaging: note ? `${option.label} (${note})` : option.label,
    addons: ex.addons.map((a) => a.name),
    notes: ex.specialNotes.map((n) => n.text),
  };
}

// ---------------------------------------------------------------------------
// Faktur DP
// ---------------------------------------------------------------------------

export interface FakturDoc {
  orderId: string;
  issuedAt: string;
  customerName: string;
  menuName: string;
  quantity: number;
  pricePerBox: number;
  total: number;
  dpPct: number;
  dp: number;
  remaining: number;
  deliveryDate: string;
  deliveryTime: string;
  details: string[];
  bankAccount: string;
}

export function buildFaktur(order: ApprovedOrder, opts: { dpPct?: number; bankAccount?: string } = {}): FakturDoc {
  const ex = order.extraction;
  const dpPct = opts.dpPct ?? DEFAULT_DP_PCT;
  const { dp, remaining } = calculateDownPayment(order.totalRevenue, dpPct);
  const d = orderDetails(order);
  const details = [`Kemasan: ${d.packaging}`];
  if (d.addons.length > 0) details.push(`Tambahan: ${d.addons.join(', ')}`);
  for (const n of d.notes) details.push(`Catatan: ${n}`);
  return {
    orderId: order.orderId,
    issuedAt: order.createdAt,
    customerName: ex.customerName.value,
    menuName: ex.menuName.value,
    // Jumlah dari angka hitung, sama dengan total tagihan
    quantity: order.quantity,
    pricePerBox: order.sellPricePerBox,
    total: order.totalRevenue,
    dpPct,
    dp,
    remaining,
    deliveryDate: ex.deliveryDate.value,
    deliveryTime: ex.deliveryTime.value,
    details,
    bankAccount: opts.bankAccount ?? BANK_ACCOUNT_FICTIVE,
  };
}

export function fakturToWhatsApp(f: FakturDoc): string {
  return [
    `*FAKTUR DP ${f.orderId}*`,
    `Kepada: ${f.customerName}`,
    '',
    `${f.menuName}`,
    `${f.quantity} box x ${formatRupiah(f.pricePerBox)} = ${formatRupiah(f.total)}`,
    ...f.details,
    '',
    `Kirim: ${formatDateId(f.deliveryDate)}, ${f.deliveryTime}`,
    '',
    `Total: ${formatRupiah(f.total)}`,
    `DP ${f.dpPct}%: *${formatRupiah(f.dp)}*`,
    `Sisa bayar: ${formatRupiah(f.remaining)}`,
    '',
    `Transfer ke: ${f.bankAccount}`,
    'Terima kasih sudah memesan.',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// SPK Dapur (tanpa harga atau profit)
// ---------------------------------------------------------------------------

export interface SpkDoc {
  orderId: string;
  menuName: string;
  quantity: number;
  deliveryDate: string;
  deliveryTime: string;
  /** Kotak merah REVISI PENTING & JAM ANTAR. */
  highlights: string[];
  /** Bahan dan jumlah, tanpa harga. */
  ingredients: Array<{ name: string; displayQty: string }>;
  checklist: string[];
}

export function buildSpk(order: ApprovedOrder, recipe?: Recipe): SpkDoc {
  const ex = order.extraction;
  const d = orderDetails(order);

  // SPK tidak boleh memuat uang: catatan bebas yang menyebut harga atau DP diganti rujukan ke chat asli
  const notes = d.notes.map((n) => (MONEY_IN_TEXT.test(n) ? '(catatan menyebut biaya, lihat chat asli)' : n));
  const qty = order.quantity;

  const highlights: string[] = [
    `JAM ANTAR: ${ex.deliveryTime.value}, ${formatDateId(ex.deliveryDate.value)}`,
    `JUMLAH FINAL: ${qty} box`,
    `KEMASAN: ${d.packaging}`,
  ];
  if (d.addons.length > 0) highlights.push(`TAMBAHAN: ${d.addons.join(', ')}`);
  for (const n of notes) highlights.push(`CATATAN: ${n}`);
  for (const r of ex.cancelledRevisions) {
    highlights.push(`REVISI ${r.field.toUpperCase()}: ${r.oldValue} sudah BATAL, jadi ${r.newValue}`);
  }

  const checklist = [
    'Cek semua bahan sudah lengkap',
    recipe ? `Masak ${recipe.name} untuk ${qty} porsi` : `Masak ${ex.menuName.value} untuk ${qty} porsi`,
    `Siapkan kemasan: ${d.packaging}`,
    ...(d.addons.length > 0 ? [`Siapkan tambahan: ${d.addons.join(', ')}`] : []),
    ...notes.map((n) => `Perhatikan: ${n}`),
    `Hitung ulang isi box: harus ${qty}`,
    `Siap diantar ${ex.deliveryTime.value}`,
  ];

  return {
    orderId: order.orderId,
    menuName: ex.menuName.value,
    quantity: qty,
    deliveryDate: ex.deliveryDate.value,
    deliveryTime: ex.deliveryTime.value,
    highlights,
    ingredients: order.shoppingItems.map((it) => ({ name: it.name, displayQty: it.displayQty })),
    checklist,
  };
}

export function spkToWhatsApp(s: SpkDoc): string {
  return [
    `*SPK DAPUR ${s.orderId}*`,
    `${s.menuName}: ${s.quantity} box`,
    '',
    '*REVISI PENTING & JAM ANTAR*',
    ...s.highlights.map((h) => `! ${h}`),
    '',
    '*Bahan*',
    ...s.ingredients.map((i) => `- ${i.name}: ${i.displayQty}`),
    '',
    '*Checklist masak*',
    ...s.checklist.map((c) => `[ ] ${c}`),
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Daftar Belanja Pasar (per lapak)
// ---------------------------------------------------------------------------

export interface ShoppingGroup {
  stall: MarketStall;
  label: string;
  items: ShoppingLineItem[];
  /** Total modal bahan di lapak ini, termasuk item yang sudah ada di rumah. */
  subtotal: number;
  /** Uang yang perlu dibawa ke lapak ini. */
  cashSubtotal: number;
}

export interface ShoppingListDoc {
  groups: ShoppingGroup[];
  /** Modal Bahan (HPP). Tidak berubah oleh checkbox stok rumah. */
  totalHppBahan: number;
  /** Uang Belanja Pasar. Hanya item yang tidak ada di rumah. */
  totalMarketCashNeeded: number;
}

export function buildShoppingList(items: ShoppingLineItem[]): ShoppingListDoc {
  const groups: ShoppingGroup[] = [];
  for (const stall of STALL_ORDER) {
    const inStall = items.filter((it) => it.stall === stall);
    if (inStall.length === 0) continue;
    groups.push({
      stall,
      label: STALL_LABEL[stall],
      items: inStall,
      subtotal: inStall.reduce((s, it) => s + it.subtotal, 0),
      cashSubtotal: inStall.reduce((s, it) => s + (it.alreadyInStock ? 0 : it.subtotal), 0),
    });
  }
  return {
    groups,
    totalHppBahan: items.reduce((s, it) => s + it.subtotal, 0),
    totalMarketCashNeeded: items.reduce((s, it) => s + (it.alreadyInStock ? 0 : it.subtotal), 0),
  };
}

export function shoppingToWhatsApp(doc: ShoppingListDoc, title = 'DAFTAR BELANJA PASAR'): string {
  const lines: string[] = [`*${title}*`];
  for (const g of doc.groups) {
    lines.push('', `*${g.label}*`);
    for (const it of g.items) {
      const stock = it.alreadyInStock ? ' (sudah ada di rumah)' : '';
      const flag = it.needsConfirmation ? ' [perlu dicek]' : '';
      lines.push(`[ ] ${it.name} ${it.displayQty}: ${formatRupiah(it.subtotal)}${stock}${flag}`);
    }
  }
  lines.push('', `Uang belanja pasar: *${formatRupiah(doc.totalMarketCashNeeded)}*`);
  lines.push(`Modal bahan (HPP): ${formatRupiah(doc.totalHppBahan)}`);
  return lines.join('\n');
}
