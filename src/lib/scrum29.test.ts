import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPES } from '../data/defaultRecipes';
import { MARKET_PRICES_JOGJA } from '../data/marketPricesJogja';
import { DEMO_PRESETS } from '../data/demoPresets';
import { aggregatedToWhatsApp, aggregateShopping, canBatch } from './engine/batchAggregator';
import { buildApprovedOrder, calculateOrder } from './engine/hppCalculator';
import {
  deleteRecipe,
  getServerStorageSnapshot,
  getStorageSnapshot,
  hasCustomMarketPrices,
  hasCustomRecipes,
  loadMarketPrices,
  loadRecipes,
  resetMarketPrices,
  resetRecipes,
  subscribeStorage,
  updateMarketPrice,
  upsertRecipe,
  type StorageLike,
  type StoredMarketPrice,
  type StoredRecipe,
} from './storage';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    get length(): number {
      return map.size;
    },
    key(index: number): string | null {
      return Array.from(map.keys())[index] ?? null;
    },
  };
}

describe('SCRUM-29: /resep CRUD 4 resep & tidak hardcoded ke Ayam Bakar', () => {
  it('memuat 4 resep default, bisa tambah/edit/hapus/pulihkan termasuk satuan ons', () => {
    const store = makeMemoryStorage();
    expect(hasCustomRecipes(store)).toBe(false);
    const initial = loadRecipes(DEFAULT_RECIPES, store);
    expect(initial).toHaveLength(4);

    // Tambah resep ke-5 dengan satuan ons & bahan kustom
    const customRecipe: StoredRecipe = {
      id: 'nasi-liwet-solo',
      name: 'Nasi Liwet Solo Ayam Suwir',
      basePortions: 40,
      defaultSellPrice: 22000,
      ingredients: [
        { ingredientId: 'beras', name: 'Beras', quantityPerBase: 4, unit: 'kg', stall: 'SEMBAKO' },
        { ingredientId: 'ayam-karkas', name: 'Ayam karkas', quantityPerBase: 35, unit: 'ons', stall: 'AYAM_DAGING' },
        { ingredientId: 'daun-salam-kustom', name: 'Daun salam', quantityPerBase: 1, unit: 'paket', stall: 'SAYUR_CABAI', fixedPerOrder: true },
        { ingredientId: 'box-biasa', name: 'Box mika biasa', quantityPerBase: 40, unit: 'pcs', stall: 'KEMASAN' },
      ],
    };

    const added = upsertRecipe(customRecipe, DEFAULT_RECIPES, store);
    expect(added.result.ok).toBe(true);
    expect(hasCustomRecipes(store)).toBe(true);
    expect(added.recipes).toHaveLength(5);

    // Edit resep non-Ayam-Bakar (Nasi Kuning) langsung
    const editedNasiKuning: StoredRecipe = {
      ...DEFAULT_RECIPES[1],
      defaultSellPrice: 23000,
    };
    const updated = upsertRecipe(editedNasiKuning, DEFAULT_RECIPES, store);
    expect(updated.recipes.find((r) => r.id === 'nasi-kuning-tumpeng-mini')?.defaultSellPrice).toBe(23000);

    // Hapus resep kustom
    const afterDelete = deleteRecipe('nasi-liwet-solo', DEFAULT_RECIPES, store);
    expect(afterDelete.recipes).toHaveLength(4);
    expect(afterDelete.recipes.some((r) => r.id === 'nasi-liwet-solo')).toBe(false);

    // Pulihkan 4 resep awal
    resetRecipes(store);
    expect(hasCustomRecipes(store)).toBe(false);
    expect(loadRecipes(DEFAULT_RECIPES, store)).toEqual([...DEFAULT_RECIPES]);
  });

  it('mengubah resep menghitung HPP & bahan dari resep terpilih, bukan Ayam Bakar', () => {
    const priceMap = new Map<string, StoredMarketPrice>(
      MARKET_PRICES_JOGJA.map((p) => [p.ingredientId, p]),
    );
    const ayamCalc = calculateOrder({
      recipe: DEFAULT_RECIPES[0],
      quantity: 50,
      packagingType: 'BIASA',
      addons: [],
      sellPricePerBox: 18000,
      overheadOptional: 0,
      prices: priceMap,
    });
    const nasiKuningCalc = calculateOrder({
      recipe: DEFAULT_RECIPES[1],
      quantity: 50,
      packagingType: 'BIASA',
      addons: [],
      sellPricePerBox: 20000,
      overheadOptional: 0,
      prices: priceMap,
    });
    expect(nasiKuningCalc.totalHppBahan).not.toBe(ayamCalc.totalHppBahan);
    expect(nasiKuningCalc.shoppingItems.some((it) => it.ingredientId === 'santan')).toBe(true);
    expect(nasiKuningCalc.shoppingItems.some((it) => it.ingredientId === 'cabai-rawit-merah')).toBe(false);
  });
});

