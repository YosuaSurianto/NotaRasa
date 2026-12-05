import type { BaseUnit, UnitType } from '../../types/notarasa';
import { formatDecimal } from './format';

/**
 * Normalisasi satuan. Semua hitungan berjalan di satuan dasar bilangan bulat
 * (gram, ml, pcs, paket) supaya tidak ada selisih floating point.
 * Contoh yang sengaja dihindari: 0.3 * 36000 di floating point.
 */

/** Satu unit setara berapa satuan dasar: kg dan liter = 1000, sisanya 1. */
export function unitFactor(unit: UnitType): number {
  return unit === 'kg' || unit === 'liter' ? 1000 : 1;
}

export function baseUnitOf(unit: UnitType): BaseUnit {
  switch (unit) {
    case 'kg':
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

/** Dua satuan boleh dikonversi hanya jika satuan dasarnya sama (kg dan gram ya, kg dan pcs tidak). */
export function isSameFamily(a: UnitType, b: UnitType): boolean {
  return baseUnitOf(a) === baseUnitOf(b);
}

/**
 * 0,5 kg menjadi 500 gram. Hanya hasil konversi kg dan liter yang dibulatkan ke
 * bilangan bulat. pcs dan paket dibiarkan (paket boleh pecahan, contoh 0,5 paket).
 */
export function toBaseQty(qty: number, unit: UnitType): number {
  const factor = unitFactor(unit);
  const v = qty * factor;
  return factor === 1 ? v : Math.round(v);
}

/**
 * Skala takaran resep ke jumlah pesanan:
 * requiredQty = (quantityPerBase / basePortions) * orderQty.
 * Dikalikan dulu baru dibagi. gram, ml, dan pcs dibulatkan ke bilangan bulat,
 * paket dibulatkan ke 2 desimal supaya biaya tetap proporsional (75 box = 1,5 paket).
 */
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

/**
 * Biaya untuk baseQty (satuan dasar) pada harga per satu priceUnit.
 * Contoh: 300 gram pada Rp36.000/kg = 300 * 36000 / 1000 = 10.800.
 */
export function costForBaseQty(baseQty: number, pricePerUnit: number, priceUnit: UnitType): number {
  return Math.round((baseQty * pricePerUnit) / unitFactor(priceUnit));
}

/** Tampilan jumlah. Naik ke kg atau liter bila >= 1000, maksimal 2 desimal. */
export function formatBaseQty(baseQty: number, baseUnit: BaseUnit): string {
  switch (baseUnit) {
    case 'gram':
      return baseQty >= 1000 ? `${formatDecimal(baseQty / 1000)} kg` : `${formatDecimal(baseQty)} g`;
    case 'ml':
      return baseQty >= 1000 ? `${formatDecimal(baseQty / 1000)} liter` : `${formatDecimal(baseQty)} ml`;
    case 'pcs':
      return `${formatDecimal(baseQty)} pcs`;
    case 'paket':
      return `${formatDecimal(baseQty)} paket`;
  }
}
