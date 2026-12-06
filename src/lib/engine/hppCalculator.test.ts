import { describe, expect, it } from 'vitest';
import type { OcrReceiptItem } from '../../types/notarasa';
import {
  calculateDownPayment,
  calculateOrder,
  canPublishDocuments,
  collectReviewFlags,
  compareBeforeAfter,
  inputFromExtraction,
  recommendSellPrice,
  selectUsableReceiptItems,
  unresolvedFlags,
} from './hppCalculator';
import { AYAM, EX_AYAM, EX_SNACK, NASI_KUNING, SNACK } from './test-fixtures';

const baseInput = () => inputFromExtraction(EX_AYAM, AYAM);

describe('angka emas: kasus 50 box Nasi Ayam Bakar (QA #1)', () => {
  it('sesudah revisi: HPP 485.050, Rp9.701/box, margin 46,1% merah', () => {
    const c = calculateOrder(baseInput());
    expect(c.quantity).toBe(50);
    expect(c.sellPricePerBox).toBe(18000);
    expect(c.totalRevenue).toBe(900000);
    expect(c.totalHppBahan).toBe(485050);
    expect(c.hppPerBox).toBe(9701);
    expect(c.grossMarginPct).toBe(46.1);
    expect(c.marginStatus).toBe('PERINGATAN');
    expect(c.totalMarketCashNeeded).toBe(485050);
  });

  it('sebelum revisi: HPP 410.050, Rp8.201/box, margin 54,4% aman', () => {
    const r = compareBeforeAfter(baseInput(), EX_AYAM.beforeRevisionBaseline);
    expect(r.before).not.toBeNull();
    expect(r.before?.totalHppBahan).toBe(410050);
    expect(r.before?.hppPerBox).toBe(8201);
    expect(r.before?.grossMarginPct).toBe(54.4);
    expect(r.before?.marginStatus).toBe('AMAN');
    expect(r.after.totalHppBahan).toBe(485050);
    expect(r.deltaHpp).toBe(75000);
    expect(r.deltaGrossMarginPts).toBe(-8.3);
  });

  it('tanpa baseline, before null', () => {
    const r = compareBeforeAfter(baseInput(), undefined);
    expect(r.before).toBeNull();
    expect(r.deltaHpp).toBe(0);
  });

  it('overhead Rp200.000: laba bersih Rp214.950 (23,9%)', () => {
    const c = calculateOrder({ ...baseInput(), overheadOptional: 200000 });
    expect(c.netProfit).toBe(214950);
    expect(c.netMarginPct).toBe(23.9);
    expect(c.totalHppBahan).toBe(485050);
  });

  it('saran harga jual Rp19.500 dan margin kembali aman 50,3%', () => {
    expect(recommendSellPrice(9701, 50)).toBe(19500);
    const c = calculateOrder({ ...baseInput(), sellPricePerBox: 19500 });
    expect(c.recommendedSellPricePerBox).toBe(19500);
    expect(c.grossMarginPct).toBe(50.3);
    expect(c.marginStatus).toBe('AMAN');
  });

  it('saran harga tidak melompat saat pas di kelipatan 500', () => {
    // 5000 / (1 - 0.5) = 10000 tepat, bukan 10500
    expect(recommendSellPrice(5000, 50)).toBe(10000);
    expect(recommendSellPrice(0, 50)).toBe(0);
    expect(recommendSellPrice(1000, 100)).toBe(0);
  });

  it('DP 50%: Rp450.000, dan Rp487.500 pada harga 19.500', () => {
    expect(calculateDownPayment(900000)).toEqual({ dp: 450000, remaining: 450000 });
    expect(calculateDownPayment(975000)).toEqual({ dp: 487500, remaining: 487500 });
  });

  it('rincian baris: 10 item dengan harga, pasar, dan layer yang benar', () => {
    const c = calculateOrder(baseInput());
    const byId = Object.fromEntries(c.shoppingItems.map((i) => [i.ingredientId, i]));
    expect(byId['ayam-karkas'].subtotal).toBe(204000);
    expect(byId['ayam-karkas'].displayQty).toBe('6 kg');
    expect(byId['beras'].subtotal).toBe(70000);
    expect(byId['beras'].sourceLabel).toContain('Prawirotaman');
    expect(byId['cabai-merah-besar'].subtotal).toBe(25000);
    expect(byId['cabai-merah-besar'].displayQty).toBe('500 g');
    expect(byId['cabai-merah-besar'].sourceLabel).toContain('PIHPS');
    expect(byId['cabai-merah-besar'].sourceLabel).not.toContain('Beringharjo');
    expect(byId['cabai-rawit-merah'].subtotal).toBe(16250);
    expect(byId['bawang-putih'].subtotal).toBe(10800);
    // bawang merah + minyak dipecah 2 baris, jumlahnya tetap Rp39.000
    expect(byId['bawang-merah'].subtotal).toBe(15000);
    expect(byId['bawang-merah'].displayQty).toBe('500 g');
    expect(byId['minyak-goreng-premium'].subtotal).toBe(24000);
    expect(byId['minyak-goreng-premium'].displayQty).toBe('1,2 liter');
    expect(byId['bawang-merah'].subtotal + byId['minyak-goreng-premium'].subtotal).toBe(39000);
    expect(byId['paket-bumbu-gas'].subtotal).toBe(20000);
    expect(byId['box-premium'].subtotal).toBe(75000);
    expect(byId['box-biasa']).toBeUndefined();
    expect(byId['addon-lalapan'].subtotal).toBe(25000);
    expect(byId['addon-lalapan'].stall).toBe('SAYUR_CABAI');
    expect(c.shoppingItems).toHaveLength(10);
  });

  it('item kuning (ESTIMASI) di kasus utama: box premium, bumbu/gas, lalapan', () => {
    const c = calculateOrder(baseInput());
    expect([...c.unconfirmedItemIds].sort()).toEqual(['addon-lalapan', 'box-premium', 'paket-bumbu-gas']);
    const confirmed = calculateOrder({
      ...baseInput(),
      confirmedKeys: ['item:addon-lalapan', 'item:box-premium', 'item:paket-bumbu-gas'],
    });
    expect(confirmed.unconfirmedItemIds).toEqual([]);
    expect(confirmed.totalHppBahan).toBe(485050);
  });
});

