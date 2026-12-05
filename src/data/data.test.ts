import { describe, expect, it } from 'vitest';
import { calculateOrder, inputFromExtraction } from '../lib/engine/hppCalculator';
import { baseUnitOf, scaleToOrder, toBaseQty } from '../lib/engine/unitConverter';
import { EX_AYAM } from '../lib/engine/test-fixtures';
import { ADDON_CATALOG, findAddon, PACKAGING_OPTIONS } from './addonCatalog';
import { DEFAULT_RECIPES, DEFAULT_RECIPE_BY_ID } from './defaultRecipes';
import { MARKET_PRICE_BY_ID, MARKET_PRICES_JOGJA } from './marketPricesJogja';

describe('SCRUM-7: snapshot harga pasar', () => {
  const mainIds = [
    'ayam-karkas',
    'beras',
    'cabai-merah-besar',
    'cabai-rawit-merah',
    'bawang-putih',
    'bawang-merah',
    'minyak-goreng-premium',
    'paket-bumbu-gas',
    'box-biasa',
    'box-premium',
  ];

  it('bahan kasus utama punya harga, sumber, pasar, tanggal, dan layer', () => {
    for (const id of mainIds) {
      const p = MARKET_PRICE_BY_ID.get(id);
      expect(p, id).toBeDefined();
      expect(p?.pricePerUnit, id).toBeGreaterThan(0);
      expect(p?.source, id).not.toBe('');
      expect(p?.market, id).not.toBe('');
      expect(p?.sourceLabel, id).not.toBe('');
      expect(['PORTAL_RESMI', 'NOTA_UMKM', 'ESTIMASI']).toContain(p?.priceLayer);
      if (p?.priceLayer !== 'ESTIMASI') expect(p?.sourceDate, id).toBe('2026-12-02');
    }
  });

  it('harga yang ditetapkan kartu, per kg', () => {
    const price = (id: string) => MARKET_PRICE_BY_ID.get(id)?.pricePerUnit;
    expect(price('ayam-karkas')).toBe(34000);
    expect(price('beras')).toBe(14000);
    expect(price('cabai-merah-besar')).toBe(50000);
    expect(price('cabai-rawit-merah')).toBe(65000);
    expect(price('bawang-putih')).toBe(36000);
  });

  it('cabai merah berlabel PIHPS rata-rata DIY, bukan Beringharjo', () => {
    const p = MARKET_PRICE_BY_ID.get('cabai-merah-besar');
    expect(p?.market).toBe('Rata-rata DIY');
    expect(p?.source).toContain('PIHPS');
    expect(p?.sourceLabel).not.toContain('Beringharjo');
  });

  it('beras menyebut jenisnya (Cap C4 medium)', () => {
    expect(MARKET_PRICE_BY_ID.get('beras')?.name).toContain('Cap C4');
    expect(MARKET_PRICE_BY_ID.get('beras')?.name).toContain('medium');
  });

  it('box biasa Rp500 dan box premium Rp1.500 adalah ESTIMASI', () => {
    expect(MARKET_PRICE_BY_ID.get('box-biasa')).toMatchObject({ pricePerUnit: 500, priceLayer: 'ESTIMASI' });
    expect(MARKET_PRICE_BY_ID.get('box-premium')).toMatchObject({ pricePerUnit: 1500, priceLayer: 'ESTIMASI' });
  });

  it('bawang merah + minyak dipecah jadi 2 baris dengan jumlah qty x harga Rp39.000', () => {
    const recipe = DEFAULT_RECIPE_BY_ID.get('nasi-ayam-bakar-sambal-bawang');
    const bawang = recipe?.ingredients.find((i) => i.ingredientId === 'bawang-merah');
    const minyak = recipe?.ingredients.find((i) => i.ingredientId === 'minyak-goreng-premium');
    expect(bawang?.quantityPerBase).toBe(0.5);
    expect(minyak?.quantityPerBase).toBe(1.2);
    const bp = MARKET_PRICE_BY_ID.get('bawang-merah')?.pricePerUnit ?? 0;
    const mp = MARKET_PRICE_BY_ID.get('minyak-goreng-premium')?.pricePerUnit ?? 0;
    expect(0.5 * bp + 1.2 * mp).toBeCloseTo(39000, 5);
  });

  it('total HPP dari data sama dengan Rp485.050', () => {
    expect(calculateOrder(inputFromExtraction(EX_AYAM, DEFAULT_RECIPES[0])).totalHppBahan).toBe(485050);
  });

  it('satu baris per ingredientId, estimasi tidak punya tanggal', () => {
    expect(new Set(MARKET_PRICES_JOGJA.map((p) => p.ingredientId)).size).toBe(MARKET_PRICES_JOGJA.length);
    for (const p of MARKET_PRICES_JOGJA.filter((x) => x.priceLayer === 'ESTIMASI')) {
      expect(p.sourceDate, p.ingredientId).toBe('');
    }
  });
});

