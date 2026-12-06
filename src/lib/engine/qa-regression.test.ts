import { describe, expect, it } from 'vitest';
import { ADDON_CATALOG } from '../../data/addonCatalog';
import type { Addon, OcrReceiptItem, Recipe } from '../../types/notarasa';
import { aggregateShopping, canBatch } from './batchAggregator';
import { buildFaktur, buildSpk, fakturToWhatsApp, formatDateId, makeOrderId, spkToWhatsApp } from './docFormatter';
import { formatBaseQty, round2 } from './unitConverter';
import { formatRupiah } from './format';
import {
  calculateDownPayment,
  calculateOrder,
  canPublishDocuments,
  collectReviewFlags,
  compareBeforeAfter,
  inputFromExtraction,
  selectUsableReceiptItems,
  unresolvedFlags,
} from './hppCalculator';
import { parseDeliveryTimeInput, validateDeliveryTime } from '../dateTimeParser';
import { generateNextOrderId } from '../storage';
import { AYAM, EX_AYAM, makeApproved, mustRecipe } from './test-fixtures';

/**
 * Regresi dari QA independen (11.12). Tiap test menggambarkan perilaku yang BENAR.
 * Ditulis dulu sebelum perbaikan untuk membuktikan bug benar-benar ada.
 */

const MAIN_KEYS = ['item:addon-lalapan', 'item:box-premium', 'item:paket-bumbu-gas'];
const ALL_FIELD_KEYS = ['field:deliveryDate'];
const input = () => inputFromExtraction(EX_AYAM, AYAM);

describe('QA #1: gerbang manusia memeriksa nilai, bukan hanya flag AI', () => {
  it('nilai kosong atau tidak valid dengan needsReview false tetap mengunci terbit', () => {
    const bad = {
      ...EX_AYAM,
      customerName: { value: '', sourceQuote: 'x', needsReview: false },
      quantity: { value: 0, sourceQuote: 'x', needsReview: false },
      deliveryDate: { value: '', sourceQuote: 'x', needsReview: false },
      deliveryTime: { value: 'asdf', sourceQuote: 'x', needsReview: false },
    };
    const calc = calculateOrder(input());
    const all = [...MAIN_KEYS, ...ALL_FIELD_KEYS, 'field:customerName', 'field:quantity', 'field:deliveryTime'];
    expect(canPublishDocuments(bad, calc, all)).toBe(false);
  });

  it('flag nilai tidak valid bersifat blocking: dicentang pun tidak membuka', () => {
    const bad = { ...EX_AYAM, deliveryTime: { value: 'asdf', sourceQuote: 'x', needsReview: false } };
    const flags = collectReviewFlags(bad, calculateOrder(input()));
    const f = flags.find((x) => x.key === 'field:deliveryTime');
    expect(f?.blocking).toBe(true);
    expect(unresolvedFlags(flags, ['field:deliveryTime']).some((x) => x.key === 'field:deliveryTime')).toBe(true);
  });

  it('jumlah pecahan dianggap tidak valid', () => {
    const bad = { ...EX_AYAM, quantity: { value: 7.5, sourceQuote: 'x', needsReview: false } };
    const flags = collectReviewFlags(bad, calculateOrder({ ...input(), quantity: 7.5 }));
    expect(flags.find((x) => x.key === 'field:quantity')?.blocking).toBe(true);
  });
});

describe('QA #2: Faktur dan SPK mengikuti angka hitung', () => {
  const order = makeApproved(EX_AYAM, AYAM, { quantity: 60, sellPricePerBox: 19500, packagingType: 'BIASA', addons: [] });

  it('ApprovedOrder membawa jumlah dan kemasan dari hasil hitung', () => {
    expect(order.quantity).toBe(60);
    expect(order.packagingType).toBe('BIASA');
  });

  it('Faktur: 60 box x Rp19.500 = Rp1.170.000, kemasan biasa', () => {
    const f = buildFaktur(order);
    expect(f.quantity).toBe(60);
    expect(f.total).toBe(1170000);
    const text = fakturToWhatsApp(f);
    expect(text).toContain('60 box x Rp19.500 = Rp1.170.000');
    expect(text).toContain('Box mika biasa');
    expect(text).not.toContain('Box kraft premium');
  });

  it('SPK: jumlah final dan bahan sama-sama untuk 60 box', () => {
    const text = spkToWhatsApp(buildSpk(order, AYAM));
    expect(text).toContain('JUMLAH FINAL: 60 box');
    expect(text).toContain('Ayam karkas: 7,2 kg');
  });
});