describe('checkbox Sudah Ada di Rumah (QA #2)', () => {
  it('Beras dicentang: uang belanja Rp415.050, HPP tetap Rp485.050', () => {
    const c = calculateOrder({ ...baseInput(), inStockIds: ['beras'] });
    expect(c.totalMarketCashNeeded).toBe(415050);
    expect(c.totalHppBahan).toBe(485050);
    expect(c.grossMarginPct).toBe(46.1);
    expect(c.shoppingItems.find((i) => i.ingredientId === 'beras')?.alreadyInStock).toBe(true);
  });
});

describe('prioritas 3 lapis harga', () => {
  it('harga pemilik mengalahkan semua, layer NOTA_UMKM', () => {
    const c = calculateOrder({
      ...baseInput(),
      ownerPrices: { 'ayam-karkas': { pricePerUnit: 40000, unit: 'kg' } },
    });
    const ayam = c.shoppingItems.find((i) => i.ingredientId === 'ayam-karkas');
    expect(ayam?.subtotal).toBe(240000);
    expect(ayam?.priceLayer).toBe('NOTA_UMKM');
    expect(c.totalHppBahan).toBe(521050);
  });

  it('nota yang dikonfirmasi mengalahkan harga portal', () => {
    const receipt: OcrReceiptItem = {
      rawName: 'ayam krkas',
      matchedIngredientId: 'ayam-karkas',
      unitPrice: 36000,
      unit: 'kg',
      confidence: 'HIGH',
      isBlurry: false,
    };
    const c = calculateOrder({ ...baseInput(), confirmedReceiptItems: [receipt] });
    expect(c.shoppingItems.find((i) => i.ingredientId === 'ayam-karkas')?.priceLayer).toBe('NOTA_UMKM');
    expect(c.totalHppBahan).toBe(485050 + 12000);
  });

  it('nota beda keluarga satuan (pcs vs kg) diabaikan, jatuh ke portal', () => {
    const receipt: OcrReceiptItem = {
      rawName: 'ayam',
      matchedIngredientId: 'ayam-karkas',
      unitPrice: 90000,
      unit: 'pcs',
      confidence: 'HIGH',
      isBlurry: false,
    };
    const c = calculateOrder({ ...baseInput(), confirmedReceiptItems: [receipt] });
    expect(c.totalHppBahan).toBe(485050);
  });

  it('nota tidak dipakai kecuali pemilik mencentang, buram atau jelas (QA #5)', () => {
    const clear: OcrReceiptItem = { rawName: 'a', unitPrice: 1, unit: 'kg', confidence: 'HIGH', isBlurry: false };
    const blurry: OcrReceiptItem = { rawName: 'b', unitPrice: 1, unit: 'kg', confidence: 'LOW', isBlurry: true };
    // kartu SCRUM-9: nota harus dikonfirmasi pemilik, termasuk yang jelas
    expect(selectUsableReceiptItems([clear, blurry])).toEqual([]);
    expect(selectUsableReceiptItems([clear, blurry], ['ocr:0'])).toEqual([clear]);
    expect(selectUsableReceiptItems([clear, blurry], ['ocr:0', 'ocr:1'])).toEqual([clear, blurry]);
  });

  it('bahan estimasi kuning, hilang setelah dicentang, HPP tidak berubah', () => {
    const input = inputFromExtraction(EX_SNACK, NASI_KUNING, { sellPricePerBox: 20000, quantity: 50 });
    const c = calculateOrder(input);
    expect([...c.unconfirmedItemIds].sort()).toEqual(['box-biasa', 'kunyit', 'paket-bumbu-nasi-kuning', 'santan']);
    const c2 = calculateOrder({ ...input, confirmedKeys: ['item:santan'] });
    expect(c2.unconfirmedItemIds).not.toContain('santan');
    expect(c2.unconfirmedItemIds).toHaveLength(3);
    expect(c2.totalHppBahan).toBe(c.totalHppBahan);
  });

  it('simulasi lonjakan harga ayam +10%', () => {
    const c = calculateOrder({ ...baseInput(), priceMultipliers: { 'ayam-karkas': 1.1 } });
    // 34.000 x 1,1 = 37.400 per kg, 6 kg = 224.400, selisih +20.400
    expect(c.totalHppBahan).toBe(485050 + 20400);
    expect(c.shoppingItems.find((i) => i.ingredientId === 'ayam-karkas')?.sourceLabel).toContain('simulasi');
  });
});

