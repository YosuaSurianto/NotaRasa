import { ADDON_CATALOG, findAddon, PACKAGING_OPTIONS } from '../../data/addonCatalog';
import { MARKET_PRICE_BY_ID } from '../../data/marketPricesJogja';
import type {
  Addon,
  AIExtractionResult,
  ApprovedOrder,
  BeforeRevisionBaseline,
  CalcWarning,
  MarketPrice,
  MarketStall,
  OcrReceiptItem,
  OrderCalculation,
  PackagingType,
  PriceLayer,
  Recipe,
  ReviewFlag,
  ShoppingLineItem,
  UnitType,
} from '../../types/notarasa';
import { roundHalfAwayFromZero } from './rounding';
import {
  baseUnitOf,
  costForBaseQty,
  formatBaseQty,
  isSameFamily,
  scaleToOrder,
  toBaseQty,
} from './unitConverter';
import { isRealDate, isValidPricePerBox, isValidQuantity, isValidTime, MAX_QUANTITY } from './validation';

/**
 * Mesin hitung HPP (SCRUM-9). 100% deterministik: tidak memanggil AI dan tidak ada
 * Math.random atau Date.now di sini. Semua uang dalam rupiah bilangan bulat.
 *
 * Prioritas harga per bahan:
 *   0. Harga yang diisi pemilik (ownerPrices)
 *   1. Lapis 2: foto nota yang dikonfirmasi pemilik (NOTA_UMKM)
 *   2. Lapis 1: snapshot pasar resmi (PORTAL_RESMI)
 *   3. Lapis 3: estimasi (ESTIMASI), kuning sampai pemilik mencentang
 *
 * Masukan tidak valid (NaN, tak hingga, nol, negatif) TIDAK pernah dipakai diam-diam: harga
 * yang tidak valid diabaikan dan itemnya ditandai kuning, sedangkan data resep atau jumlah
 * yang rusak menghasilkan peringatan blocking yang mengunci tombol terbit.
 */

export const DEFAULT_TARGET_MARGIN_PCT = 50;
export const DEFAULT_DP_PCT = 50;
const PRICE_ROUNDING_STEP = 500;
const MAX_TARGET_MARGIN_PCT = 99;

export interface OwnerPrice {
  pricePerUnit: number;
  unit: UnitType;
}

export interface OrderInput {
  recipe: Recipe;
  quantity: number;
  packagingType: PackagingType;
  /** Add-on dari hasil ekstraksi. Harga dari katalog kode, bukan dari AI. */
  addons: Addon[];
  sellPricePerBox: number;
  /** Tenaga kerja, listrik, ongkir. 0 bila toggle overhead mati. */
  overheadOptional: number;
  targetMarginPct?: number;
  /**
   * Item nota yang SUDAH dikonfirmasi pemilik (lihat selectUsableReceiptItems).
   * Bila ada dua item untuk bahan yang sama, yang TERAKHIR dipakai. Harga tidak valid diabaikan.
   */
  confirmedReceiptItems?: OcrReceiptItem[];
  /** Harga yang diketik pemilik, per ingredientId. */
  ownerPrices?: Record<string, OwnerPrice>;
  /** Biaya add-on yang diketik pemilik untuk add-on tidak dikenal, kunci = addonKey. */
  ownerAddonCosts?: Record<string, number>;
  /** Kunci yang sudah dicentang pemilik, contoh "item:santan", "field:deliveryDate", "ocr:0". */
  confirmedKeys?: string[];
  /** ingredientId (atau id add-on) yang dicentang "Sudah Ada di Rumah". */
  inStockIds?: string[];
  /** Tabel harga alternatif. Default snapshot Jogja. */
  prices?: ReadonlyMap<string, MarketPrice>;
  /** Simulasi lonjakan harga, contoh { 'ayam-karkas': 1.1 }. Pengali tidak valid dianggap 1. */
  priceMultipliers?: Record<string, number>;
}

interface ResolvedPrice {
  pricePerUnit: number;
  priceUnit: UnitType;
  priceLayer: PriceLayer;
  sourceLabel: string;
  /** Ada masukan harga yang diabaikan: item wajib dicek pemilik. */
  ignoredInput: boolean;
}

