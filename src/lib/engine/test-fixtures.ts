import { DEFAULT_RECIPE_BY_ID } from '../../data/defaultRecipes';
import { DEMO_PRESETS } from '../../data/demoPresets';
import type { AIExtractionResult, ApprovedOrder, Recipe } from '../../types/notarasa';
import { buildApprovedOrder, calculateOrder, inputFromExtraction, type OrderInput } from './hppCalculator';

/** Helper khusus test. Tidak dipakai kode aplikasi. */

export function mustRecipe(id: string): Recipe {
  const r = DEFAULT_RECIPE_BY_ID.get(id);
  if (!r) throw new Error(`Resep tidak ditemukan: ${id}`);
  return r;
}

export const AYAM = mustRecipe('nasi-ayam-bakar-sambal-bawang');
export const NASI_KUNING = mustRecipe('nasi-kuning-tumpeng-mini');
export const SNACK = mustRecipe('paket-snack-box-tradisional');

export const EX_AYAM: AIExtractionResult = DEMO_PRESETS[0].extraction;
export const EX_SNACK: AIExtractionResult = DEMO_PRESETS[1].extraction;

export function makeApproved(
  extraction: AIExtractionResult = EX_AYAM,
  recipe: Recipe = AYAM,
  overrides: Partial<OrderInput> = {},
  orderId = 'NR-261205-01',
): ApprovedOrder {
  const calc = calculateOrder(inputFromExtraction(extraction, recipe, overrides));
  return buildApprovedOrder({ orderId, createdAt: '2026-12-05T03:00:00.000Z', extraction, calc });
}
