import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Addon, OcrReceiptItem, Recipe } from '../../types/notarasa';
import { calculateOrder, getScalingRules, inputFromExtraction, type OrderInput } from './hppCalculator';
import {
  costForBaseQty,
  isSameFamily,
  round2,
  roundHalfAwayFromZero,
  scaleToOrder,
  toBaseQty,
} from './unitConverter';
import { AYAM, EX_AYAM } from './test-fixtures';

/**
 * Test penerimaan kartu SCRUM-9. Angka di sini dihitung TANGAN, terpisah dari kode:
 *   per box (kemasan biasa)   = 4080 + 1400 + 500 + 325 + 216 + 300 + 480 + 500 = 7.801
 *   per box (kemasan premium) = 7.801 - 500 + 1.500 = 8.801
 *   tetap per pesanan         = bumbu/gas 20.000 (+ lalapan 25.000 bila ada)
 *   HPP sebelum revisi(n) = 7.801 n + 20.000
 *   HPP sesudah revisi(n) = 8.801 n + 45.000
 */

const lalapan: Addon = { name: 'Lalapan', costType: 'PER_BOX', estimatedUnitCost: 0, sourceQuote: 'tambah lalapan' };

function after(n: number): OrderInput {
  return inputFromExtraction(EX_AYAM, AYAM, { quantity: n, packagingType: 'PREMIUM', addons: [lalapan] });
}
function before(n: number): OrderInput {
  return inputFromExtraction(EX_AYAM, AYAM, { quantity: n, packagingType: 'BIASA', addons: [] });
}

interface Row {
  n: number;
  hppAfter: number;
  hppBefore: number;
  marginAfter: number;
  marginBefore: number;
  priceAfter: number;
}

const ROWS: Row[] = [
  { n: 1, hppAfter: 53801, hppBefore: 27801, marginAfter: -198.9, marginBefore: -54.5, priceAfter: 108000 },
  { n: 30, hppAfter: 309030, hppBefore: 254030, marginAfter: 42.8, marginBefore: 53.0, priceAfter: 21000 },
  { n: 50, hppAfter: 485050, hppBefore: 410050, marginAfter: 46.1, marginBefore: 54.4, priceAfter: 19500 },
  { n: 75, hppAfter: 705075, hppBefore: 605075, marginAfter: 47.8, marginBefore: 55.2, priceAfter: 19000 },
  { n: 100, hppAfter: 925100, hppBefore: 800100, marginAfter: 48.6, marginBefore: 55.6, priceAfter: 19000 },
];