/** Angka berhingga dan lebih dari 0. */
function isPositive(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

/** Angka tidak valid (NaN, negatif, tak hingga) menjadi 0. */
function positiveOrZero(n: number): number {
  return isPositive(n) ? n : 0;
}

function resolvePrice(id: string, recipeUnit: UnitType, input: OrderInput): ResolvedPrice {
  let ignored = '';

  const owner =
    input.ownerPrices && Object.hasOwn(input.ownerPrices, id) ? input.ownerPrices[id] : undefined;
  if (owner) {
    if (isPositive(owner.pricePerUnit) && isSameFamily(owner.unit, recipeUnit)) {
      return {
        pricePerUnit: owner.pricePerUnit,
        priceUnit: owner.unit,
        priceLayer: 'NOTA_UMKM',
        sourceLabel: 'Diisi pemilik',
        ignoredInput: false,
      };
    }
    ignored = 'harga pemilik tidak valid atau beda satuan, diabaikan';
  }

  const receipts = (input.confirmedReceiptItems ?? []).filter((r) => r.matchedIngredientId === id);
  const validReceipts = receipts.filter((r) => isPositive(r.unitPrice) && isSameFamily(r.unit, recipeUnit));
  if (validReceipts.length > 0) {
    // bila ada dua nota untuk bahan yang sama, yang terakhir menang
    const r = validReceipts[validReceipts.length - 1];
    return {
      pricePerUnit: r.unitPrice,
      priceUnit: r.unit,
      priceLayer: 'NOTA_UMKM',
      sourceLabel: 'Nota belanja (dikonfirmasi pemilik)',
      ignoredInput: false,
    };
  }
  if (receipts.length > 0 && !ignored) ignored = 'harga nota tidak valid atau beda satuan, diabaikan';

  const market = (input.prices ?? MARKET_PRICE_BY_ID).get(id);
  if (market && isPositive(market.pricePerUnit) && isSameFamily(market.unit, recipeUnit)) {
    const rawMult =
      input.priceMultipliers && Object.hasOwn(input.priceMultipliers, id)
        ? input.priceMultipliers[id]
        : undefined;
    const mult = rawMult !== undefined && isPositive(rawMult) ? rawMult : 1;
    const label = mult !== 1 ? `${market.sourceLabel}, simulasi x${mult}` : market.sourceLabel;
    return {
      pricePerUnit: Math.round(market.pricePerUnit * mult),
      priceUnit: market.unit,
      priceLayer: market.priceLayer,
      sourceLabel: ignored ? `${label} (${ignored})` : label,
      ignoredInput: Boolean(ignored),
    };
  }

  return {
    pricePerUnit: 0,
    priceUnit: recipeUnit,
    priceLayer: 'ESTIMASI',
    sourceLabel: market ? 'Satuan harga tidak cocok, isi manual' : 'Belum ada harga, isi manual',
    ignoredInput: Boolean(ignored),
  };
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function fallbackAddonSuffix(text: string): string {
  const norm = text.trim().toLowerCase();
  if (!norm) return 'lainnya';
  let h = 2166136261;
  for (let i = 0; i < norm.length; i += 1) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `x${(h >>> 0).toString(36)}`;
}

/** Kunci stabil sebuah add-on, dipakai untuk inStockIds, ownerAddonCosts, dan item:... */
export function addonKey(addon: Addon): string {
  const entry = findAddon(addon.name);
  if (entry) return `addon-${entry.id}`;
  const s = slug(addon.name);
  return `addon-${s || fallbackAddonSuffix(addon.name)}`;
}

/**
 * Persen dalam satuan sepersepuluh persen, bulat. 415.050 dari 900.000 menjadi 461 (46,1%).
 * Setengah dibulatkan menjauhi nol (55,55 menjadi 55,6 dan -54,45 menjadi -54,5).
 */
function tenthsOfPercent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return roundHalfAwayFromZero((part * 1000) / whole);
}

/**
 * Hitung satu pesanan: baris belanja, HPP, margin, uang belanja, saran harga.
 * Fungsi murni, aman dipanggil di useMemo setiap kali pemilik mengedit angka.
 */
export function calculateOrder(input: OrderInput): OrderCalculation {
  const { recipe } = input;
  const warnings: CalcWarning[] = [];

  // Masukan dari AI atau form bisa 0, negatif, pecahan, atau NaN: hitungan tetap aman, dan
  // yang rusak dijadikan peringatan blocking supaya tidak diterbitkan diam-diam.
  const quantity = positiveOrZero(input.quantity);
  const sellPricePerBox = positiveOrZero(input.sellPricePerBox);
  const overhead = positiveOrZero(input.overheadOptional);
  const rawTarget = input.targetMarginPct;
  const target =
    rawTarget === undefined || !Number.isFinite(rawTarget)
      ? DEFAULT_TARGET_MARGIN_PCT
      : Math.min(MAX_TARGET_MARGIN_PCT, Math.max(0, rawTarget));

  if (!isValidQuantity(input.quantity)) {
    warnings.push({
      key: 'quantity',
      label: 'Jumlah',
      message: `Jumlah harus bilangan bulat 1 sampai ${MAX_QUANTITY}.`,
      blocking: true,
    });
  }
  if (!Number.isFinite(recipe.basePortions) || recipe.basePortions <= 0) {
    warnings.push({
      key: 'recipe:portions',
      label: 'Resep',
      message: 'Takaran dasar resep (jumlah porsi) tidak valid, isi dulu.',
      blocking: true,
    });
  }
  if (recipe.ingredients.length === 0) {
    warnings.push({ key: 'recipe:empty', label: 'Resep', message: 'Resep belum punya bahan.', blocking: true });
  }

  const confirmed = new Set(input.confirmedKeys ?? []);
  const inStock = new Set(input.inStockIds ?? []);
  const items: ShoppingLineItem[] = [];

  // 1. Bahan resep (kemasan ditukar sesuai tipe yang disepakati)
  const boxBiasaId = PACKAGING_OPTIONS.BIASA.ingredientId;
  const hasSwappablePackaging = recipe.ingredients.some((i) => i.ingredientId === boxBiasaId);
  if (input.packagingType === 'PREMIUM' && !hasSwappablePackaging) {
    warnings.push({
      key: 'packaging',
      label: 'Kemasan',
      message: 'Resep ini tidak punya kemasan yang bisa ditukar ke premium: biayanya tidak berubah. Cek kemasan.',
      blocking: false,
    });
  }
  for (const ing of recipe.ingredients) {
    const isPackaging = ing.ingredientId === boxBiasaId;
    const option = PACKAGING_OPTIONS[input.packagingType];
    const id = isPackaging ? option.ingredientId : ing.ingredientId;
    const name = isPackaging ? option.label : ing.name;

    // Bahan tetap per pesanan (contoh bumbu/gas) tidak ikut jumlah box, tapi nol bila tidak ada pesanan
    const baseQty = ing.fixedPerOrder
      ? quantity > 0
        ? toBaseQty(ing.quantityPerBase, ing.unit)
        : 0
      : scaleToOrder(ing.quantityPerBase, ing.unit, recipe.basePortions, quantity);
    const price = resolvePrice(id, ing.unit, input);
    const subtotal = costForBaseQty(baseQty, price.pricePerUnit, price.priceUnit);
    const baseUnit = baseUnitOf(ing.unit);

    items.push({
      ingredientId: id,
      name,
      stall: ing.stall,
      normalizedBaseQty: baseQty,
      baseUnit,
      displayQty: formatBaseQty(baseQty, baseUnit),
      unitPrice: price.pricePerUnit,
      priceUnit: price.priceUnit,
      subtotal,
      priceLayer: price.priceLayer,
      sourceLabel: price.sourceLabel,
      needsConfirmation:
        (price.priceLayer === 'ESTIMASI' || price.ignoredInput) && !confirmed.has(`item:${id}`),
      alreadyInStock: inStock.has(id),
    });
  }

  // 2. Add-on (harga dari katalog kode, bukan dari AI). Add-on yang sama disatukan.
  const usedKeys = new Set<string>();
  for (const addon of input.addons) {
    const key = addonKey(addon);
    if (usedKeys.has(key)) continue; // duplikat (contoh "Lalapan" dan "lalapan segar"): jangan ditagih dua kali
    usedKeys.add(key);

    const entry = findAddon(addon.name);
    const perBox = (entry?.costType ?? addon.costType) === 'PER_BOX';
    const baseQty = quantity > 0 ? (perBox ? quantity : 1) : 0;
    const baseUnit = perBox ? 'pcs' : 'paket';

    let unitCost: number;
    let layer: PriceLayer;
    let label: string;
    let stall: MarketStall;
    let mismatch = false;
    const owner =
      input.ownerAddonCosts && Object.hasOwn(input.ownerAddonCosts, key)
        ? input.ownerAddonCosts[key]
        : undefined;
    if (entry) {
      stall = entry.stall;
      if (owner !== undefined && isPositive(owner)) {
        unitCost = Math.round(owner);
        layer = 'NOTA_UMKM';
        label = 'Diisi pemilik';
      } else {
        unitCost = entry.unitCost;
        layer = entry.priceLayer;
        label = entry.sourceLabel;
        const chatCost = Math.round(positiveOrZero(addon.estimatedUnitCost));
        if (chatCost > 0 && chatCost !== entry.unitCost) {
          mismatch = true;
          label = `${label} (di chat tertulis Rp${chatCost}, katalog Rp${entry.unitCost}, cek)`;
        }
      }
    } else {
      stall = 'LAINNYA';
      if (owner !== undefined && isPositive(owner)) {
        unitCost = Math.round(owner);
        layer = 'NOTA_UMKM';
        label = 'Diisi pemilik';
      } else {
        unitCost = Math.round(positiveOrZero(addon.estimatedUnitCost));
        layer = 'ESTIMASI';
        label = 'Estimasi AI, belum ada di katalog';
      }
    }

    items.push({
      ingredientId: key,
      name: entry ? entry.name : addon.name.trim(),
      stall,
      normalizedBaseQty: baseQty,
      baseUnit,
      displayQty: formatBaseQty(baseQty, baseUnit),
      unitPrice: unitCost,
      priceUnit: baseUnit,
      subtotal: roundHalfAwayFromZero(baseQty * unitCost),
      priceLayer: layer,
      sourceLabel: label,
      needsConfirmation: (layer === 'ESTIMASI' || mismatch) && !confirmed.has(`item:${key}`),
      alreadyInStock: inStock.has(key),
    });
  }

  // Bahan atau add-on tanpa harga (0) menurunkan HPP diam-diam: kunci sampai harga diisi
  for (const it of items) {
    if (it.priceLayer === 'ESTIMASI' && it.unitPrice === 0) {
      warnings.push({
        key: `price:${it.ingredientId}`,
        label: `Harga ${it.name}`,
        message: `${it.name} belum punya harga, isi harganya dulu. Mencentang saja tidak cukup.`,
        blocking: true,
      });
    }
  }

  // 3. Total dan margin. Aturan pembulatan (U-08): subtotal ke rupiah terdekat (sudah di atas),
  // margin 1 desimal, harga saran kelipatan Rp500. Margin dihitung dari bilangan bulat
  // (per sepuluh persen) agar kasus setengah seperti 55,55 menjadi 55,6 tanpa gangguan floating point.
  const totalHppBahan = items.reduce((sum, it) => sum + it.subtotal, 0);
  const totalMarketCashNeeded = items.reduce((sum, it) => sum + (it.alreadyInStock ? 0 : it.subtotal), 0);
  const totalRevenue = sellPricePerBox * quantity;
  const grossProfit = totalRevenue - totalHppBahan;
  const netProfit = grossProfit - overhead;
  const grossTenths = tenthsOfPercent(grossProfit, totalRevenue);
  const grossMarginPct = grossTenths / 10;
  const netMarginPct = tenthsOfPercent(netProfit, totalRevenue) / 10;
  // Status memakai angka yang tampil (1 desimal) supaya "50,0%" tidak pernah berstatus merah
  const marginOk = totalRevenue > 0 && grossTenths >= Math.round(target * 10);
  const hppPerBox = quantity > 0 ? totalHppBahan / quantity : 0;

  return {
    quantity,
    packagingType: input.packagingType,
    warnings,
    sellPricePerBox,
    totalRevenue,
    totalHppBahan,
    hppPerBox,
    grossProfit,
    grossMarginPct,
    overheadOptional: overhead,
    netProfit,
    netMarginPct,
    targetMarginPct: target,
    marginStatus: marginOk ? 'AMAN' : 'PERINGATAN',
    recommendedSellPricePerBox: recommendSellPrice(hppPerBox, target),
    totalMarketCashNeeded,
    shoppingItems: items,
    unconfirmedItemIds: items.filter((it) => it.needsConfirmation).map((it) => it.ingredientId),
  };
}

/**
 * Saran harga jual per box, kelipatan Rp500 ke atas:
 * ceil((hppPerBox / (1 - target/100)) / 500) * 500.
 * Epsilon kecil mencegah batas pas (misal 38,0000000001) naik satu langkah.
 */
export function recommendSellPrice(hppPerBox: number, targetMarginPct: number): number {
  if (!isPositive(hppPerBox) || !Number.isFinite(targetMarginPct) || targetMarginPct >= 100) return 0;
  const raw = (hppPerBox * 100) / (100 - Math.max(0, targetMarginPct));
  return Math.ceil(raw / PRICE_ROUNDING_STEP - 1e-9) * PRICE_ROUNDING_STEP;
}

export interface BeforeAfter {
  /** null bila ekstraksi tidak punya beforeRevisionBaseline yang valid. */
  before: OrderCalculation | null;
  after: OrderCalculation;
  deltaHpp: number;
  deltaGrossMarginPts: number;
}

/** Komparasi Sebelum vs Sesudah revisi dengan harga jual yang sama. */
export function compareBeforeAfter(
  input: OrderInput,
  baseline: BeforeRevisionBaseline | undefined,
): BeforeAfter {
  const after = calculateOrder(input);
  if (!baseline || !isValidQuantity(baseline.quantity)) {
    return { before: null, after, deltaHpp: 0, deltaGrossMarginPts: 0 };
  }
  const before = calculateOrder({
    ...input,
    quantity: baseline.quantity,
    packagingType: baseline.packagingType,
    addons: baseline.hadAddons ? input.addons : [],
  });
  return {
    before,
    after,
    deltaHpp: after.totalHppBahan - before.totalHppBahan,
    // selisih dua angka 1 desimal, dibulatkan lagi agar tidak muncul -8,300000000000004
    deltaGrossMarginPts: roundHalfAwayFromZero((after.grossMarginPct - before.grossMarginPct) * 10) / 10,
  };
}

export interface ScalingRules {
  /** Diskalakan per porsi: jumlah dan biaya naik turun bersama jumlah box. */
  perBox: Array<{ ingredientId: string; name: string }>;
  /** Tetap per pesanan: sama untuk 1 atau 100 box. */
  fixedPerOrder: Array<{ ingredientId: string; name: string }>;
  /** Add-on di katalog dan jenis biayanya. */
  addons: Array<{ id: string; name: string; costType: 'PER_BOX' | 'PER_ORDER' }>;
}

/** Daftar bahan per box vs tetap per pesanan untuk sebuah resep (kartu SCRUM-9, audit U-08). */
export function getScalingRules(recipe: Recipe): ScalingRules {
  const pick = (fixed: boolean) =>
    recipe.ingredients
      .filter((i) => Boolean(i.fixedPerOrder) === fixed)
      .map((i) => ({ ingredientId: i.ingredientId, name: i.name }));
  return {
    perBox: pick(false),
    fixedPerOrder: pick(true),
    addons: ADDON_CATALOG.map((a) => ({ id: a.id, name: a.name, costType: a.costType })),
  };
}

/** Harga jual: kesepakatan di chat bila ada, jika tidak harga default resep. */
export function resolveSellPrice(extraction: AIExtractionResult, recipe: Recipe): number {
  return extraction.agreedUnitPrice.value ?? recipe.defaultSellPrice;
}

/** Bangun OrderInput dari hasil ekstraksi AI. `overrides` untuk edit pemilik di Langkah 2. */
export function inputFromExtraction(
  extraction: AIExtractionResult,
  recipe: Recipe,
  overrides: Partial<OrderInput> = {},
): OrderInput {
  return {
    recipe,
    quantity: extraction.quantity.value,
    packagingType: extraction.packagingType.value,
    addons: extraction.addons,
    sellPricePerBox: resolveSellPrice(extraction, recipe),
    overheadOptional: 0,
    ...overrides,
  };
}

/**
 * Item nota yang boleh jadi Lapis 2: HANYA yang dikonfirmasi pemilik lewat kunci "ocr:<indeks>"
 * (kartu SCRUM-9: "Nota UMKM confirmed"), dan harganya valid. Nota yang jelas pun tidak dikunci
 * otomatis, dan nota buram tidak pernah mengunci HPP tanpa klik pemilik.
 */
export function selectUsableReceiptItems(
  items: OcrReceiptItem[],
  confirmedKeys: string[] = [],
): OcrReceiptItem[] {
  const confirmed = new Set(confirmedKeys);
  return items.filter((it, i) => confirmed.has(`ocr:${i}`) && isPositive(it.unitPrice));
}

/** DP dari total tagihan. Default 50%, persen tidak valid memakai default, dibatasi 0 sampai 100. */
export function calculateDownPayment(totalRevenue: number, dpPct = DEFAULT_DP_PCT): { dp: number; remaining: number } {
  const pct = Number.isFinite(dpPct) ? Math.min(100, Math.max(0, dpPct)) : DEFAULT_DP_PCT;
  const total = positiveOrZero(totalRevenue);
  const dp = roundHalfAwayFromZero((total * pct) / 100);
  return { dp, remaining: total - dp };
}

// ---------------------------------------------------------------------------
// Gerbang manusia (Aturan #6)
// ---------------------------------------------------------------------------

type FieldKey =
  | 'customerName'
  | 'menuName'
  | 'quantity'
  | 'deliveryDate'
  | 'deliveryTime'
  | 'packagingType'
  | 'packagingNote'
  | 'agreedUnitPrice';

const REVIEWABLE_FIELDS: ReadonlyArray<readonly [FieldKey, string]> = [
  ['customerName', 'Nama pelanggan'],
  ['menuName', 'Menu'],
  ['quantity', 'Jumlah'],
  ['deliveryDate', 'Tanggal kirim'],
  ['deliveryTime', 'Jam kirim'],
  ['packagingType', 'Kemasan'],
  ['packagingNote', 'Catatan kemasan'],
  ['agreedUnitPrice', 'Harga per box'],
];

/** Alasan nilai field tidak valid (kosong atau salah format), atau null bila nilainya layak. */
function invalidReason(extraction: AIExtractionResult, field: FieldKey): string | null {
  switch (field) {
    case 'customerName':
      return extraction.customerName.value.trim() === '' ? 'Nama pelanggan kosong, isi dulu.' : null;
    case 'menuName':
      return extraction.menuName.value.trim() === '' ? 'Nama menu kosong, isi dulu.' : null;
    case 'quantity':
      return isValidQuantity(extraction.quantity.value)
        ? null
        : `Jumlah harus bilangan bulat 1 sampai ${MAX_QUANTITY}.`;
    case 'deliveryDate': {
      const v = extraction.deliveryDate.value;
      if (v.trim() === '') return 'Tanggal kirim kosong, isi dulu.';
      return isRealDate(v) ? null : 'Tanggal kirim tidak valid, isi ulang.';
    }
    case 'deliveryTime': {
      const v = extraction.deliveryTime.value;
      if (v.trim() === '') return 'Jam kirim kosong, isi dulu.';
      return isValidTime(v) ? null : 'Format jam harus seperti 08.00 WIB.';
    }
    case 'agreedUnitPrice': {
      const v = extraction.agreedUnitPrice.value;
      return v === null || isValidPricePerBox(v) ? null : 'Harga per box tidak masuk akal, isi ulang.';
    }
    default:
      return null;
  }
}

/**
 * Semua hal yang harus dicek pemilik sebelum dokumen terbit:
 * - nilai kosong atau tidak valid (blocking: harus diperbaiki, dicentang pun tidak membuka),
 * - field AI yang ragu, menu belum cocok resep, nota buram, bahan estimasi (boleh dicentang),
 * - peringatan hitungan (resep rusak, harga belum ada, kemasan tidak bisa ditukar).
 * Item bahan yang sudah dicentang (calculateOrder dengan confirmedKeys) tidak muncul lagi.
 */
export function collectReviewFlags(extraction: AIExtractionResult, calc: OrderCalculation): ReviewFlag[] {
  const flags: ReviewFlag[] = [];

  for (const [field, label] of REVIEWABLE_FIELDS) {
    const bad = invalidReason(extraction, field);
    if (bad) {
      flags.push({ key: `field:${field}`, label, reason: bad, blocking: true });
      continue;
    }
    const f = extraction[field];
    if (f.needsReview) {
      flags.push({ key: `field:${field}`, label, reason: f.reviewReason ?? 'AI ragu, mohon dicek.' });
    }
  }

  extraction.specialNotes.forEach((n, i) => {
    if (n.needsReview) {
      flags.push({
        key: `note:${i}`,
        label: `Catatan: ${n.text}`,
        reason: n.reviewReason ?? 'Maksud catatan belum jelas, mohon dicek.',
      });
    }
  });

  if (extraction.matchedRecipeId === null) {
    flags.push({ key: 'recipe', label: 'Menu', reason: 'Menu belum cocok dengan resep mana pun. Pilih resep.' });
  }

  extraction.ocrReceiptItems.forEach((it, i) => {
    if (it.isBlurry || it.confidence === 'LOW') {
      flags.push({
        key: `ocr:${i}`,
        label: `Nota: ${it.rawName}`,
        reason: 'Tulisan nota buram atau ragu. Cek harga sebelum dipakai.',
      });
    }
  });

  for (const it of calc.shoppingItems) {
    // bahan tanpa harga sudah masuk lewat peringatan blocking di bawah
    if (it.needsConfirmation && !(it.priceLayer === 'ESTIMASI' && it.unitPrice === 0)) {
      flags.push({
        key: `item:${it.ingredientId}`,
        label: `Harga ${it.name}`,
        reason: `${it.sourceLabel}. Harga ini estimasi atau perlu dicek, konfirmasi dulu.`,
      });
    }
  }

  for (const w of calc.warnings) {
    flags.push({ key: w.key, label: w.label, reason: w.message, blocking: w.blocking });
  }

  return flags;
}

/** Flag yang belum beres: blocking selalu belum beres, sisanya belum beres sampai dicentang. */
export function unresolvedFlags(flags: ReviewFlag[], confirmedKeys: string[]): ReviewFlag[] {
  const confirmed = new Set(confirmedKeys);
  return flags.filter((f) => f.blocking || !confirmed.has(f.key));
}

/** Tombol "Terbitkan 3 Dokumen" aktif hanya jika tidak ada flag yang belum beres. */
export function canPublishDocuments(
  extraction: AIExtractionResult,
  calc: OrderCalculation,
  confirmedKeys: string[],
): boolean {
  return unresolvedFlags(collectReviewFlags(extraction, calc), confirmedKeys).length === 0;
}

// ---------------------------------------------------------------------------
// Pesanan yang disetujui
// ---------------------------------------------------------------------------

export function buildApprovedOrder(params: {
  orderId: string;
  createdAt: string;
  extraction: AIExtractionResult;
  calc: OrderCalculation;
}): ApprovedOrder {
  const { orderId, createdAt, extraction, calc } = params;
  return {
    orderId,
    createdAt,
    extraction,
    quantity: calc.quantity,
    packagingType: calc.packagingType,
    sellPricePerBox: calc.sellPricePerBox,
    overheadOptional: calc.overheadOptional,
    totalRevenue: calc.totalRevenue,
    totalHppBahan: calc.totalHppBahan,
    totalMarketCashNeeded: calc.totalMarketCashNeeded,
    grossMarginPct: calc.grossMarginPct,
    netMarginPct: calc.netMarginPct,
    shoppingItems: calc.shoppingItems,
    status: 'MENUNGGU_DP',
  };
}
