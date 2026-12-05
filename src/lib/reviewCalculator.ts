/**
 * Adapter tipis untuk UI frontend agar seluruh data acuan, perhitungan HPP,
 * format 3 dokumen, dan rekap belanja gabungan memakai SATU sumber kebenaran
 * dari `src/data/*` dan `src/lib/engine/*` (yang diuji penuh oleh suite Vitest).
 */

import { ADDON_CATALOG, PACKAGING_OPTIONS, findAddon } from '@/data/addonCatalog';
import { DEFAULT_RECIPES } from '@/data/defaultRecipes';
import { MARKET_PRICES_JOGJA, MARKET_PRICE_BY_ID } from '@/data/marketPricesJogja';
import {
  aggregateShopping as engineAggregateShopping,
  aggregatedToWhatsApp,
  canBatch as engineCanBatch,
  type AggregatedShopping,
  type AggregatedShoppingLine,
  type BatchCheck,
} from '@/lib/engine/batchAggregator';
import {
  BANK_ACCOUNT_FICTIVE,
  STALL_LABEL,
  STALL_ORDER,
  WA_LINK_MAX_TEXT_CHARS,
  buildFaktur as engineBuildFaktur,
  buildShoppingList,
  buildShoppingListForOrder as engineBuildShoppingListForOrder,
  buildSpk as engineBuildSpk,
  fakturToWhatsApp,
  formatDateId,
  isValidOrderId,
  isWaLinkSafe,
  shoppingToWhatsApp as engineShoppingToWhatsApp,
  spkToWhatsApp,
  waLink,
  type FakturDoc,
  type ShoppingGroup,
  type ShoppingListDoc,
  type ShoppingMeta,
  type SpkDoc,
} from '@/lib/engine/docFormatter';
import { formatDecimal, formatPercent, formatRupiah, formatThousands } from '@/lib/engine/format';
import { todayWibIso } from '@/lib/engine/validation';
import {
  DEFAULT_DP_PCT,
  DEFAULT_TARGET_MARGIN_PCT,
  addonKey,
  buildApprovedOrder as engineBuildApprovedOrder,
  calculateDownPayment,
  calculateOrder,
  canPublishDocuments as engineCanPublishDocuments,
  collectReviewFlags as engineCollectReviewFlags,
  compareBeforeAfter,
  recommendSellPrice,
  resolveSellPrice as engineResolveSellPrice,
  selectUsableReceiptItems,
  unresolvedFlags,
  type BeforeAfter,
  type OrderInput,
  type OwnerPrice,
} from '@/lib/engine/hppCalculator';
import {
  baseUnitOf,
  costForBaseQty,
  formatBaseQty,
  isSameFamily,
  scaleToOrder,
  toBaseQty,
  unitFactor,
} from '@/lib/engine/unitConverter';
import {
  normalizeSpecialNote,
  type StoredAIExtraction,
  type StoredApprovedOrder,
  type StoredRecipe,
} from '@/lib/storage';
import type {
  AddonCatalogEntry,
  AIExtractionResult,
  ApprovedOrder,
  OrderCalculation,
  PackagingOption,
  ReviewFlag,
} from '@/types/notarasa';

export {
  ADDON_CATALOG,
  BANK_ACCOUNT_FICTIVE,
  DEFAULT_DP_PCT,
  DEFAULT_RECIPES,
  DEFAULT_TARGET_MARGIN_PCT,
  MARKET_PRICES_JOGJA,
  MARKET_PRICE_BY_ID,
  PACKAGING_OPTIONS,
  STALL_LABEL,
  STALL_ORDER,
  WA_LINK_MAX_TEXT_CHARS,
  addonKey,
  aggregatedToWhatsApp,
  baseUnitOf,
  buildShoppingList,
  calculateDownPayment,
  calculateOrder,
  compareBeforeAfter,
  costForBaseQty,
  fakturToWhatsApp,
  findAddon,
  formatBaseQty,
  formatDateId,
  formatDecimal,
  formatPercent,
  formatRupiah,
  formatThousands,
  isSameFamily,
  isValidOrderId,
  isWaLinkSafe,
  recommendSellPrice,
  scaleToOrder,
  selectUsableReceiptItems,
  spkToWhatsApp,
  toBaseQty,
  todayWibIso,
  unitFactor,
  unresolvedFlags,
  waLink,
};

export type {
  AddonCatalogEntry,
  AggregatedShopping,
  AggregatedShoppingLine,
  BatchCheck,
  BeforeAfter,
  FakturDoc,
  OrderCalculation,
  OrderInput,
  OwnerPrice,
  PackagingOption,
  ReviewFlag,
  ShoppingGroup,
  ShoppingListDoc,
  SpkDoc,
};

/** Pastikan extraction dari localStorage lama (specialNotes string[]) kompatibel dengan engine. */
function toEngineExtraction(extraction: StoredAIExtraction): AIExtractionResult {
  return {
    ...extraction,
    specialNotes: extraction.specialNotes.map((note) => normalizeSpecialNote(note)),
  };
}

/** Pastikan order dari localStorage lama kompatibel dengan ApprovedOrder engine. */
function toEngineOrder(order: StoredApprovedOrder): ApprovedOrder {
  return {
    ...order,
    extraction: toEngineExtraction(order.extraction),
    quantity: order.quantity ?? order.extraction.quantity.value,
    packagingType: order.packagingType ?? order.extraction.packagingType.value,
  };
}

export function resolveSellPrice(extraction: StoredAIExtraction, recipe: StoredRecipe): number {
  return engineResolveSellPrice(toEngineExtraction(extraction), recipe);
}

export function collectReviewFlags(
  extraction: StoredAIExtraction,
  calc: OrderCalculation,
): ReviewFlag[] {
  return engineCollectReviewFlags(toEngineExtraction(extraction), calc);
}

export function canPublishDocuments(
  extraction: StoredAIExtraction,
  calc: OrderCalculation,
  confirmedKeys: string[],
): boolean {
  return engineCanPublishDocuments(toEngineExtraction(extraction), calc, confirmedKeys);
}

export function buildApprovedOrder(params: {
  orderId: string;
  createdAt: string;
  extraction: StoredAIExtraction;
  calc: OrderCalculation;
}): StoredApprovedOrder {
  return engineBuildApprovedOrder({
    ...params,
    extraction: toEngineExtraction(params.extraction),
  });
}

export function buildFaktur(
  order: StoredApprovedOrder,
  opts: { dpPct?: number; bankAccount?: string } = {},
): FakturDoc {
  return engineBuildFaktur(toEngineOrder(order), opts);
}

export function buildSpk(order: StoredApprovedOrder, recipe?: StoredRecipe): SpkDoc {
  return engineBuildSpk(toEngineOrder(order), recipe);
}

export function buildShoppingListForOrder(order: StoredApprovedOrder): ShoppingListDoc {
  return engineBuildShoppingListForOrder(toEngineOrder(order));
}

export function shoppingToWhatsApp(
  doc: ShoppingListDoc,
  title = 'DAFTAR BELANJA PASAR',
  meta?: ShoppingMeta,
): string {
  if (meta) {
    return engineShoppingToWhatsApp({ ...doc, meta }, title);
  }
  return engineShoppingToWhatsApp(doc, title);
}

export function canBatch(orders: readonly StoredApprovedOrder[]): BatchCheck {
  return engineCanBatch(orders.map((o) => toEngineOrder(o)));
}

export function aggregateShopping(orders: readonly StoredApprovedOrder[]): AggregatedShopping {
  return engineAggregateShopping(orders.map((o) => toEngineOrder(o)));
}