describe('add-on: harga dari katalog, bukan dari AI', () => {
  it('lalapan memakai katalog meski AI menebak 0', () => {
    expect(EX_AYAM.addons[0].estimatedUnitCost).toBe(0);
    const c = calculateOrder(baseInput());
    expect(c.shoppingItems.find((i) => i.ingredientId === 'addon-lalapan')?.subtotal).toBe(25000);
  });

  it('add-on tidak dikenal jadi kuning, dan hilang bila pemilik mengisi harga', () => {
    const addons = [{ name: 'Kerupuk', costType: 'PER_BOX' as const, estimatedUnitCost: 1000, sourceQuote: 'kerupuk' }];
    const c = calculateOrder({ ...baseInput(), addons });
    const k = c.shoppingItems.find((i) => i.ingredientId === 'addon-kerupuk');
    expect(k?.priceLayer).toBe('ESTIMASI');
    expect(k?.needsConfirmation).toBe(true);
    expect(k?.subtotal).toBe(50000);

    const c2 = calculateOrder({ ...baseInput(), addons, ownerAddonCosts: { 'addon-kerupuk': 700 } });
    const k2 = c2.shoppingItems.find((i) => i.ingredientId === 'addon-kerupuk');
    expect(k2?.subtotal).toBe(35000);
    expect(k2?.priceLayer).toBe('NOTA_UMKM');
    expect(k2?.needsConfirmation).toBe(false);
  });

  it('add-on katalog (Lalapan) bisa diedit harganya oleh pemilik lewat ownerAddonCosts', () => {
    const c = calculateOrder({
      ...baseInput(),
      ownerAddonCosts: { 'addon-lalapan': 30000 },
    });
    const lal = c.shoppingItems.find((i) => i.ingredientId === 'addon-lalapan');
    expect(lal?.unitPrice).toBe(30000);
    expect(lal?.subtotal).toBe(30000);
    expect(lal?.priceLayer).toBe('NOTA_UMKM');
    expect(lal?.sourceLabel).toBe('Diisi pemilik');
    expect(lal?.needsConfirmation).toBe(false);
  });

  it('kunci prototipe seperti "constructor" tidak menyebabkan tabrakan objek di ownerAddonCosts/ownerPrices', () => {
    const addons = [{ name: 'constructor', costType: 'PER_ORDER' as const, estimatedUnitCost: 5000, sourceQuote: 'x' }];
    const c = calculateOrder({ ...baseInput(), addons });
    const item = c.shoppingItems.find((i) => i.ingredientId === 'addon-constructor');
    expect(item?.unitPrice).toBe(5000);
  });
});