describe('SCRUM-29: /belanja gabung 2+ pesanan tanggal sama jadi 1 daftar per lapak', () => {
  it('menggabungkan 2 pesanan beda satuan (500 g + 0,5 kg) dan stok rumah parsial menjadi 1 daftar + teks WA', () => {
    const priceMap = new Map<string, StoredMarketPrice>(
      MARKET_PRICES_JOGJA.map((p) => [p.ingredientId, p]),
    );
    const baseEx = DEMO_PRESETS[0].extraction;

    const r1: StoredRecipe = {
      id: 'uji-gram',
      name: 'Menu Uji Gram',
      basePortions: 10,
      defaultSellPrice: 15000,
      ingredients: [
        { ingredientId: 'beras', name: 'Beras', quantityPerBase: 500, unit: 'gram', stall: 'SEMBAKO' },
        { ingredientId: 'ayam-karkas', name: 'Ayam karkas', quantityPerBase: 1, unit: 'kg', stall: 'AYAM_DAGING' },
      ],
    };
    const r2: StoredRecipe = {
      id: 'uji-kg',
      name: 'Menu Uji Kg',
      basePortions: 10,
      defaultSellPrice: 16000,
      ingredients: [
        { ingredientId: 'beras', name: 'Beras', quantityPerBase: 0.5, unit: 'kg', stall: 'SEMBAKO' },
        { ingredientId: 'ayam-karkas', name: 'Ayam karkas (suwir)', quantityPerBase: 5, unit: 'ons', stall: 'AYAM_DAGING' },
      ],
    };

    const calc1 = calculateOrder({
      recipe: r1,
      quantity: 10,
      packagingType: 'BIASA',
      addons: [],
      sellPricePerBox: 15000,
      overheadOptional: 0,
      inStockIds: ['beras'],
      prices: priceMap,
    });
    const calc2 = calculateOrder({
      recipe: r2,
      quantity: 10,
      packagingType: 'BIASA',
      addons: [],
      sellPricePerBox: 16000,
      overheadOptional: 0,
      prices: priceMap,
    });

    const o1 = buildApprovedOrder({
      orderId: 'NR-261205-01',
      createdAt: '2026-12-05T08:00:00.000Z',
      extraction: {
        ...baseEx,
        matchedRecipeId: r1.id,
        menuName: { ...baseEx.menuName, value: r1.name },
        quantity: { ...baseEx.quantity, value: 10 },
        deliveryDate: { ...baseEx.deliveryDate, value: '2026-12-12' },
        addons: [],
      },
      calc: calc1,
    });
    const o2 = buildApprovedOrder({
      orderId: 'NR-261205-02',
      createdAt: '2026-12-05T09:00:00.000Z',
      extraction: {
        ...baseEx,
        matchedRecipeId: r2.id,
        menuName: { ...baseEx.menuName, value: r2.name },
        quantity: { ...baseEx.quantity, value: 10 },
        deliveryDate: { ...baseEx.deliveryDate, value: '2026-12-12' },
        addons: [],
      },
      calc: calc2,
    });

    expect(canBatch([o1, o2])).toEqual({ ok: true, deliveryDate: '2026-12-12' });
    const agg = aggregateShopping([o1, o2]);

    expect(agg.lines).toHaveLength(2);
    const beras = agg.lines.find((l) => l.ingredientId === 'beras');
    const ayam = agg.lines.find((l) => l.ingredientId === 'ayam-karkas');
    expect(beras?.displayQty).toBe('1 kg');
    expect(beras?.subtotal).toBe(14000);
    expect(beras?.cashSubtotal).toBe(7000);
    expect(ayam?.displayQty).toBe('1,5 kg');
    expect(agg.groups).toHaveLength(2);

    const wa = aggregatedToWhatsApp(agg);
    expect(wa).toContain('Pesanan: NR-261205-01, NR-261205-02');
    expect(wa).toContain('Beras 1 kg: Rp14.000 (sebagian ada di rumah)');
    expect(wa).toContain('Ayam karkas 1,5 kg: Rp51.000');
  });
});

