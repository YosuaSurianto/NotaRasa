import { findAddon, PACKAGING_OPTIONS } from '../../data/addonCatalog';
import { MARKET_PRICE_BY_ID } from '../../data/marketPricesJogja';
import type {
  Addon,
  AIExtractionResult,
  ApprovedOrder,
  BeforeRevisionBaseline,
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
import {
  baseUnitOf,
  costForBaseQty,
  formatBaseQty,
  isSameFamily,
  scaleToOrder,
  toBaseQty,
} from './unitConverter';

/**
 * Mesin hitung HPP. 100% deterministik: tidak memanggil AI dan tidak ada
 * Math.random atau Date.now di sini. Semua uang dalam rupiah bilangan bulat.
 *
 * Prioritas harga per bahan:
 *   0. Harga yang diisi pemilik (ownerPrices)
 *   1. Lapis 2: foto nota yang dikonfirmasi pemilik (NOTA_UMKM)
 *   2. Lapis 1: snapshot pasar resmi (PORTAL_RESMI)
 *   3. Lapis 3: estimasi (ESTIMASI), kuning sampai pemilik mencentang
 */

export const DEFAULT_TARGET_MARGIN_PCT = 50;
export const DEFAULT_DP_PCT = 50;
const PRICE_ROUNDING_STEP = 500;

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
  /** Item nota yang boleh dipakai sebagai Lapis 2 (lihat selectUsableReceiptItems). */
  confirmedReceiptItems?: OcrReceiptItem[];
  /** Harga yang diketik pemilik, per ingredientId. */
  ownerPrices?: Record<string, OwnerPrice>;
  /** Biaya add-on yang diketik pemilik untuk add-on tidak dikenal, kunci = key add-on. */
  ownerAddonCosts?: Record<string, number>;
  /** Kunci yang sudah dicentang pemilik, contoh "item:santan", "field:deliveryDate", "ocr:0". */
  confirmedKeys?: string[];
  /** ingredientId (atau id add-on) yang dicentang "Sudah Ada di Rumah". */
  inStockIds?: string[];
  /** Tabel harga alternatif. Default snapshot Jogja. */
  prices?: ReadonlyMap<string, MarketPrice>;
  /** Simulasi lonjakan harga, contoh { 'ayam-karkas': 1.1 }. Hanya mengalikan harga pasar Lapis 1 dan 3. */
  priceMultipliers?: Record<string, number>;
}

interface ResolvedPrice {
  pricePerUnit: number;
  priceUnit: UnitType;
  priceLayer: PriceLayer;
  sourceLabel: string;
}