describe('skala dan kemasan', () => {
  it('75 box: bahan per box diskalakan, bumbu/gas dan lalapan tetap per pesanan', () => {
    const c = calculateOrder({ ...baseInput(), quantity: 75 });
    const get = (id: string) => c.shoppingItems.find((i) => i.ingredientId === id);
    expect(get('ayam-karkas')?.subtotal).toBe(306000);
    expect(get('bawang-merah')?.subtotal).toBe(22500);
    expect(get('minyak-goreng-premium')?.subtotal).toBe(36000);
    expect(get('box-premium')?.subtotal).toBe(112500);
    // tetap per pesanan, tidak ikut 75 box
    expect(get('paket-bumbu-gas')?.normalizedBaseQty).toBe(1);
    expect(get('paket-bumbu-gas')?.subtotal).toBe(20000);
    expect(get('addon-lalapan')?.subtotal).toBe(25000);
  });

  it('kemasan BIASA memakai box-biasa, PREMIUM memakai box-premium', () => {
    const biasa = calculateOrder({ ...baseInput(), packagingType: 'BIASA', addons: [] });
    expect(biasa.shoppingItems.some((i) => i.ingredientId === 'box-biasa')).toBe(true);
    expect(biasa.shoppingItems.some((i) => i.ingredientId === 'box-premium')).toBe(false);
  });

  it('resep lain jalan (tidak hardcoded ke ayam bakar)', () => {
    const c = calculateOrder(inputFromExtraction(EX_SNACK, SNACK));
    expect(c.quantity).toBe(75);
    expect(c.totalHppBahan).toBeGreaterThan(0);
    expect(c.sellPricePerBox).toBe(15000);
  });
});

describe('gerbang manusia, Aturan #6 (QA #6)', () => {
  const MAIN_ITEM_KEYS = ['item:addon-lalapan', 'item:box-premium', 'item:paket-bumbu-gas'];

  it('terkunci selama field ragu dan item kuning belum dicentang', () => {
    const calc = calculateOrder(baseInput());
    const flags = collectReviewFlags(EX_AYAM, calc);
    expect(flags.map((f) => f.key).sort()).toEqual(['field:deliveryDate', ...MAIN_ITEM_KEYS].sort());
    expect(canPublishDocuments(EX_AYAM, calc, [])).toBe(false);
    // hanya field dicentang, item kuning belum
    expect(canPublishDocuments(EX_AYAM, calc, ['field:deliveryDate'])).toBe(false);
    // hanya item dicentang, field belum
    expect(canPublishDocuments(EX_AYAM, calc, MAIN_ITEM_KEYS)).toBe(false);
    expect(canPublishDocuments(EX_AYAM, calc, ['field:deliveryDate', ...MAIN_ITEM_KEYS])).toBe(true);
  });

  it('bahan estimasi resep lain ikut mengunci, dan terbuka setelah dicentang', () => {
    const input = inputFromExtraction(EX_AYAM, NASI_KUNING, { quantity: 50 });
    const calc = calculateOrder(input);
    const keys = ['field:deliveryDate'];
    expect(canPublishDocuments(EX_AYAM, calc, keys)).toBe(false);
    const all = [
      ...keys,
      ...MAIN_ITEM_KEYS,
      'item:santan',
      'item:kunyit',
      'item:paket-bumbu-nasi-kuning',
      'item:box-biasa',
    ];
    const calc2 = calculateOrder({ ...input, confirmedKeys: all });
    expect(calc2.unconfirmedItemIds).toEqual([]);
    expect(canPublishDocuments(EX_AYAM, calc2, all)).toBe(true);
  });

  it('menu tanpa resep dan nota buram ikut jadi flag', () => {
    const ex = {
      ...EX_AYAM,
      matchedRecipeId: null,
      ocrReceiptItems: [
        { rawName: 'cabe', unitPrice: 50000, unit: 'kg' as const, confidence: 'LOW' as const, isBlurry: true },
      ],
    };
    const flags = collectReviewFlags(ex, calculateOrder(baseInput()));
    const keys = flags.map((f) => f.key);
    expect(keys).toContain('recipe');
    expect(keys).toContain('ocr:0');
    expect(unresolvedFlags(flags, ['recipe', 'ocr:0', 'field:deliveryDate'])).toHaveLength(3);
    expect(
      unresolvedFlags(flags, ['recipe', 'ocr:0', 'field:deliveryDate', ...MAIN_ITEM_KEYS]),
    ).toHaveLength(0);
  });
});