describe('QA #3: angka tidak valid dibersihkan di semua jalur', () => {
  const finiteAll = (c: ReturnType<typeof calculateOrder>) =>
    Object.values(c).every((v) => typeof v !== 'number' || Number.isFinite(v));

  it('harga pemilik NaN, Infinity, 0, atau negatif diabaikan dan jatuh ke harga portal', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -34000]) {
      const c = calculateOrder({ ...input(), ownerPrices: { 'ayam-karkas': { pricePerUnit: bad, unit: 'kg' } } });
      expect(finiteAll(c), String(bad)).toBe(true);
      expect(c.totalHppBahan, String(bad)).toBe(485050);
    }
  });

  it('pengali harga NaN, 0, atau negatif dianggap 1', () => {
    for (const bad of [Number.NaN, 0, -2]) {
      const c = calculateOrder({ ...input(), priceMultipliers: { 'ayam-karkas': bad } });
      expect(finiteAll(c), String(bad)).toBe(true);
      expect(c.totalHppBahan, String(bad)).toBe(485050);
    }
  });

  it('target margin NaN memakai default, di atas 100 dibatasi', () => {
    expect(calculateOrder({ ...input(), targetMarginPct: Number.NaN }).targetMarginPct).toBe(50);
    const c = calculateOrder({ ...input(), targetMarginPct: 150 });
    expect(Number.isFinite(c.recommendedSellPricePerBox)).toBe(true);
    expect(c.targetMarginPct).toBeLessThan(100);
  });

  it('basePortions 0, negatif, atau NaN mengunci terbit dan tidak pernah berstatus aman diam-diam', () => {
    for (const bp of [0, -50, Number.NaN]) {
      const recipe: Recipe = { ...AYAM, basePortions: bp };
      const calc = calculateOrder(inputFromExtraction(EX_AYAM, recipe));
      expect(finiteAll(calc), String(bp)).toBe(true);
      expect(canPublishDocuments(EX_AYAM, calc, [...MAIN_KEYS, ...ALL_FIELD_KEYS]), String(bp)).toBe(false);
    }
  });

  it('resep tanpa bahan mengunci terbit', () => {
    const empty: Recipe = { ...AYAM, ingredients: [] };
    const calc = calculateOrder(inputFromExtraction(EX_AYAM, empty));
    expect(canPublishDocuments(EX_AYAM, calc, [...MAIN_KEYS, ...ALL_FIELD_KEYS])).toBe(false);
  });

  it('DP: persen NaN memakai 50, di atas 100 dibatasi 100, negatif 0', () => {
    expect(calculateDownPayment(1000, Number.NaN)).toEqual({ dp: 500, remaining: 500 });
    expect(calculateDownPayment(1000, 150)).toEqual({ dp: 1000, remaining: 0 });
    expect(calculateDownPayment(1000, -10)).toEqual({ dp: 0, remaining: 1000 });
  });
});

describe('QA #4: nota belanja', () => {
  const receipt = (over: Partial<OcrReceiptItem>): OcrReceiptItem => ({
    rawName: 'ayam',
    matchedIngredientId: 'ayam-karkas',
    unitPrice: 36000,
    unit: 'kg',
    confidence: 'HIGH',
    isBlurry: false,
    ...over,
  });

  it('nota harus dikonfirmasi pemilik untuk dipakai, termasuk yang jelas', () => {
    const items = [receipt({})];
    expect(selectUsableReceiptItems(items)).toEqual([]);
    expect(selectUsableReceiptItems(items, ['ocr:0'])).toEqual(items);
  });

  it('nota dengan harga 0, negatif, atau NaN tidak pernah dipakai', () => {
    for (const bad of [0, -1000, Number.NaN]) {
      const c = calculateOrder({ ...input(), confirmedReceiptItems: [receipt({ unitPrice: bad })] });
      expect(c.totalHppBahan, String(bad)).toBe(485050);
    }
    expect(selectUsableReceiptItems([receipt({ unitPrice: 0 })], ['ocr:0'])).toEqual([]);
  });

  it('dua nota untuk bahan yang sama: yang terakhir menang', () => {
    const c = calculateOrder({
      ...input(),
      confirmedReceiptItems: [receipt({ unitPrice: 30000 }), receipt({ unitPrice: 50000 })],
    });
    expect(c.shoppingItems.find((i) => i.ingredientId === 'ayam-karkas')?.unitPrice).toBe(50000);
  });
});