describe('SCRUM-9: HPP untuk 1, 30, 50, 75, 100 box (hitung tangan)', () => {
  for (const r of ROWS) {
    it(`${r.n} box: HPP, margin 1 desimal, status, dan saran harga`, () => {
      const a = calculateOrder(after(r.n));
      const b = calculateOrder(before(r.n));
      expect(a.totalHppBahan).toBe(r.hppAfter);
      expect(b.totalHppBahan).toBe(r.hppBefore);
      expect(a.totalHppBahan).toBe(8801 * r.n + 45000);
      expect(b.totalHppBahan).toBe(7801 * r.n + 20000);
      expect(a.totalRevenue).toBe(18000 * r.n);
      expect(a.grossMarginPct).toBe(r.marginAfter);
      expect(b.grossMarginPct).toBe(r.marginBefore);
      expect(a.marginStatus).toBe(r.marginAfter >= 50 ? 'AMAN' : 'PERINGATAN');
      expect(b.marginStatus).toBe(r.marginBefore >= 50 ? 'AMAN' : 'PERINGATAN');
      expect(a.recommendedSellPricePerBox).toBe(r.priceAfter);
      expect(a.recommendedSellPricePerBox % 500).toBe(0);
    });
  }

  it('50 box sesudah revisi persis angka kartu: Rp485.050, Rp9.701/box, 46,1% merah', () => {
    const c = calculateOrder(after(50));
    expect(c.totalHppBahan).toBe(485050);
    expect(c.hppPerBox).toBe(9701);
    expect(c.grossMarginPct).toBe(46.1);
    expect(c.marginStatus).toBe('PERINGATAN');
  });

  it('50 box sebelum revisi persis angka kartu: Rp410.050, Rp8.201/box, 54,4% aman', () => {
    const c = calculateOrder(before(50));
    expect(c.totalHppBahan).toBe(410050);
    expect(c.hppPerBox).toBe(8201);
    expect(c.grossMarginPct).toBe(54.4);
    expect(c.marginStatus).toBe('AMAN');
  });

  it('harga ideal Rp19.500/box memberi margin 50,3%, DP Rp450.000 dan Rp487.500', () => {
    const c = calculateOrder({ ...after(50), sellPricePerBox: 19500 });
    expect(c.grossMarginPct).toBe(50.3);
    expect(c.marginStatus).toBe('AMAN');
    expect(Math.round(c.totalRevenue * 0.5)).toBe(487500);
    expect(Math.round(calculateOrder(after(50)).totalRevenue * 0.5)).toBe(450000);
  });

  it('laba bersih Rp214.950 (23,9%) dengan overhead Rp200.000', () => {
    const c = calculateOrder({ ...after(50), overheadOptional: 200000 });
    expect(c.netProfit).toBe(214950);
    expect(c.netMarginPct).toBe(23.9);
  });

  it('centang Beras Rp70.000: uang belanja Rp415.050, HPP tetap Rp485.050', () => {
    const c = calculateOrder({ ...after(50), inStockIds: ['beras'] });
    expect(c.totalMarketCashNeeded).toBe(415050);
    expect(c.totalHppBahan).toBe(485050);
  });
});

describe('SCRUM-9: tetap per pesanan vs per box', () => {
  it('bumbu/gas Rp20.000 dan lalapan Rp25.000 sama di 1, 30, 75, 100 box', () => {
    for (const n of [1, 30, 75, 100]) {
      const items = calculateOrder(after(n)).shoppingItems;
      expect(items.find((i) => i.ingredientId === 'paket-bumbu-gas')?.subtotal, `gas @${n}`).toBe(20000);
      expect(items.find((i) => i.ingredientId === 'addon-lalapan')?.subtotal, `lalapan @${n}`).toBe(25000);
    }
  });

  it('bahan per box naik tepat linear: ayam 120 g per box, box premium Rp1.500 per box', () => {
    for (const n of [1, 30, 75, 100]) {
      const items = calculateOrder(after(n)).shoppingItems;
      expect(items.find((i) => i.ingredientId === 'ayam-karkas')?.normalizedBaseQty, `ayam @${n}`).toBe(120 * n);
      expect(items.find((i) => i.ingredientId === 'ayam-karkas')?.subtotal, `ayam biaya @${n}`).toBe(4080 * n);
      expect(items.find((i) => i.ingredientId === 'box-premium')?.subtotal, `box @${n}`).toBe(1500 * n);
    }
  });

  it('getScalingRules mendaftar yang per box dan yang tetap per pesanan', () => {
    const rules = getScalingRules(AYAM);
    expect(rules.fixedPerOrder.map((i) => i.ingredientId)).toEqual(['paket-bumbu-gas']);
    expect(rules.perBox.map((i) => i.ingredientId)).toEqual([
      'ayam-karkas',
      'beras',
      'cabai-merah-besar',
      'cabai-rawit-merah',
      'bawang-putih',
      'bawang-merah',
      'minyak-goreng-premium',
      'box-biasa',
    ]);
    expect(rules.addons).toEqual([{ id: 'lalapan', name: 'Lalapan', costType: 'PER_ORDER' }]);
  });
});

