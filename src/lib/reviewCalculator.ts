/**
 * Mesin hitung Modal Bahan (HPP), konversi satuan, data acuan Jogja 2 Des 2026,
 * dan gerbang konfirmasi manusia untuk StepReviewMargin.tsx (SCRUM-24).
 *
 * 100% deterministik (0 ms, 0 panggilan AI). Kontrak tipe & angka emas dibuat
 * identik 1:1 dengan modul engine Dev 1 agar siap disambungkan di SCRUM-30.
 */

import {
  normalizeSpecialNote,
  type Addon,
  type BaseUnit,
  type BeforeRevisionBaseline,
  type MarketStall,
  type OcrReceiptItem,
  type PackagingType,
  type PriceLayer,
  type StoredAIExtraction,
  type StoredApprovedOrder,
  type StoredMarketPrice,
  type StoredRecipe,
  type StoredShoppingLineItem,
  type UnitType,
} from '@/lib/storage';

export const DEFAULT_TARGET_MARGIN_PCT = 50;
export const DEFAULT_DP_PCT = 50;
const PRICE_ROUNDING_STEP = 500;

// ---------------------------------------------------------------------------
// Format angka Indonesia (deterministik, tanpa Intl)
// ---------------------------------------------------------------------------

export function formatThousands(n: number): string {
  const r = Math.round(Math.abs(n));
  return String(r).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** 485050 menjadi "Rp485.050". Negatif menjadi "-Rp1.000". */
export function formatRupiah(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? '-' : ''}Rp${formatThousands(r)}`;
}

/** 0.5 menjadi "0,5". Maksimal maxDigits desimal, nol di belakang dibuang. */
export function formatDecimal(n: number, maxDigits = 2): string {
  const f = 10 ** maxDigits;
  const r = Math.round(n * f) / f;
  return String(r).replace('.', ',');
}

/** 46.11 menjadi "46,1%". */
export function formatPercent(n: number, digits = 1): string {
  return `${n.toFixed(digits).replace('.', ',')}%`;
}

// ---------------------------------------------------------------------------
// Konversi satuan dasar (gram, ml, pcs, paket)
// ---------------------------------------------------------------------------

export function unitFactor(unit: UnitType): number {
  if (unit === 'kg' || unit === 'liter') return 1000;
  if (unit === 'ons') return 100;
  return 1;
}

export function baseUnitOf(unit: UnitType): BaseUnit {
  switch (unit) {
    case 'kg':
    case 'ons':
    case 'gram':
      return 'gram';
    case 'liter':
    case 'ml':
      return 'ml';
    case 'pcs':
      return 'pcs';
    case 'paket':
      return 'paket';
  }
}

export function isSameFamily(a: UnitType, b: UnitType): boolean {
  return baseUnitOf(a) === baseUnitOf(b);
}

export function toBaseQty(qty: number, unit: UnitType): number {
  const factor = unitFactor(unit);
  const v = qty * factor;
  return factor === 1 ? v : Math.round(v);
}

export function scaleToOrder(
  quantityPerBase: number,
  unit: UnitType,
  basePortions: number,
  orderQty: number,
): number {
  if (basePortions <= 0) return 0;
  const raw = (toBaseQty(quantityPerBase, unit) * orderQty) / basePortions;
  return baseUnitOf(unit) === 'paket' ? Math.round(raw * 100) / 100 : Math.round(raw);
}

export function costForBaseQty(
  baseQty: number,
  pricePerUnit: number,
  priceUnit: UnitType,
): number {
  return Math.round((baseQty * pricePerUnit) / unitFactor(priceUnit));
}

export function formatBaseQty(baseQty: number, baseUnit: BaseUnit): string {
  switch (baseUnit) {
    case 'gram':
      return baseQty >= 1000
        ? `${formatDecimal(baseQty / 1000)} kg`
        : `${formatDecimal(baseQty)} g`;
    case 'ml':
      return baseQty >= 1000
        ? `${formatDecimal(baseQty / 1000)} liter`
        : `${formatDecimal(baseQty)} ml`;
    case 'pcs':
      return `${formatDecimal(baseQty)} pcs`;
    case 'paket':
      return `${formatDecimal(baseQty)} paket`;
  }
}

// ---------------------------------------------------------------------------
// Snapshot harga pasar Jogja (2 Des 2026), katalog add-on, & 4 resep master
// ---------------------------------------------------------------------------

interface PriceSource {
  source: string;
  market: string;
  sourceDate: string;
  priceLayer: PriceLayer;
  sourceLabel: string;
}

const PORTAL = 'hargapangan.jogjakota.go.id';
const SNAPSHOT_DATE = '2026-12-02';

const BERINGHARJO: PriceSource = {
  source: PORTAL,
  market: 'Pasar Beringharjo',
  sourceDate: SNAPSHOT_DATE,
  priceLayer: 'PORTAL_RESMI',
  sourceLabel: 'Beringharjo (2 Des 2026)',
};
const PRAWIROTAMAN: PriceSource = {
  source: PORTAL,
  market: 'Pasar Prawirotaman',
  sourceDate: SNAPSHOT_DATE,
  priceLayer: 'PORTAL_RESMI',
  sourceLabel: 'Prawirotaman (2 Des 2026)',
};
const PIHPS_DIY: PriceSource = {
  source: 'PIHPS BI (bi.go.id/hargapangan)',
  market: 'Rata-rata DIY',
  sourceDate: SNAPSHOT_DATE,
  priceLayer: 'PORTAL_RESMI',
  sourceLabel: 'PIHPS BI rata-rata DIY (2 Des 2026)',
};
const ESTIMASI_TIM: PriceSource = {
  source: 'Estimasi tim',
  market: 'Estimasi tim',
  sourceDate: SNAPSHOT_DATE,
  priceLayer: 'ESTIMASI',
  sourceLabel: 'Estimasi tim (2 Des 2026)',
};

function priceRow(
  ingredientId: string,
  name: string,
  unit: UnitType,
  pricePerUnit: number,
  src: PriceSource,
): StoredMarketPrice {
  return { ingredientId, name, unit, pricePerUnit, ...src };
}

export const MARKET_PRICES_JOGJA: readonly StoredMarketPrice[] = [
  priceRow('ayam-karkas', 'Daging ayam ras karkas', 'kg', 34000, BERINGHARJO),
  priceRow('beras', 'Beras Cap C4 (medium)', 'kg', 14000, PRAWIROTAMAN),
  priceRow('cabai-merah-besar', 'Cabai merah besar', 'kg', 50000, PIHPS_DIY),
  priceRow('cabai-rawit-merah', 'Cabai rawit merah', 'kg', 65000, BERINGHARJO),
  priceRow('bawang-putih', 'Bawang putih kating', 'kg', 36000, BERINGHARJO),
  priceRow('bawang-merah', 'Bawang merah', 'kg', 30000, PRAWIROTAMAN),
  priceRow('minyak-goreng-premium', 'Minyak goreng kemasan premium', 'liter', 20000, BERINGHARJO),
  priceRow('minyak-goreng', 'Minyakita', 'liter', 15700, BERINGHARJO),
  priceRow('telur-ayam', 'Telur ayam ras', 'kg', 26000, BERINGHARJO),
  priceRow('gula-pasir', 'Gula pasir', 'kg', 17500, BERINGHARJO),
  priceRow('tepung-terigu', 'Tepung terigu', 'kg', 12000, BERINGHARJO),
  priceRow('box-biasa', 'Box mika biasa', 'pcs', 500, ESTIMASI_TIM),
  priceRow('box-premium', 'Box kraft premium', 'pcs', 1500, ESTIMASI_TIM),
  priceRow('paket-bumbu-gas', 'Paket bumbu dan gas', 'paket', 20000, ESTIMASI_TIM),
  priceRow('santan', 'Santan kelapa', 'liter', 18000, ESTIMASI_TIM),
  priceRow('kunyit', 'Kunyit', 'kg', 20000, ESTIMASI_TIM),
  priceRow('paket-bumbu-nasi-kuning', 'Paket bumbu nasi kuning', 'paket', 25000, ESTIMASI_TIM),
  priceRow('kue-tradisional', 'Kue tradisional (lemper, risoles, dll)', 'pcs', 2500, ESTIMASI_TIM),
  priceRow('air-mineral-gelas', 'Air mineral gelas', 'pcs', 700, ESTIMASI_TIM),
  priceRow('margarin', 'Margarin', 'kg', 40000, ESTIMASI_TIM),
  priceRow('coklat-batang', 'Coklat batang masak', 'kg', 70000, ESTIMASI_TIM),
  priceRow('keju-cheddar', 'Keju cheddar', 'kg', 120000, ESTIMASI_TIM),
  priceRow('box-hampers', 'Box hampers + pita', 'pcs', 12000, ESTIMASI_TIM),
];

export const MARKET_PRICE_BY_ID: ReadonlyMap<string, StoredMarketPrice> = new Map(
  MARKET_PRICES_JOGJA.map((p) => [p.ingredientId, p]),
);

export interface AddonCatalogEntry {
  id: string;
  name: string;
  stall: MarketStall;
  keywords: string[];
  costType: 'PER_BOX' | 'PER_ORDER';
  unitCost: number;
  priceLayer: PriceLayer;
  sourceLabel: string;
}

export const ADDON_CATALOG: readonly AddonCatalogEntry[] = [
  {
    id: 'lalapan',
    name: 'Lalapan',
    stall: 'SAYUR_CABAI',
    keywords: ['lalap'],
    costType: 'PER_ORDER',
    unitCost: 25000,
    priceLayer: 'ESTIMASI',
    sourceLabel: 'Estimasi tim (2 Des 2026)',
  },
];

export interface PackagingOption {
  type: PackagingType;
  ingredientId: string;
  label: string;
}

export const PACKAGING_OPTIONS: Readonly<Record<PackagingType, PackagingOption>> = {
  BIASA: { type: 'BIASA', ingredientId: 'box-biasa', label: 'Box mika biasa' },
  PREMIUM: { type: 'PREMIUM', ingredientId: 'box-premium', label: 'Box kraft premium' },
};

export function findAddon(name: string): AddonCatalogEntry | undefined {
  const lower = name.toLowerCase();
  return ADDON_CATALOG.find((a) => a.keywords.some((k) => lower.includes(k)));
}

export const DEFAULT_RECIPES: readonly StoredRecipe[] = [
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

// ---------------------------------------------------------------------------
// Mesin hitung pesanan & perbandingan Before vs After
// ---------------------------------------------------------------------------

export interface OwnerPrice {
  pricePerUnit: number;
  unit: UnitType;
}

export type MarginStatus = 'AMAN' | 'PERINGATAN';

export interface OrderInput {
  recipe: StoredRecipe;
  quantity: number;
  packagingType: PackagingType;
  addons: Addon[];
  sellPricePerBox: number;
  overheadOptional: number;
  targetMarginPct?: number;
  confirmedReceiptItems?: OcrReceiptItem[];
  ownerPrices?: Record<string, OwnerPrice>;
  ownerAddonCosts?: Record<string, number>;
  confirmedKeys?: string[];
  inStockIds?: string[];
  prices?: ReadonlyMap<string, StoredMarketPrice>;
  priceMultipliers?: Record<string, number>;
}

export interface OrderCalculation {
  quantity: number;
  sellPricePerBox: number;
  totalRevenue: number;
  totalHppBahan: number;
  hppPerBox: number;
  grossProfit: number;
  grossMarginPct: number;
  overheadOptional: number;
  netProfit: number;
  netMarginPct: number;
  targetMarginPct: number;
  marginStatus: MarginStatus;
  recommendedSellPricePerBox: number;
  totalMarketCashNeeded: number;
  shoppingItems: StoredShoppingLineItem[];
  unconfirmedItemIds: string[];
}

export interface ReviewFlag {
  key: string;
  label: string;
  reason: string;
}

export interface BeforeAfter {
  before: OrderCalculation | null;
  after: OrderCalculation;
  deltaHpp: number;
  deltaGrossMarginPts: number;
}

interface ResolvedPrice {
  pricePerUnit: number;
  priceUnit: UnitType;
  priceLayer: PriceLayer;
  sourceLabel: string;
}

function isValidPositivePrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function resolvePrice(id: string, recipeUnit: UnitType, input: OrderInput): ResolvedPrice {
  const owner = input.ownerPrices?.[id];
  if (owner && isSameFamily(owner.unit, recipeUnit) && isValidPositivePrice(owner.pricePerUnit)) {
    return {
      pricePerUnit: owner.pricePerUnit,
      priceUnit: owner.unit,
      priceLayer: 'NOTA_UMKM',
      sourceLabel: 'Diisi pemilik (5 Des 2026)',
    };
  }

  const receipt = input.confirmedReceiptItems?.find(
    (r) =>
      r.matchedIngredientId === id &&
      isSameFamily(r.unit, recipeUnit) &&
      isValidPositivePrice(r.unitPrice),
  );
  if (receipt) {
    return {
      pricePerUnit: receipt.unitPrice,
      priceUnit: receipt.unit,
      priceLayer: 'NOTA_UMKM',
      sourceLabel: 'Nota belanja (dikonfirmasi pemilik, 5 Des 2026)',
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
    sourceLabel: market
      ? 'Satuan harga tidak cocok (2 Des 2026, isi manual)'
      : 'Belum ada harga (5 Des 2026, isi manual)',
  };
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function addonKey(addon: Addon): string {
  const entry = findAddon(addon.name);
  return `addon-${entry ? entry.id : slug(addon.name)}`;
}

export function recommendSellPrice(hppPerBox: number, targetMarginPct: number): number {
  if (hppPerBox <= 0 || targetMarginPct >= 100) return 0;
  const raw = (hppPerBox * 100) / (100 - targetMarginPct);
  return Math.ceil(raw / PRICE_ROUNDING_STEP - 1e-9) * PRICE_ROUNDING_STEP;
}

export function calculateOrder(input: OrderInput): OrderCalculation {
  const { recipe, quantity } = input;
  const target = input.targetMarginPct ?? DEFAULT_TARGET_MARGIN_PCT;
  const confirmed = new Set(input.confirmedKeys ?? []);
  const inStock = new Set(input.inStockIds ?? []);
  const items: StoredShoppingLineItem[] = [];

  const boxBiasaId = PACKAGING_OPTIONS.BIASA.ingredientId;
  for (const ing of recipe.ingredients) {
    const isPackaging = ing.ingredientId === boxBiasaId;
    const option = PACKAGING_OPTIONS[input.packagingType];
    const id = isPackaging ? option.ingredientId : ing.ingredientId;
    const name = isPackaging ? option.label : ing.name;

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

  const usedKeys = new Set<string>();
  for (const addon of input.addons) {
    let key = addonKey(addon);
    for (let n = 2; usedKeys.has(key); n++) key = `${addonKey(addon)}-${n}`;
    usedKeys.add(key);

    const entry = findAddon(addon.name);
    const perBox = (entry?.costType ?? addon.costType) === 'PER_BOX';
    const baseQty = perBox ? quantity : 1;
    const baseUnit: BaseUnit = perBox ? 'pcs' : 'paket';

    let unitCost: number;
    let layer: PriceLayer;
    let label: string;
    let stall: MarketStall;

    const owner = input.ownerAddonCosts?.[key];
    if (isValidPositivePrice(owner)) {
      unitCost = owner;
      layer = 'NOTA_UMKM';
      label = 'Diisi pemilik (5 Des 2026)';
      stall = entry?.stall ?? 'LAINNYA';
    } else if (entry) {
      unitCost = entry.unitCost;
      layer = entry.priceLayer;
      label = entry.sourceLabel;
      stall = entry.stall;
    } else {
      stall = 'LAINNYA';
      unitCost = Math.max(0, Math.round(addon.estimatedUnitCost));
      layer = 'ESTIMASI';
      label = 'Estimasi AI (5 Des 2026, belum di katalog)';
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

  const totalHppBahan = items.reduce((sum, it) => sum + it.subtotal, 0);
  const totalMarketCashNeeded = items.reduce(
    (sum, it) => sum + (it.alreadyInStock ? 0 : it.subtotal),
    0,
  );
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

export function resolveSellPrice(extraction: StoredAIExtraction, recipe: StoredRecipe): number {
  return extraction.agreedUnitPrice.value ?? recipe.defaultSellPrice;
}

export function selectUsableReceiptItems(
  items: OcrReceiptItem[],
  confirmedKeys: string[] = [],
): OcrReceiptItem[] {
  const confirmed = new Set(confirmedKeys);
  return items.filter(
    (it, i) => (it.confidence === 'HIGH' && !it.isBlurry) || confirmed.has(`ocr:${i}`),
  );
}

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

export function collectReviewFlags(
  extraction: StoredAIExtraction,
  calc: OrderCalculation,
): ReviewFlag[] {
  const flags: ReviewFlag[] = [];

  for (const [field, label] of REVIEWABLE_FIELDS) {
    const f = extraction[field];
    if (f.needsReview) {
      flags.push({
        key: `field:${field}`,
        label,
        reason: f.reviewReason ?? 'Pembaca ragu, mohon dicek.',
      });
    }
  }

  if (extraction.matchedRecipeId === null) {
    flags.push({
      key: 'recipe',
      label: 'Menu',
      reason: 'Menu belum cocok dengan resep mana pun. Pilih resep.',
    });
  }

  extraction.specialNotes.forEach((rawNote, i) => {
    const note = normalizeSpecialNote(rawNote);
    if (note.needsReview) {
      flags.push({
        key: `note:${i}`,
        label: `Catatan: ${note.text || 'Catatan khusus'}`,
        reason: note.reviewReason ?? 'Catatan dapur ambigu, pastikan maksud pelanggan.',
      });
    }
  });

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

export function unresolvedFlags(flags: ReviewFlag[], confirmedKeys: string[]): ReviewFlag[] {
  const confirmed = new Set(confirmedKeys);
  return flags.filter((f) => !confirmed.has(f.key));
}

export function canPublishDocuments(
  extraction: StoredAIExtraction,
  calc: OrderCalculation,
  confirmedKeys: string[],
): boolean {
  return unresolvedFlags(collectReviewFlags(extraction, calc), confirmedKeys).length === 0;
}

export function calculateDownPayment(
  totalRevenue: number,
  dpPct = DEFAULT_DP_PCT,
): { dp: number; remaining: number } {
  const dp = Math.round((totalRevenue * dpPct) / 100);
  return { dp, remaining: totalRevenue - dp };
}

export function buildApprovedOrder(params: {
  orderId: string;
  createdAt: string;
  extraction: StoredAIExtraction;
  calc: OrderCalculation;
}): StoredApprovedOrder {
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

// ---------------------------------------------------------------------------
// Pembuat 3 Dokumen Sinkron dari SATU ApprovedOrder (SCRUM-25)
// ---------------------------------------------------------------------------

export const BANK_ACCOUNT_FICTIVE =
  'BCA 1234 5678 90 a.n. Dapur Contoh (rekening fiktif untuk demo)';

export const STALL_ORDER: readonly MarketStall[] = [
  'AYAM_DAGING',
  'SAYUR_CABAI',
  'SEMBAKO',
  'KEMASAN',
  'LAINNYA',
];

export const STALL_LABEL: Readonly<Record<MarketStall, string>> = {
  AYAM_DAGING: 'Ayam & Daging',
  SAYUR_CABAI: 'Sayur & Cabai',
  SEMBAKO: 'Sembako',
  KEMASAN: 'Kemasan',
  LAINNYA: 'Lainnya',
};

const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** "2026-12-12" menjadi "Sabtu, 12 Des 2026". Input tidak valid dikembalikan apa adanya. */
export function formatDateId(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  const [, y, mo, d] = m;
  const dt = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  return `${HARI_ID[dt.getUTCDay()]}, ${Number(d)} ${BULAN_ID[Number(mo) - 1]} ${y}`;
}

export function waLink(text: string, phone?: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

const MONEY_IN_TEXT =
  /\brp\s*\.?\s*\d|\d+\s*(?:rb|ribu|k)\b|\d{1,3}(?:\.\d{3})+\b(?!\s*(?:box|dus|pcs|porsi|bungkus|gram|kg|ml|liter)\b)|\b(?:juta|rupiah|dp|harga|bayar|transfer|hpp|margin|laba|profit|modal)\b/i;

const MONEY_FIELD = /harga|\bdp\b|bayar|biaya|total|ongkir|diskon|tarif|uang/i;

const KITCHEN_MONEY_PLACEHOLDER = '(menyebut biaya, lihat chat asli)';

function kitchenSafe(text: string): string {
  return MONEY_IN_TEXT.test(text) ? KITCHEN_MONEY_PLACEHOLDER : text;
}

function orderDetails(
  order: StoredApprovedOrder,
  clean: (s: string) => string = (s) => s,
): {
  packaging: string;
  addons: string[];
  notes: string[];
} {
  const ex = order.extraction;
  const option = PACKAGING_OPTIONS[ex.packagingType.value];
  const note = clean(ex.packagingNote.value.trim());
  return {
    packaging: note ? `${option.label} (${note})` : option.label,
    addons: ex.addons.map((a) => clean(a.name)),
    notes: ex.specialNotes
      .map((n) => normalizeSpecialNote(n).text.trim())
      .filter((t) => t.length > 0)
      .map((t) => clean(t)),
  };
}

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

export function buildFaktur(
  order: StoredApprovedOrder,
  opts: { dpPct?: number; bankAccount?: string } = {},
): FakturDoc {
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
    quantity: ex.quantity.value,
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
    `Kepada: ${f.customerName || 'Pelanggan'}`,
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

export function buildSpk(order: StoredApprovedOrder, recipe?: StoredRecipe): SpkDoc {
  const ex = order.extraction;
  const d = orderDetails(order, kitchenSafe);
  const menuName = kitchenSafe(ex.menuName.value.trim() || 'Pesanan katering');

  const highlights: string[] = [
    `JAM ANTAR: ${ex.deliveryTime.value || 'Belum diisi'}, ${formatDateId(ex.deliveryDate.value) || 'Belum diisi'}`,
    `JUMLAH FINAL: ${ex.quantity.value} box`,
    `KEMASAN: ${d.packaging}`,
  ];
  if (d.addons.length > 0) highlights.push(`TAMBAHAN: ${d.addons.join(', ')}`);
  for (const n of d.notes) highlights.push(`CATATAN: ${n}`);
  for (const r of ex.cancelledRevisions) {
    if (MONEY_FIELD.test(r.field) || MONEY_IN_TEXT.test(r.oldValue) || MONEY_IN_TEXT.test(r.newValue)) {
      continue;
    }
    highlights.push(
      `REVISI ${r.field.toUpperCase()}: ${r.oldValue} sudah BATAL, jadi ${r.newValue}`,
    );
  }

  const checklist = [
    'Cek semua bahan sudah lengkap',
    recipe
      ? `Masak ${recipe.name} untuk ${ex.quantity.value} porsi`
      : `Masak ${menuName} untuk ${ex.quantity.value} porsi`,
    `Siapkan kemasan: ${d.packaging}`,
    ...(d.addons.length > 0 ? [`Siapkan tambahan: ${d.addons.join(', ')}`] : []),
    ...d.notes.map((n) => `Perhatikan: ${n}`),
    `Hitung ulang isi box: harus ${ex.quantity.value}`,
    `Siap diantar ${ex.deliveryTime.value || 'sesuai jadwal'}`,
  ];

  return {
    orderId: order.orderId,
    menuName,
    quantity: ex.quantity.value,
    deliveryDate: ex.deliveryDate.value,
    deliveryTime: ex.deliveryTime.value,
    highlights,
    ingredients: order.shoppingItems.map((it) => ({
      name: it.name,
      displayQty: it.displayQty,
    })),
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

export interface ShoppingGroup {
  stall: MarketStall;
  label: string;
  items: StoredShoppingLineItem[];
  subtotal: number;
  cashSubtotal: number;
}

export interface ShoppingListDoc {
  groups: ShoppingGroup[];
  totalHppBahan: number;
  totalMarketCashNeeded: number;
}

export function buildShoppingList(items: readonly StoredShoppingLineItem[]): ShoppingListDoc {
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

export interface ShoppingWhatsAppMeta {
  orderId: string;
  menuName: string;
  quantity: number;
  deliveryDate: string;
  deliveryTime: string;
}

export function shoppingToWhatsApp(
  doc: ShoppingListDoc,
  title = 'DAFTAR BELANJA PASAR',
  meta?: ShoppingWhatsAppMeta,
): string {
  const lines: string[] = meta
    ? [
        `*DAFTAR BELANJA ${meta.orderId}*`,
        `${meta.menuName || 'Pesanan katering'}: ${meta.quantity} box`,
        `Kirim: ${meta.deliveryDate.trim() ? formatDateId(meta.deliveryDate) : '(tanggal belum diisi)'}, ${meta.deliveryTime.trim() || '(jam belum diisi)'}`,
      ]
    : [`*${title}*`];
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

// ---------------------------------------------------------------------------
// Rekap Belanja Gabungan Lintas Pesanan (SCRUM-29 /belanja)
// ---------------------------------------------------------------------------

export interface AggregatedShoppingLine extends StoredShoppingLineItem {
  cashSubtotal: number;
  orderIds: string[];
}

export interface AggregatedShopping {
  deliveryDate: string;
  orderIds: string[];
  lines: AggregatedShoppingLine[];
  groups: ShoppingGroup[];
  totalHppBahan: number;
  totalMarketCashNeeded: number;
}

export type BatchCheck =
  | { ok: true; deliveryDate: string }
  | { ok: false; reason: string };

/** Bisa digabung bila ada 2+ pesanan dan semuanya bertanggal kirim sama. */
export function canBatch(orders: readonly StoredApprovedOrder[]): BatchCheck {
  if (orders.length < 2) {
    return { ok: false, reason: 'Pilih minimal 2 pesanan untuk digabung.' };
  }
  const dates = new Set(orders.map((o) => o.extraction.deliveryDate.value.trim()));
  if (dates.size > 1) {
    return {
      ok: false,
      reason: 'Tanggal kirim pesanan harus sama agar bisa digabung ke satu daftar belanja.',
    };
  }
  const onlyDate = [...dates][0] ?? '';
  if (!onlyDate) {
    return {
      ok: false,
      reason: 'Tanggal kirim pada pesanan terpilih belum diisi.',
    };
  }
  return { ok: true, deliveryDate: onlyDate };
}

const LAYER_RANK: Readonly<Record<PriceLayer, number>> = {
  PORTAL_RESMI: 0,
  NOTA_UMKM: 1,
  ESTIMASI: 2,
};

/**
 * Gabungkan bahan dari 2+ pesanan pada tanggal kirim sama setelah normalisasi satuan dasar
 * (mis. 500 g + 0,5 kg menjadi satu baris "1 kg", atau 5 kg + 4 kg menjadi "9 kg").
 */
export function aggregateShopping(
  orders: readonly StoredApprovedOrder[],
): AggregatedShopping {
  const check = canBatch(orders);
  if (!check.ok) {
    throw new Error(check.reason);
  }

  const byKey = new Map<string, AggregatedShoppingLine>();
  const stockAll = new Map<string, boolean>();
  const labels = new Map<string, Set<string>>();
  const priceUnits = new Map<string, UnitType>();

  for (const order of orders) {
    for (const it of order.shoppingItems) {
      const key = `${it.ingredientId}|${it.baseUnit}`;
      const cash = it.alreadyInStock ? 0 : it.subtotal;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, { ...it, cashSubtotal: cash, orderIds: [order.orderId] });
        stockAll.set(key, it.alreadyInStock);
        labels.set(key, new Set([it.sourceLabel]));
        priceUnits.set(key, it.priceUnit);
        continue;
      }
      existing.normalizedBaseQty += it.normalizedBaseQty;
      existing.subtotal += it.subtotal;
      existing.cashSubtotal += cash;
      if (!existing.orderIds.includes(order.orderId)) {
        existing.orderIds.push(order.orderId);
      }
      existing.needsConfirmation = existing.needsConfirmation || it.needsConfirmation;
      if (LAYER_RANK[it.priceLayer] > LAYER_RANK[existing.priceLayer]) {
        existing.priceLayer = it.priceLayer;
      }
      stockAll.set(key, (stockAll.get(key) ?? false) && it.alreadyInStock);
      labels.get(key)?.add(it.sourceLabel);
    }
  }

  const lines: AggregatedShoppingLine[] = [...byKey.entries()].map(([key, line]) => {
    const priceUnit = priceUnits.get(key) ?? line.priceUnit;
    const baseUnit: BaseUnit = line.baseUnit;
    return {
      ...line,
      baseUnit,
      priceUnit,
      displayQty: formatBaseQty(line.normalizedBaseQty, baseUnit),
      unitPrice:
        line.normalizedBaseQty > 0
          ? Math.round((line.subtotal * unitFactor(priceUnit)) / line.normalizedBaseQty)
          : line.unitPrice,
      sourceLabel: [...(labels.get(key) ?? [])].join(' + '),
      alreadyInStock: stockAll.get(key) ?? false,
    };
  });

  const doc = buildShoppingList(lines);

  return {
    deliveryDate: check.deliveryDate,
    orderIds: orders.map((o) => o.orderId),
    lines,
    groups: doc.groups.map((g) => ({
      ...g,
      cashSubtotal: g.items.reduce(
        (sum, it) => sum + ((it as AggregatedShoppingLine).cashSubtotal ?? 0),
        0,
      ),
    })),
    totalHppBahan: lines.reduce((sum, l) => sum + l.subtotal, 0),
    totalMarketCashNeeded: lines.reduce((sum, l) => sum + l.cashSubtotal, 0),
  };
}