function resolvePrice(id: string, recipeUnit: UnitType, input: OrderInput): ResolvedPrice {
  const owner = input.ownerPrices?.[id];
  if (owner && isSameFamily(owner.unit, recipeUnit)) {
    return {
      pricePerUnit: owner.pricePerUnit,
      priceUnit: owner.unit,
      priceLayer: 'NOTA_UMKM',
      sourceLabel: 'Diisi pemilik',
    };
  }

  const receipt = input.confirmedReceiptItems?.find(
    (r) => r.matchedIngredientId === id && isSameFamily(r.unit, recipeUnit),
  );
  if (receipt) {
    return {
      pricePerUnit: receipt.unitPrice,
      priceUnit: receipt.unit,
      priceLayer: 'NOTA_UMKM',
      sourceLabel: 'Nota belanja (dikonfirmasi pemilik)',
    };
  }

  const market = (input.prices ?? MARKET_PRICE_BY_ID).get(id);
  if (market && isSameFamily(market.unit, recipeUnit)) {
    const mult = input.priceMultipliers?.[id] ?? 1;
    return {
      pricePerUnit: Math.round(market.pricePerUnit * mult),
      priceUnit: market.unit,
      priceLayer: market.priceLayer,
      sourceLabel: mult !== 1 ? `${market.sourceLabel}, simulasi x${mult}` : market.sourceLabel,
    };
  }

  return {
    pricePerUnit: 0,
    priceUnit: recipeUnit,
    priceLayer: 'ESTIMASI',
    sourceLabel: market ? 'Satuan harga tidak cocok, isi manual' : 'Belum ada harga, isi manual',
  };
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Kunci stabil sebuah add-on, dipakai untuk inStockIds, ownerAddonCosts, dan item:... */
export function addonKey(addon: Addon): string {
  const entry = findAddon(addon.name);
  return `addon-${entry ? entry.id : slug(addon.name)}`;
}

/**
 * Hitung satu pesanan: baris belanja, HPP, margin, uang belanja, saran harga.
 * Fungsi murni, aman dipanggil di useMemo setiap kali pemilik mengedit angka.
 */
export function calculateOrder(input: OrderInput): OrderCalculation {
  const { recipe, quantity } = input;
  const target = input.targetMarginPct ?? DEFAULT_TARGET_MARGIN_PCT;
  const confirmed = new Set(input.confirmedKeys ?? []);
  const inStock = new Set(input.inStockIds ?? []);
  const items: ShoppingLineItem[] = [];

  // 1. Bahan resep (kemasan ditukar sesuai tipe yang disepakati)
  const boxBiasaId = PACKAGING_OPTIONS.BIASA.ingredientId;
  for (const ing of recipe.ingredients) {
    const isPackaging = ing.ingredientId === boxBiasaId;
    const option = PACKAGING_OPTIONS[input.packagingType];
    const id = isPackaging ? option.ingredientId : ing.ingredientId;
    const name = isPackaging ? option.label : ing.name;

    // Bahan tetap per pesanan (contoh bumbu/gas) tidak ikut jumlah box
    const baseQty = ing.fixedPerOrder
      ? toBaseQty(ing.quantityPerBase, ing.unit)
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
      needsConfirmation: price.priceLayer === 'ESTIMASI' && !confirmed.has(`item:${id}`),
      alreadyInStock: inStock.has(id),
    });
  }

  // 2. Add-on (harga dari katalog kode, bukan dari AI)
  const usedKeys = new Set<string>();
  for (const addon of input.addons) {
    let key = addonKey(addon);
    for (let n = 2; usedKeys.has(key); n++) key = `${addonKey(addon)}-${n}`;
    usedKeys.add(key);

    const entry = findAddon(addon.name);
    const perBox = (entry?.costType ?? addon.costType) === 'PER_BOX';
    const baseQty = perBox ? quantity : 1;
    const baseUnit = perBox ? 'pcs' : 'paket';

    let unitCost: number;
    let layer: PriceLayer;
    let label: string;
    let stall: MarketStall;
    if (entry) {
      unitCost = entry.unitCost;
      layer = entry.priceLayer;
      label = entry.sourceLabel;
      stall = entry.stall;
    } else {
      const owner = input.ownerAddonCosts?.[key];
      stall = 'LAINNYA';
      if (owner !== undefined) {
        unitCost = owner;
        layer = 'NOTA_UMKM';
        label = 'Diisi pemilik';
      } else {
        unitCost = Math.max(0, Math.round(addon.estimatedUnitCost));
        layer = 'ESTIMASI';
        label = 'Estimasi AI, belum ada di katalog';
      }
    }

    items.push({
      ingredientId: key,
      name: entry ? entry.name : addon.name,
      stall,
      normalizedBaseQty: baseQty,
      baseUnit,
      displayQty: formatBaseQty(baseQty, baseUnit),
      unitPrice: unitCost,
      priceUnit: baseUnit,
      subtotal: baseQty * unitCost,
      priceLayer: layer,
      sourceLabel: label,
      needsConfirmation: layer === 'ESTIMASI' && !confirmed.has(`item:${key}`),
      alreadyInStock: inStock.has(key),
    });
  }

  // 3. Total dan margin (perbandingan margin memakai bilangan bulat, bukan persen float)
  const totalHppBahan = items.reduce((sum, it) => sum + it.subtotal, 0);
  const totalMarketCashNeeded = items.reduce((sum, it) => sum + (it.alreadyInStock ? 0 : it.subtotal), 0);
  const totalRevenue = input.sellPricePerBox * quantity;
  const grossProfit = totalRevenue - totalHppBahan;
  const netProfit = grossProfit - input.overheadOptional;
  const grossMarginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;
  const netMarginPct = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;
  const marginOk = totalRevenue > 0 && grossProfit * 100 >= target * totalRevenue;
  const hppPerBox = quantity > 0 ? totalHppBahan / quantity : 0;

  return {
    quantity,
    sellPricePerBox: input.sellPricePerBox,
    totalRevenue,
    totalHppBahan,
    hppPerBox,
    grossProfit,
    grossMarginPct,
    overheadOptional: input.overheadOptional,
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
  if (hppPerBox <= 0 || targetMarginPct >= 100) return 0;
  const raw = (hppPerBox * 100) / (100 - targetMarginPct);
  return Math.ceil(raw / PRICE_ROUNDING_STEP - 1e-9) * PRICE_ROUNDING_STEP;
}