describe('SCRUM-9: konversi dan pembulatan', () => {
  it('1 kg = 1000 g, 1 ons = 100 g, 1 liter = 1000 ml', () => {
    expect(toBaseQty(1, 'kg')).toBe(1000);
    expect(toBaseQty(1, 'ons')).toBe(100);
    expect(toBaseQty(2.5, 'ons')).toBe(250);
    expect(toBaseQty(1, 'liter')).toBe(1000);
    expect(toBaseQty(250, 'ml')).toBe(250);
    expect(toBaseQty(300, 'gram')).toBe(300);
    expect(isSameFamily('ons', 'kg')).toBe(true);
    expect(isSameFamily('ons', 'liter')).toBe(false);
  });

  it('harga per ons dikonversi benar: Rp3.400 per ons = Rp34.000 per kg', () => {
    expect(costForBaseQty(250, 5000, 'ons')).toBe(12500);
    const receipt: OcrReceiptItem = {
      rawName: 'ayam',
      matchedIngredientId: 'ayam-karkas',
      unitPrice: 3400,
      unit: 'ons',
      confidence: 'HIGH',
      isBlurry: false,
    };
    const c = calculateOrder({ ...after(50), confirmedReceiptItems: [receipt] });
    const ayam = c.shoppingItems.find((i) => i.ingredientId === 'ayam-karkas');
    expect(ayam?.subtotal).toBe(204000);
    expect(ayam?.priceLayer).toBe('NOTA_UMKM');
    expect(c.totalHppBahan).toBe(485050);
  });

  it('skala maksimal 2 desimal, setengah ke atas', () => {
    expect(scaleToOrder(1, 'kg', 3, 1)).toBe(333.33);
    expect(scaleToOrder(2, 'kg', 3, 1)).toBe(666.67);
    expect(scaleToOrder(1, 'paket', 3, 1)).toBe(0.33);
    expect(scaleToOrder(2, 'pcs', 3, 1)).toBe(0.67);
    expect(scaleToOrder(1, 'ons', 4, 1)).toBe(25);
    expect(scaleToOrder(6, 'kg', 50, 30)).toBe(3600);
    expect(scaleToOrder(5, 'kg', 0, 30)).toBe(0);
  });

  it('round2 setengah ke atas, termasuk kasus floating point 1,005', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(0.125)).toBe(0.13);
    expect(round2(0.5)).toBe(0.5);
    expect(round2(1 / 3)).toBe(0.33);
    expect(round2(2 / 3)).toBe(0.67);
    expect(round2(300)).toBe(300);
  });

  it('pembulatan simetris untuk negatif dan tidak pernah -0 (riset: Math.round(-2.5) = -2, Math.round(-0.5) = -0)', () => {
    expect(roundHalfAwayFromZero(2.5)).toBe(3);
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
    expect(roundHalfAwayFromZero(-0.4)).toBe(0);
    expect(Object.is(roundHalfAwayFromZero(-0.4), 0)).toBe(true);
    expect(Object.is(roundHalfAwayFromZero(-0), 0)).toBe(true);
    expect(round2(-1.005)).toBe(-1.01);
    expect(round2(-0.125)).toBe(-0.13);
    expect(Object.is(round2(-0.001), 0)).toBe(true);
    expect(costForBaseQty(-100, 5, 'kg')).toBe(-1);
  });

  it('margin yang hampir nol dari sisi negatif tampil 0, bukan -0', () => {
    // pendapatan 485.049,5 dan HPP 485.050: laba -0,5, yaitu -0,0001 persen
    const c = calculateOrder({ ...after(50), sellPricePerBox: 9700.99 });
    expect(Object.is(c.grossMarginPct, 0)).toBe(true);
    expect(c.marginStatus).toBe('PERINGATAN');
  });

  it('biaya dibulatkan ke rupiah terdekat, input bulat tidak kena selisih floating point', () => {
    expect(costForBaseQty(300, 36000, 'kg')).toBe(10800);
    expect(costForBaseQty(333.33, 34000, 'kg')).toBe(11333); // 11333,22 ke terdekat
    expect(costForBaseQty(1, 1500, 'gram')).toBe(1500);
    // 0,5 rupiah naik ke atas
    expect(costForBaseQty(1, 5, 'kg')).toBe(0);
    expect(costForBaseQty(100, 5, 'kg')).toBe(1); // 0,5 menjadi 1
  });

  it('margin setengah dibulatkan menjauhi nol, juga untuk margin negatif', () => {
    // 100 box sebelum revisi: 999.900 / 1.800.000 = 55,55 persen tepat, menjadi 55,6
    expect(calculateOrder(before(100)).grossMarginPct).toBe(55.6);
    // 1 box sebelum revisi: -9.801 / 18.000 = -54,45 persen tepat, menjadi -54,5 (bukan -54,4)
    expect(calculateOrder(before(1)).grossMarginPct).toBe(-54.5);
  });

  it('status mengikuti angka yang tampil: 49,95 persen tampil 50,0 dan berstatus aman', () => {
    const recipe: Recipe = {
      id: 'uji',
      name: 'Uji',
      basePortions: 1,
      defaultSellPrice: 10000,
      ingredients: [{ ingredientId: 'ayam-karkas', name: 'Ayam', quantityPerBase: 0.1472, unit: 'kg', stall: 'AYAM_DAGING' }],
    };
    // biaya = 147,2 g x 34 = 5.004,8 menjadi 5.005, margin = 49,95 menjadi 50,0 (setengah menjauhi nol)
    const c = calculateOrder({
      recipe,
      quantity: 1,
      packagingType: 'BIASA',
      addons: [],
      sellPricePerBox: 10000,
      overheadOptional: 0,
    });
    expect(c.totalHppBahan).toBe(5005);
    expect(c.grossMarginPct).toBe(50);
    expect(c.marginStatus).toBe('AMAN');
  });
});

