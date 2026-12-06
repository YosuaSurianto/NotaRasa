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

/** Format nomor pesanan NR-YYMMDD-NN dengan bulan 01..12 dan hari 01..31. */
export function isValidOrderId(id: string): boolean {
  return /^NR-\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])-\d{2,}$/.test(id);
}

/** Tautan wa.me dengan teks siap kirim. Tanpa nomor, pengguna memilih kontak sendiri. */
export function waLink(text: string, phone?: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/**
 * Batas teks aman untuk tautan wa.me. TIDAK ada angka resmi dari WhatsApp (dicek 2026-12-05,
 * sumber tidak resmi menyebut 140 atau sekitar 1000 karakter), jadi ini ambang konservatif.
 * Teks yang lebih panjang sebaiknya dikirim lewat tombol "Salin WA", bukan tautan.
 */
export const WA_LINK_MAX_TEXT_CHARS = 1000;

export function isWaLinkSafe(text: string): boolean {
  return text.length <= WA_LINK_MAX_TEXT_CHARS;
}

/**
 * Isian bebas yang memuat uang: tidak boleh muncul di SPK Dapur. Mencakup Rp, rb, ribu, ewu, jt, juta,
 * angka berpemisah ribuan (18.000), serta kata harga, DP, bayar, transfer, ongkir, diskon, HPP, margin, laba, modal.
 */
const MONEY_IN_TEXT =
  /\brp\s*\.?\s*\d|\d+\s*(?:rb|ribu|ewu|\u00e8wu|jt|juta|k)\b|\d{1,3}(?:\.\d{3})+\b(?!\s*(?:box|dus|pcs|porsi|bungkus|gram|kg|ml|liter)\b)|\b(?:juta|rupiah|idr|dp|harga|bayar|transfer|hpp|margin|laba|profit|modal|ongkir|diskon|biaya|uang)\b/i;

/** Nama kolom revisi yang berisi uang: seluruh revisinya dibuang dari SPK. */
const MONEY_FIELD = /harga|\bdp\b|bayar|biaya|total|ongkir|diskon|tarif|uang/i;

const KITCHEN_MONEY_PLACEHOLDER = '(menyebut biaya, lihat chat asli)';

/** Pastikan teks satu baris tanpa kontrol/bidi/newline agar tidak menyisipkan baris palsu di pesan WhatsApp. */
function oneLine(text: string): string {
  return text
    .replace(/[\r\n\u0000-\u001f\u007f\u202A-\u202E\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Isian bebas untuk dokumen dapur: bila menyebut uang, diganti rujukan ke chat asli. */
function kitchenSafe(text: string): string {
  const safe = oneLine(text);
  return MONEY_IN_TEXT.test(safe) ? KITCHEN_MONEY_PLACEHOLDER : safe;
}

/** Tanggal dan jam kirim untuk dokumen. Bila belum diisi, tertulis jelas, bukan kosong atau "undefined". */
function deliveryText(date: string, time: string): string {
  const d = date.trim() ? formatDateId(date) : '(tanggal belum diisi)';
  const t = time.trim() ? time : '(jam belum diisi)';
  return `${d}, ${t}`;
}

const orBlank = (value: string, fallback: string): string => {
  const cleaned = oneLine(value);
  return cleaned ? cleaned : fallback;
};

function orderDetails(
  order: ApprovedOrder,
  clean: (s: string) => string = oneLine,
): { packaging: string; addons: string[]; notes: string[] } {
  const ex = order.extraction;
  // Kemasan memakai angka hitung (order.packagingType), bukan extraction, supaya sama dengan HPP
  const option = PACKAGING_OPTIONS[order.packagingType];
  const note = clean(ex.packagingNote.value.trim());
  return {
    packaging: note ? `${option.label} (${note})` : option.label,
    addons: ex.addons.map((a) => clean(a.name)),
    notes: ex.specialNotes.map((n) => clean(n.text)),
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
    customerName: orBlank(ex.customerName.value, 'Pelanggan'),
    menuName: orBlank(ex.menuName.value, 'Pesanan katering'),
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
    bankAccount: oneLine(opts.bankAccount ?? BANK_ACCOUNT_FICTIVE),
  };
}

export function fakturToWhatsApp(f: FakturDoc): string {
  return [
    `*FAKTUR DP ${oneLine(f.orderId)}*`,
    `Kepada: ${oneLine(f.customerName)}`,
    '',
    `${oneLine(f.menuName)}`,
    `${f.quantity} box x ${formatRupiah(f.pricePerBox)} = ${formatRupiah(f.total)}`,
    ...f.details.map(oneLine),
    '',
    `Kirim: ${deliveryText(f.deliveryDate, f.deliveryTime)}`,
    '',
    `Total: ${formatRupiah(f.total)}`,
    `DP ${f.dpPct}%: *${formatRupiah(f.dp)}*`,
    `Sisa bayar: ${formatRupiah(f.remaining)}`,
    '',
    `Transfer ke: ${oneLine(f.bankAccount)}`,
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
  // SPK tidak boleh memuat uang: SEMUA isian bebas (catatan, nama tambahan, catatan kemasan, nama menu)
  // yang menyebut harga atau DP diganti rujukan ke chat asli
  const d = orderDetails(order, kitchenSafe);
  const notes = d.notes;
  const menuName = kitchenSafe(orBlank(ex.menuName.value, 'Pesanan katering'));
  const qty = order.quantity;

  const highlights: string[] = [
    `JAM ANTAR: ${orBlank(ex.deliveryTime.value, '(jam belum diisi)')}, ${
      ex.deliveryDate.value.trim() ? formatDateId(ex.deliveryDate.value) : '(tanggal belum diisi)'
    }`,
    `JUMLAH FINAL: ${qty} box`,
    `KEMASAN: ${d.packaging}`,
  ];
  if (d.addons.length > 0) highlights.push(`TAMBAHAN: ${d.addons.join(', ')}`);
  for (const n of notes) highlights.push(`CATATAN: ${n}`);
  for (const r of ex.cancelledRevisions) {
    const field = oneLine(r.field);
    const oldVal = oneLine(r.oldValue);
    const newVal = oneLine(r.newValue);
    // Revisi harga atau biaya tidak relevan untuk dapur dan tidak boleh bocor ke SPK
    if (MONEY_FIELD.test(field) || MONEY_IN_TEXT.test(oldVal) || MONEY_IN_TEXT.test(newVal)) continue;
    highlights.push(`REVISI ${field.toUpperCase()}: ${oldVal} sudah BATAL, jadi ${newVal}`);
  }

  const checklist = [
    'Cek semua bahan sudah lengkap',
    recipe ? `Masak ${kitchenSafe(recipe.name)} untuk ${qty} porsi` : `Masak ${menuName} untuk ${qty} porsi`,
    `Siapkan kemasan: ${d.packaging}`,
    ...(d.addons.length > 0 ? [`Siapkan tambahan: ${d.addons.join(', ')}`] : []),
    ...notes.map((n) => `Perhatikan: ${n}`),
    `Hitung ulang isi box: harus ${qty}`,
    `Siap diantar ${orBlank(ex.deliveryTime.value, '(jam belum diisi)')}`,
  ];

  return {
    orderId: order.orderId,
    menuName,
    quantity: qty,
    deliveryDate: ex.deliveryDate.value,
    deliveryTime: ex.deliveryTime.value,
    highlights,
    ingredients: order.shoppingItems.map((it) => ({ name: kitchenSafe(it.name), displayQty: it.displayQty })),
    checklist,
  };
}

export function spkToWhatsApp(s: SpkDoc): string {
  return [
    `*SPK DAPUR ${oneLine(s.orderId)}*`,
    `${oneLine(s.menuName)}: ${s.quantity} box`,
    '',
    '*REVISI PENTING & JAM ANTAR*',
    ...s.highlights.map((h) => `! ${oneLine(h)}`),
    '',
    '*Bahan*',
    ...s.ingredients.map((i) => `- ${oneLine(i.name)}: ${i.displayQty}`),
    '',
    '*Checklist masak*',
    ...s.checklist.map((c) => `[ ] ${oneLine(c)}`),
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

/** Identitas pesanan di kepala Daftar Belanja, supaya ketiga dokumen merujuk pesanan dan angka yang sama. */
export interface ShoppingMeta {
  orderId: string;
  menuName: string;
  quantity: number;
  deliveryDate: string;
  deliveryTime: string;
}

export interface ShoppingListDoc {
  groups: ShoppingGroup[];
  /** Modal Bahan (HPP). Tidak berubah oleh checkbox stok rumah. */
  totalHppBahan: number;
  /** Uang Belanja Pasar. Hanya item yang tidak ada di rumah. */
  totalMarketCashNeeded: number;
  /** Ada bila dibuat dari satu pesanan (buildShoppingListForOrder). Rekap gabungan tidak memilikinya. */
  meta?: ShoppingMeta;
}

/** Daftar Belanja satu pesanan, lengkap dengan nomor pesanan, jumlah, dan jadwal kirim. */
export function buildShoppingListForOrder(order: ApprovedOrder): ShoppingListDoc {
  const ex = order.extraction;
  return buildShoppingList(order.shoppingItems, {
    orderId: order.orderId,
    menuName: orBlank(ex.menuName.value, 'Pesanan katering'),
    quantity: order.quantity,
    deliveryDate: ex.deliveryDate.value,
    deliveryTime: ex.deliveryTime.value,
  });
}

export function buildShoppingList(items: ShoppingLineItem[], meta?: ShoppingMeta): ShoppingListDoc {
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
    ...(meta ? { meta } : {}),
  };
}

export function shoppingToWhatsApp(doc: ShoppingListDoc, title = 'DAFTAR BELANJA PASAR'): string {
  const m = doc.meta;
  const safeTitle = oneLine(title);
  const lines: string[] = [m ? `*${safeTitle} ${oneLine(m.orderId)}*` : `*${safeTitle}*`];
  if (m) {
    lines.push(`${oneLine(m.menuName)}: ${m.quantity} box`);
    lines.push(`Kirim: ${deliveryText(m.deliveryDate, m.deliveryTime)}`);
  }
  for (const g of doc.groups) {
    lines.push('', `*${g.label}*`);
    for (const it of g.items) {
      const stock = it.alreadyInStock ? ' (sudah ada di rumah)' : '';
      const flag = it.needsConfirmation ? ' [perlu dicek]' : '';
      lines.push(`[ ] ${oneLine(it.name)} ${it.displayQty}: ${formatRupiah(it.subtotal)}${stock}${flag}`);
    }
  }
  lines.push('', `Uang belanja pasar: *${formatRupiah(doc.totalMarketCashNeeded)}*`);
  lines.push(`Modal bahan (HPP): ${formatRupiah(doc.totalHppBahan)}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Satu sumber, tiga dokumen, angka identik
// ---------------------------------------------------------------------------

export interface DocumentSet {
  faktur: FakturDoc;
  spk: SpkDoc;
  shopping: ShoppingListDoc;
  texts: { faktur: string; spk: string; shopping: string };
  /** Daftar ketidaksesuaian antar dokumen. Kosong berarti ketiganya konsisten. */
  problems: string[];
}

const SPK_MONEY_LEAK =
  /\brp\s*\.?\s*\d|\d+\s*(?:rb|ribu|ewu|\u00e8wu|jt|juta)\b|\b(?:rupiah|idr|hpp|margin|laba|profit|modal|dp|ongkir|diskon|transfer)\b/i;
const FAKTUR_COST_LEAK = /\bhpp\b|\bmargin\b|\blaba\b|\bprofit\b|\bmodal\b/i;

/**
 * Periksa bahwa Faktur, SPK, dan Daftar Belanja dari satu pesanan memuat angka dan identitas yang
 * sama: nomor pesanan, jumlah, jadwal kirim, bahan beserta takarannya, dan total uang. Juga
 * memastikan SPK tidak memuat uang dan Faktur tidak membocorkan HPP atau margin.
 */
export function checkDocumentConsistency(
  order: ApprovedOrder,
  docs: Pick<DocumentSet, 'faktur' | 'spk' | 'shopping' | 'texts'>,
): string[] {
  const { faktur, spk, shopping, texts } = docs;
  const problems: string[] = [];

  if (!isValidOrderId(order.orderId)) problems.push(`Nomor pesanan "${order.orderId}" tidak sesuai format NR-YYMMDD-NN.`);
  const ids = [faktur.orderId, spk.orderId, shopping.meta?.orderId];
  if (ids.some((id) => id !== order.orderId)) problems.push('Nomor pesanan berbeda antar dokumen.');
  for (const [name, text] of Object.entries(texts)) {
    if (!text.includes(order.orderId)) problems.push(`Teks ${name} tidak memuat nomor pesanan.`);
  }

  const qtys = [order.quantity, faktur.quantity, spk.quantity, shopping.meta?.quantity];
  if (qtys.some((q) => q !== order.quantity)) problems.push('Jumlah box berbeda antar dokumen.');

  const when = (date: string | undefined, time: string | undefined) => `${date}|${time}`;
  const w = when(faktur.deliveryDate, faktur.deliveryTime);
  if (when(spk.deliveryDate, spk.deliveryTime) !== w || when(shopping.meta?.deliveryDate, shopping.meta?.deliveryTime) !== w) {
    problems.push('Tanggal atau jam kirim berbeda antar dokumen.');
  }

  if (faktur.quantity * faktur.pricePerBox !== faktur.total || faktur.total !== order.totalRevenue) {
    problems.push('Faktur: jumlah x harga per box tidak sama dengan total tagihan.');
  }
  if (faktur.dp + faktur.remaining !== faktur.total) problems.push('Faktur: DP ditambah sisa tidak sama dengan total.');

  const items = shopping.groups.flatMap((g) => g.items);
  const sameIngredients =
    spk.ingredients.length === order.shoppingItems.length &&
    order.shoppingItems.every(
      (it, i) => spk.ingredients[i].name === kitchenSafe(it.name) && spk.ingredients[i].displayQty === it.displayQty,
    ) &&
    items.length === order.shoppingItems.length;
  if (!sameIngredients) problems.push('Bahan atau takaran di SPK berbeda dari Daftar Belanja.');

  if (shopping.totalHppBahan !== order.totalHppBahan || shopping.totalMarketCashNeeded !== order.totalMarketCashNeeded) {
    problems.push('Total Daftar Belanja berbeda dari total pesanan.');
  }

  if (SPK_MONEY_LEAK.test(texts.spk)) problems.push('SPK memuat angka atau kata yang menyangkut uang.');
  if (FAKTUR_COST_LEAK.test(texts.faktur)) problems.push('Faktur memuat HPP atau margin.');
  return problems;
}

/** Bangun ketiga dokumen dari SATU ApprovedOrder, beserta teks WhatsApp dan hasil pemeriksaan konsistensi. */
export function buildDocumentSet(
  order: ApprovedOrder,
  recipe?: Recipe,
  opts: { dpPct?: number; bankAccount?: string } = {},
): DocumentSet {
  const faktur = buildFaktur(order, opts);
  const spk = buildSpk(order, recipe);
  const shopping = buildShoppingListForOrder(order);
  const texts = {
    faktur: fakturToWhatsApp(faktur),
    spk: spkToWhatsApp(spk),
    shopping: shoppingToWhatsApp(shopping),
  };
  return { faktur, spk, shopping, texts, problems: checkDocumentConsistency(order, { faktur, spk, shopping, texts }) };
}