describe('QA #5: add-on duplikat tidak ditagih dua kali', () => {
  const a = (name: string, over: Partial<Addon> = {}): Addon => ({
    name,
    costType: 'PER_BOX',
    estimatedUnitCost: 0,
    sourceQuote: 'q',
    ...over,
  });
  const lalapanLines = (addons: Addon[]) =>
    calculateOrder({ ...input(), addons }).shoppingItems.filter((i) => i.ingredientId.startsWith('addon-lalapan'));

  it('Lalapan dua kali menjadi satu baris', () => {
    expect(lalapanLines([a('Lalapan'), a('Lalapan')])).toHaveLength(1);
    expect(calculateOrder({ ...input(), addons: [a('Lalapan'), a('Lalapan')] }).totalHppBahan).toBe(485050);
  });

  it('Lalapan dan "lalapan segar" menjadi satu baris', () => {
    expect(lalapanLines([a('Lalapan'), a('lalapan segar')])).toHaveLength(1);
  });

  it('add-on tidak dikenal dengan spasi atau huruf beda dianggap sama', () => {
    const c = calculateOrder({
      ...inputFromExtraction(EX_AYAM, AYAM, { packagingType: 'BIASA' }),
      addons: [a('Kerupuk', { estimatedUnitCost: 1000 }), a('kerupuk ', { estimatedUnitCost: 1000 })],
    });
    expect(c.shoppingItems.filter((i) => i.name.toLowerCase().trim() === 'kerupuk')).toHaveLength(1);
  });

  it('canBatch menolak orderId yang sama dua kali', () => {
    const o = makeApproved();
    expect(canBatch([o, o]).ok).toBe(false);
    expect(() => aggregateShopping([o, o])).toThrow();
  });
});

describe('QA #9, #10, #13: kemasan, pembulatan add-on, bahan tanpa harga', () => {
  it('kemasan PREMIUM untuk resep yang tidak bisa menukar kemasan memberi flag', () => {
    const hampers = mustRecipe('hampers-kue-kering-brownies-nataru');
    const calc = calculateOrder(inputFromExtraction(EX_AYAM, hampers, { packagingType: 'PREMIUM', addons: [] }));
    const flags = collectReviewFlags(EX_AYAM, calc);
    expect(flags.some((f) => f.key === 'packaging')).toBe(true);
  });

  it('subtotal add-on dibulatkan ke rupiah untuk jumlah pecahan', () => {
    const addons: Addon[] = [{ name: 'Kerupuk', costType: 'PER_BOX', estimatedUnitCost: 1001, sourceQuote: 'k' }];
    const c = calculateOrder({ ...input(), quantity: 7.5, addons });
    for (const it of c.shoppingItems) expect(Number.isInteger(it.subtotal), it.ingredientId).toBe(true);
    expect(Number.isInteger(c.totalHppBahan)).toBe(true);
  });

  it('bahan tanpa harga mengunci terbit sampai harga diisi, mengisi harga membukanya', () => {
    const recipe: Recipe = {
      ...AYAM,
      ingredients: [...AYAM.ingredients, { ingredientId: 'bahan-baru', name: 'Bahan Baru', quantityPerBase: 1, unit: 'kg', stall: 'LAINNYA' }],
    };
    const base = inputFromExtraction(EX_AYAM, recipe);
    const keys = [...MAIN_KEYS, ...ALL_FIELD_KEYS, 'item:bahan-baru'];
    const calc = calculateOrder({ ...base, confirmedKeys: keys });
    // dicentang tanpa harga: tetap terkunci
    expect(canPublishDocuments(EX_AYAM, calc, keys)).toBe(false);
    const filled = calculateOrder({ ...base, confirmedKeys: keys, ownerPrices: { 'bahan-baru': { pricePerUnit: 10000, unit: 'kg' } } });
    expect(canPublishDocuments(EX_AYAM, filled, keys)).toBe(true);
  });

  it('harga pemilik beda keluarga satuan tidak diabaikan diam-diam: item jadi kuning', () => {
    const c = calculateOrder({ ...input(), ownerPrices: { 'ayam-karkas': { pricePerUnit: 99999, unit: 'pcs' } } });
    const ayam = c.shoppingItems.find((i) => i.ingredientId === 'ayam-karkas');
    expect(ayam?.needsConfirmation).toBe(true);
    expect(ayam?.sourceLabel).toMatch(/diabaikan/);
  });

  it('harga add-on di chat yang beda dari katalog memberi tanda, bukan diabaikan diam-diam', () => {
    const addons: Addon[] = [{ name: 'Lalapan', costType: 'PER_ORDER', estimatedUnitCost: 30000, sourceQuote: 'x' }];
    const c = calculateOrder({ ...input(), addons });
    const lal = c.shoppingItems.find((i) => i.ingredientId === 'addon-lalapan');
    // katalog tetap berwenang atas harga, tetapi selisih dengan chat dicantumkan di label agar terlihat
    expect(lal?.unitPrice).toBe(ADDON_CATALOG[0].unitCost);
    expect(lal?.sourceLabel).toMatch(/Rp30000/);
    expect(lal?.sourceLabel).toMatch(/katalog Rp25000/);
    expect(lal?.needsConfirmation).toBe(true);
  });

  it('baseline tidak valid menghasilkan before null', () => {
    for (const q of [0, -3, Number.NaN]) {
      const r = compareBeforeAfter(input(), { quantity: q, packagingType: 'BIASA', hadAddons: false });
      expect(r.before, String(q)).toBeNull();
      expect(r.deltaGrossMarginPts, String(q)).toBe(0);
    }
  });
});