describe('SCRUM-9: masukan tidak valid tidak merusak total', () => {
  it('jumlah 0, negatif, NaN, atau tak hingga menghasilkan semua nol dan tanpa NaN', () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const c = calculateOrder({ ...after(50), quantity: bad });
      expect(c.quantity).toBe(0);
      expect(c.totalHppBahan).toBe(0);
      expect(c.totalRevenue).toBe(0);
      expect(c.grossMarginPct).toBe(0);
      expect(c.marginStatus).toBe('PERINGATAN');
      expect(c.recommendedSellPricePerBox).toBe(0);
      expect(Object.values(c).every((v) => typeof v !== 'number' || Number.isFinite(v))).toBe(true);
      expect(c.shoppingItems.every((i) => Number.isFinite(i.subtotal) && i.subtotal === 0)).toBe(true);
    }
  });

  it('biaya add-on dari AI berupa NaN atau negatif dianggap 0', () => {
    for (const bad of [Number.NaN, -500]) {
      const addons: Addon[] = [{ name: 'Kerupuk', costType: 'PER_BOX', estimatedUnitCost: bad, sourceQuote: 'k' }];
      const c = calculateOrder({ ...before(50), addons });
      const k = c.shoppingItems.find((i) => i.ingredientId === 'addon-kerupuk');
      expect(k?.subtotal).toBe(0);
      expect(Number.isFinite(c.totalHppBahan)).toBe(true);
    }
  });

  it('harga jual dan overhead tidak valid dianggap 0', () => {
    const c = calculateOrder({ ...after(50), sellPricePerBox: Number.NaN, overheadOptional: -10 });
    expect(c.totalRevenue).toBe(0);
    expect(c.overheadOptional).toBe(0);
    expect(Number.isFinite(c.netProfit)).toBe(true);
  });
});

describe('SCRUM-9: seratus persen kode, AI dilarang menghitung', () => {
  const dir = resolve(import.meta.dirname);
  const files = readdirSync(dir)
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f) && f !== 'test-fixtures.ts')
    .map((f) => join(dir, f));

  it('modul engine ada dan tidak mengimpor AI, jaringan, env, atau sumber acak dan waktu', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      // hanya cek kode, bukan komentar
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/@google\/genai|lib\/ai|from ['"].*provider['"]/);
      expect(code, f).not.toMatch(/\bfetch\(|process\.env|Math\.random\(|Date\.now\(|new Date\(\)/);
    }
  });
});
