import { describe, expect, it } from 'vitest';
import type { ApprovedOrder, ShoppingLineItem } from '../../types/notarasa';
import { aggregateShopping, canBatch } from './batchAggregator';
import { AYAM, EX_AYAM, EX_SNACK, NASI_KUNING, makeApproved } from './test-fixtures';

function berasItem(baseQty: number, overrides: Partial<ShoppingLineItem> = {}): ShoppingLineItem {
  return {
    ingredientId: 'beras',
    name: 'Beras',
    stall: 'SEMBAKO',
    normalizedBaseQty: baseQty,
    baseUnit: 'gram',
    displayQty: '',
    unitPrice: 14000,
    priceUnit: 'kg',
    subtotal: Math.round((baseQty * 14000) / 1000),
    priceLayer: 'PORTAL_RESMI',
    sourceLabel: 'Prawirotaman (2 Des 2026)',
    needsConfirmation: false,
    alreadyInStock: false,
    ...overrides,
  };
}

function stubOrder(orderId: string, items: ShoppingLineItem[], date = '2026-12-12'): ApprovedOrder {
  const base = makeApproved();
  return {
    ...base,
    orderId,
    extraction: { ...base.extraction, deliveryDate: { ...base.extraction.deliveryDate, value: date } },
    shoppingItems: items,
  };
}

describe('Rekap Belanja Gabungan (QA #8)', () => {
  it('500 g + 0,5 kg menjadi 1 baris "1 kg" tanpa duplikat', () => {
    const a = stubOrder('NR-261205-01', [berasItem(500)]);
    const b = stubOrder('NR-261205-02', [berasItem(500)]);
    const r = aggregateShopping([a, b]);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].normalizedBaseQty).toBe(1000);
    expect(r.lines[0].displayQty).toBe('1 kg');
    expect(r.lines[0].subtotal).toBe(14000);
    expect(r.lines[0].orderIds).toEqual(['NR-261205-01', 'NR-261205-02']);
  });

  it('dua pesanan nyata, resep beda, tanggal sama: beras 5 kg + 4 kg = 9 kg', () => {
    const a = makeApproved(EX_AYAM, AYAM);
    const b = makeApproved(
      { ...EX_AYAM, quantity: { ...EX_AYAM.quantity, value: 50 }, packagingType: { ...EX_AYAM.packagingType, value: 'BIASA' }, addons: [] },
      NASI_KUNING,
      { sellPricePerBox: 20000 },
      'NR-261205-02',
    );
    const r = aggregateShopping([a, b]);
    const beras = r.lines.find((l) => l.ingredientId === 'beras');
    expect(beras?.normalizedBaseQty).toBe(9000);
    expect(beras?.displayQty).toBe('9 kg');
    expect(beras?.subtotal).toBe(126000);
    expect(r.lines.filter((l) => l.ingredientId === 'beras')).toHaveLength(1);
    expect(r.totalHppBahan).toBe(a.totalHppBahan + b.totalHppBahan);
    expect(r.totalMarketCashNeeded).toBe(a.totalHppBahan + b.totalHppBahan);
    expect(r.orderIds).toHaveLength(2);
  });

  it('uang belanja memperhitungkan stok rumah per pesanan', () => {
    const a = stubOrder('A', [berasItem(5000, { alreadyInStock: true })]);
    const b = stubOrder('B', [berasItem(4000)]);
    const r = aggregateShopping([a, b]);
    const line = r.lines[0];
    expect(line.subtotal).toBe(126000);
    expect(line.cashSubtotal).toBe(56000);
    expect(line.alreadyInStock).toBe(false);
    expect(r.totalHppBahan).toBe(126000);
    expect(r.totalMarketCashNeeded).toBe(56000);
    expect(r.groups.find((g) => g.stall === 'SEMBAKO')?.cashSubtotal).toBe(56000);
  });

  it('layer terburuk menang dan label sumber digabung', () => {
    const a = stubOrder('A', [berasItem(1000)]);
    const b = stubOrder('B', [
      berasItem(1000, { priceLayer: 'ESTIMASI', needsConfirmation: true, sourceLabel: 'Estimasi tim (belum ada di portal)' }),
    ]);
    const line = aggregateShopping([a, b]).lines[0];
    expect(line.priceLayer).toBe('ESTIMASI');
    expect(line.needsConfirmation).toBe(true);
    expect(line.sourceLabel).toBe('Prawirotaman (2 Des 2026) + Estimasi tim (belum ada di portal)');
  });

  it('syarat gabung: minimal 2 pesanan dan tanggal kirim sama', () => {
    const a = makeApproved(EX_AYAM, AYAM);
    expect(canBatch([a]).ok).toBe(false);
    const a2 = makeApproved(EX_AYAM, AYAM, {}, 'NR-261205-02');
    expect(canBatch([a, a2])).toEqual({ ok: true, deliveryDate: '2026-12-12' });
    const snack = makeApproved(EX_SNACK, AYAM, {}, 'NR-261205-03');
    const check = canBatch([a, snack]);
    expect(check.ok).toBe(false);
    expect(() => aggregateShopping([a, snack])).toThrow(/Tanggal kirim/);
  });
});