describe('SCRUM-8: 4 resep master', () => {
  it('4 resep sesuai PRD dengan field lengkap', () => {
    expect(DEFAULT_RECIPES.map((r) => r.id)).toEqual([
      'nasi-ayam-bakar-sambal-bawang',
      'nasi-kuning-tumpeng-mini',
      'paket-snack-box-tradisional',
      'hampers-kue-kering-brownies-nataru',
    ]);
    for (const r of DEFAULT_RECIPES) {
      expect(r.name).not.toBe('');
      expect(r.basePortions).toBeGreaterThan(0);
      expect(r.defaultSellPrice).toBeGreaterThan(0);
      expect(r.ingredients.length).toBeGreaterThan(0);
      for (const ing of r.ingredients) {
        expect(ing.ingredientId).not.toBe('');
        expect(ing.name).not.toBe('');
        expect(ing.quantityPerBase).toBeGreaterThan(0);
        expect(ing.stall).toBeDefined();
        expect(MARKET_PRICE_BY_ID.has(ing.ingredientId), `${r.id}/${ing.ingredientId} punya harga`).toBe(true);
      }
    }
  });

  it('yang tetap per pesanan didefinisikan: hanya bumbu/gas dan lalapan', () => {
    const fixed = DEFAULT_RECIPES.flatMap((r) =>
      r.ingredients.filter((i) => i.fixedPerOrder).map((i) => `${r.id}/${i.ingredientId}`),
    );
    expect(fixed).toEqual(['nasi-ayam-bakar-sambal-bawang/paket-bumbu-gas']);
    expect(findAddon('Lalapan')).toMatchObject({ costType: 'PER_ORDER', unitCost: 25000, priceLayer: 'ESTIMASI' });
    expect(ADDON_CATALOG).toHaveLength(1);
  });

  const COUNTS = [1, 50, 75, 100];

  for (const recipe of DEFAULT_RECIPES) {
    it(`${recipe.id}: skala benar untuk 1, 50, 75, 100 box`, () => {
      for (const n of COUNTS) {
        const calc = calculateOrder({
          recipe,
          quantity: n,
          packagingType: 'BIASA',
          addons: [],
          sellPricePerBox: recipe.defaultSellPrice,
          overheadOptional: 0,
        });
        for (const ing of recipe.ingredients) {
          const item = calc.shoppingItems.find((i) => i.ingredientId === ing.ingredientId);
          expect(item, `${ing.ingredientId} @${n}`).toBeDefined();
          const expected = ing.fixedPerOrder
            ? toBaseQty(ing.quantityPerBase, ing.unit)
            : scaleToOrder(ing.quantityPerBase, ing.unit, recipe.basePortions, n);
          expect(item?.normalizedBaseQty, `${ing.ingredientId} @${n}`).toBe(expected);
          expect(item?.baseUnit).toBe(baseUnitOf(ing.unit));
        }
        expect(calc.totalHppBahan).toBeGreaterThan(0);
        expect(calc.totalRevenue).toBe(recipe.defaultSellPrice * n);
      }
    });

    it(`${recipe.id}: HPP naik proporsional (100 box kira-kira 2x 50 box, tidak termasuk bahan tetap)`, () => {
      const hpp = (n: number) =>
        calculateOrder({
          recipe,
          quantity: n,
          packagingType: 'BIASA',
          addons: [],
          sellPricePerBox: recipe.defaultSellPrice,
          overheadOptional: 0,
        });
      const fixedCost = hpp(50)
        .shoppingItems.filter((i) => recipe.ingredients.find((r) => r.ingredientId === i.ingredientId)?.fixedPerOrder)
        .reduce((s, i) => s + i.subtotal, 0);
      const variable50 = hpp(50).totalHppBahan - fixedCost;
      const variable100 = hpp(100).totalHppBahan - fixedCost;
      expect(Math.abs(variable100 - 2 * variable50)).toBeLessThanOrEqual(recipe.ingredients.length);
    });
  }

  it('kemasan tersedia untuk BIASA dan PREMIUM', () => {
    expect(PACKAGING_OPTIONS.BIASA.ingredientId).toBe('box-biasa');
    expect(PACKAGING_OPTIONS.PREMIUM.ingredientId).toBe('box-premium');
  });
});