describe('QA #11, #12, #13: pembulatan dan format', () => {
  /** Referensi pembulatan desimal EKSAK memakai bilangan bulat: x = n / 1000. */
  function refRound2(thousandths: number): number {
    // thousandths adalah x dikali 1000, bulat. Setengah ke atas pada sen.
    return Math.floor((thousandths + 5) / 10) / 100;
  }

  it('round2 benar pada semua kasus x.xx5 sampai 3000 (QA menemukan 6% meleset)', () => {
    let wrong = 0;
    for (let t = 5; t <= 3_000_000; t += 10) {
      if (round2(t / 1000) !== refRound2(t)) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('skala resep kustom yang memicu bug: 1 pcs per 40 porsi untuk 87 porsi = 2,18', () => {
    // 87/40 = 2,175 tepat
    expect(round2(87 / 40)).toBe(2.18);
    expect(round2(2.135)).toBe(2.14);
    expect(round2(4.015)).toBe(4.02);
  });

  it('formatBaseQty: 1005 g tampil 1,01 kg dan 999,995 g naik ke 1 kg', () => {
    expect(formatBaseQty(1005, 'gram')).toBe('1,01 kg');
    expect(formatBaseQty(999.995, 'gram')).toBe('1 kg');
    expect(formatBaseQty(999.994, 'gram')).toBe('999,99 g');
  });

  it('formatRupiah simetris untuk negatif dan aman untuk NaN', () => {
    expect(formatRupiah(-1.5)).toBe('-Rp2');
    expect(formatRupiah(Number.NaN)).toBe('Rp0');
    expect(formatRupiah(Number.POSITIVE_INFINITY)).toBe('Rp0');
  });

  it('formatDateId menolak tanggal tidak nyata, makeOrderId memperbaiki urutan tidak valid', () => {
    expect(formatDateId('2026-13-01')).toBe('2026-13-01');
    expect(formatDateId('2026-02-30')).toBe('2026-02-30');
    expect(makeOrderId(new Date('2026-12-05T03:00:00Z'), -1)).toBe('NR-261205-01');
    expect(makeOrderId(new Date('2026-12-05T03:00:00Z'), 2.7)).toBe('NR-261205-02');
    expect(makeOrderId(new Date('2026-12-05T03:00:00Z'), Number.NaN)).toBe('NR-261205-01');
  });

  it('SPK tidak membocorkan harga dari catatan bebas', () => {
    const ex = {
      ...EX_AYAM,
      specialNotes: [{ text: 'harga Rp15.000 per box, DP 30%', sourceQuote: 'x', needsReview: false }],
    };
    const text = spkToWhatsApp(buildSpk(makeApproved(ex, AYAM), AYAM));
    expect(text).not.toMatch(/Rp\s?15|15\.000|DP 30/i);
  });

  it('validasi jam menolak WITA/WIT dan generateNextOrderId konsisten dengan kalender WIB', () => {
    expect(parseDeliveryTimeInput('09.00 WIB')).toBe('09.00 WIB');
    expect(parseDeliveryTimeInput('09.00 WITA')).toBeNull();
    expect(validateDeliveryTime('09.00 WITA').ok).toBe(false);
    // 18:30 UTC = 01:30 WIB hari berikutnya (2026-12-06)
    expect(generateNextOrderId(new Date('2026-12-05T18:30:00Z'), [])).toBe('NR-261206-01');
  });
});