export interface BeforeAfter {
  /** null bila ekstraksi tidak punya beforeRevisionBaseline. */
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
  if (!baseline) return { before: null, after, deltaHpp: 0, deltaGrossMarginPts: 0 };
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
    deltaGrossMarginPts: after.grossMarginPct - before.grossMarginPct,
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
 * Item nota yang boleh jadi Lapis 2: yang jelas (HIGH dan tidak buram) otomatis,
 * yang buram atau LOW hanya bila pemilik mencentang kuncinya ("ocr:<indeks>").
 * Nota buram tidak pernah mengunci HPP tanpa klik pemilik.
 */
export function selectUsableReceiptItems(
  items: OcrReceiptItem[],
  confirmedKeys: string[] = [],
): OcrReceiptItem[] {
  const confirmed = new Set(confirmedKeys);
  return items.filter((it, i) => (it.confidence === 'HIGH' && !it.isBlurry) || confirmed.has(`ocr:${i}`));
}

/** DP dari total tagihan. Default 50%. */
export function calculateDownPayment(totalRevenue: number, dpPct = DEFAULT_DP_PCT): { dp: number; remaining: number } {
  const dp = Math.round((totalRevenue * dpPct) / 100);
  return { dp, remaining: totalRevenue - dp };
}

// ---------------------------------------------------------------------------
// Gerbang manusia (Aturan #6)
// ---------------------------------------------------------------------------

const REVIEWABLE_FIELDS = [
  ['customerName', 'Nama pelanggan'],
  ['menuName', 'Menu'],
  ['quantity', 'Jumlah'],
  ['deliveryDate', 'Tanggal kirim'],
  ['deliveryTime', 'Jam kirim'],
  ['packagingType', 'Kemasan'],
  ['packagingNote', 'Catatan kemasan'],
  ['agreedUnitPrice', 'Harga per box'],
] as const;

/**
 * Semua hal yang harus dicek pemilik: field AI yang ragu, menu yang belum cocok resep,
 * nota buram, dan bahan estimasi (kuning). Item bahan yang sudah dicentang
 * (calculateOrder dengan confirmedKeys) tidak muncul lagi.
 */
export function collectReviewFlags(extraction: AIExtractionResult, calc: OrderCalculation): ReviewFlag[] {
  const flags: ReviewFlag[] = [];

  for (const [field, label] of REVIEWABLE_FIELDS) {
    const f = extraction[field];
    if (f.needsReview) {
      flags.push({ key: `field:${field}`, label, reason: f.reviewReason ?? 'AI ragu, mohon dicek.' });
    }
  }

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
    if (it.needsConfirmation) {
      flags.push({
        key: `item:${it.ingredientId}`,
        label: `Harga ${it.name}`,
        reason: `${it.sourceLabel}. Harga ini estimasi, konfirmasi dulu.`,
      });
    }
  }

  return flags;
}

/** Flag yang belum dicentang pemilik. Kunci "item:..." sudah ditangani calculateOrder, sisanya dicek di sini. */
export function unresolvedFlags(flags: ReviewFlag[], confirmedKeys: string[]): ReviewFlag[] {
  const confirmed = new Set(confirmedKeys);
  return flags.filter((f) => !confirmed.has(f.key));
}

/** Tombol "Terbitkan 3 Dokumen" aktif hanya jika tidak ada flag yang belum dicentang. */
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
