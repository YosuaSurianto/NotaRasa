import { describe, expect, it } from 'vitest';
import { formatDecimal, formatPercent, formatRupiah } from './format';
import {
  baseUnitOf,
  costForBaseQty,
  formatBaseQty,
  isSameFamily,
  scaleToOrder,
  toBaseQty,
} from './unitConverter';

describe('unitConverter', () => {
  it('kg dan liter ke satuan dasar, bulat', () => {
    expect(toBaseQty(0.3, 'kg')).toBe(300);
    expect(toBaseQty(0.25, 'kg')).toBe(250);
    expect(toBaseQty(1.5, 'liter')).toBe(1500);
    expect(toBaseQty(50, 'pcs')).toBe(50);
    expect(baseUnitOf('kg')).toBe('gram');
    expect(baseUnitOf('ml')).toBe('ml');
  });

  it('skala takaran: (quantityPerBase / basePortions) * orderQty', () => {
    expect(scaleToOrder(6, 'kg', 50, 50)).toBe(6000);
    expect(scaleToOrder(6, 'kg', 50, 75)).toBe(9000);
    expect(scaleToOrder(0.3, 'kg', 50, 50)).toBe(300);
    expect(scaleToOrder(50, 'pcs', 50, 75)).toBe(75);
    expect(scaleToOrder(1, 'paket', 50, 25)).toBe(0.5);
    expect(scaleToOrder(1, 'paket', 50, 75)).toBe(1.5);
    expect(scaleToOrder(0.5, 'paket', 50, 50)).toBe(0.5);
  });

  it('biaya tanpa selisih floating point', () => {
    expect(costForBaseQty(300, 36000, 'kg')).toBe(10800);
    expect(costForBaseQty(250, 65000, 'kg')).toBe(16250);
    expect(costForBaseQty(6000, 34000, 'kg')).toBe(204000);
    expect(costForBaseQty(50, 1500, 'pcs')).toBe(75000);
  });

  it('kg dan gram sekeluarga, kg dan pcs tidak', () => {
    expect(isSameFamily('kg', 'gram')).toBe(true);
    expect(isSameFamily('liter', 'ml')).toBe(true);
    expect(isSameFamily('kg', 'pcs')).toBe(false);
    expect(isSameFamily('paket', 'pcs')).toBe(false);
  });

  it('tampilan naik ke kg atau liter bila >= 1000, maks 2 desimal', () => {
    expect(formatBaseQty(6000, 'gram')).toBe('6 kg');
    expect(formatBaseQty(1500, 'gram')).toBe('1,5 kg');
    expect(formatBaseQty(1250, 'gram')).toBe('1,25 kg');
    expect(formatBaseQty(1000, 'gram')).toBe('1 kg');
    expect(formatBaseQty(500, 'gram')).toBe('500 g');
    expect(formatBaseQty(2500, 'ml')).toBe('2,5 liter');
    expect(formatBaseQty(500, 'ml')).toBe('500 ml');
    expect(formatBaseQty(50, 'pcs')).toBe('50 pcs');
    expect(formatBaseQty(1.5, 'paket')).toBe('1,5 paket');
  });
});

describe('format', () => {
  it('rupiah titik ribuan', () => {
    expect(formatRupiah(485050)).toBe('Rp485.050');
    expect(formatRupiah(900000)).toBe('Rp900.000');
    expect(formatRupiah(500)).toBe('Rp500');
    expect(formatRupiah(0)).toBe('Rp0');
    expect(formatRupiah(-1000)).toBe('-Rp1.000');
    expect(formatRupiah(1234567)).toBe('Rp1.234.567');
  });

  it('persen dan desimal koma', () => {
    expect(formatPercent(46.11)).toBe('46,1%');
    expect(formatPercent(54.44)).toBe('54,4%');
    expect(formatPercent(23.883)).toBe('23,9%');
    expect(formatDecimal(0.5)).toBe('0,5');
    expect(formatDecimal(6)).toBe('6');
  });
});