describe('SCRUM-29: /harga-pasar simulasi lonjakan +10% / +25% & edit harga pasar', () => {
  it('lonjakan ayam & cabai +10% / +25% mengubah HPP & margin instan tanpa mengubah data asli', () => {
    const store = makeMemoryStorage();
    const prices = loadMarketPrices(MARKET_PRICES_JOGJA, store);
    const priceMap = new Map<string, StoredMarketPrice>(prices.map((p) => [p.ingredientId, p]));

    const base = calculateOrder({
      recipe: DEFAULT_RECIPES[0],
      quantity: 50,
      packagingType: 'PREMIUM',
      addons: [{ name: 'Lalapan', costType: 'PER_ORDER', estimatedUnitCost: 0, sourceQuote: 'lalapan' }],
      sellPricePerBox: 18000,
      overheadOptional: 0,
      prices: priceMap,
    });

    // Ayam +10% (6 kg * Rp34.000 * 10% = +Rp20.400)
    const surge10 = calculateOrder({
      recipe: DEFAULT_RECIPES[0],
      quantity: 50,
      packagingType: 'PREMIUM',
      addons: [{ name: 'Lalapan', costType: 'PER_ORDER', estimatedUnitCost: 0, sourceQuote: 'lalapan' }],
      sellPricePerBox: 18000,
      overheadOptional: 0,
      prices: priceMap,
      priceMultipliers: { 'ayam-karkas': 1.1 },
    });
    expect(surge10.totalHppBahan).toBe(base.totalHppBahan + 20400);
    expect(surge10.grossMarginPct).toBeLessThan(base.grossMarginPct);

    // Ayam +25% (+Rp51.000) & Cabai +25% (0.5*50000*0.25 + 0.25*65000*0.25 = 6250 + 4063 = +10313)
    const surge25 = calculateOrder({
      recipe: DEFAULT_RECIPES[0],
      quantity: 50,
      packagingType: 'PREMIUM',
      addons: [{ name: 'Lalapan', costType: 'PER_ORDER', estimatedUnitCost: 0, sourceQuote: 'lalapan' }],
      sellPricePerBox: 18000,
      overheadOptional: 0,
      prices: priceMap,
      priceMultipliers: {
        'ayam-karkas': 1.25,
        'cabai-merah-besar': 1.25,
        'cabai-rawit-merah': 1.25,
      },
    });
    expect(surge25.totalHppBahan).toBeGreaterThan(surge10.totalHppBahan);
    expect(surge25.grossMarginPct).toBeLessThan(surge10.grossMarginPct);
    expect(surge25.recommendedSellPricePerBox).toBeGreaterThanOrEqual(surge10.recommendedSellPricePerBox);

    // Edit inline harga pasar + reset snapshot
    const updated = updateMarketPrice(
      'ayam-karkas',
      { pricePerUnit: 40000, priceLayer: 'NOTA_UMKM', sourceLabel: 'Diedit pemilik' },
      MARKET_PRICES_JOGJA,
      store,
    );
    expect(updated.result.ok).toBe(true);
    expect(hasCustomMarketPrices(store)).toBe(true);
    expect(updated.prices.find((p) => p.ingredientId === 'ayam-karkas')?.pricePerUnit).toBe(40000);

    resetMarketPrices(store);
    expect(hasCustomMarketPrices(store)).toBe(false);
    expect(
      loadMarketPrices(MARKET_PRICES_JOGJA, store).find((p) => p.ingredientId === 'ayam-karkas')?.pricePerUnit,
    ).toBe(34000);
  });

  it('snapshot storage sinkronisasi SSR/client aman tanpa window', () => {
    expect(getServerStorageSnapshot()).toBe(-1);
    expect(getStorageSnapshot()).toBeGreaterThanOrEqual(0);
    const unsub = subscribeStorage(() => {});
    unsub();
  });
});
