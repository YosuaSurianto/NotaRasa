import type { BaseUnit, UnitType } from '../../types/notarasa';
import { formatDecimal } from './format';
import { round2, roundHalfAwayFromZero } from './rounding';

/**
 * Normalisasi satuan (SCRUM-9). Semua satuan dikonversi ke satuan dasar:
 * gram, ml, pcs, paket.
 *
 * Konversi: 1 kg = 1000 gram, 1 ons = 100 gram, 1 liter = 1000 ml.
 * Skala takaran: requiredQty = quantityPerBase / basePortions * orderQty,
 * dibulatkan maksimal 2 desimal (setengah ke atas).
 *
 * Perkalian selalu dilakukan SEBELUM pembagian dan biaya dihitung dari satuan dasar,
 * sehingga input bilangan bulat tidak terkena selisih floating point
 * (contoh: 300 g x Rp36.000 per kg = 300 * 36000 / 1000 = 10.800 tepat).
 */

/** Satu unit setara berapa satuan dasar: kg dan liter = 1000, ons = 100, sisanya 1. */
export function unitFactor(unit: UnitType): number {
  switch (unit) {
    case 'kg':
    case 'liter':
      return 1000;
    case 'ons':
      return 100;
    default:
      return 1;
  }
}

export function baseUnitOf(unit: UnitType): BaseUnit {
  switch (unit) {
    case 'kg':
    case 'ons':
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

/** Dua satuan boleh dikonversi hanya jika satuan dasarnya sama (kg, ons, gram ya, kg dan pcs tidak). */
export function isSameFamily(a: UnitType, b: UnitType): boolean {
  return baseUnitOf(a) === baseUnitOf(b);
}

// Fungsi pembulatan ada di rounding.ts (tanpa dependensi). Diekspor ulang agar impor lama tetap jalan.
export { round2, roundHalfAwayFromZero };

/** 0,5 kg menjadi 500 gram, 2 ons menjadi 200 gram. Maksimal 2 desimal. */
export function toBaseQty(qty: number, unit: UnitType): number {
  return round2(qty * unitFactor(unit));
}

/**
 * Skala takaran resep ke jumlah pesanan, dalam satuan dasar, maksimal 2 desimal.
 * Dikalikan dulu baru dibagi. Paket boleh pecahan (75 box = 1,5 paket) agar biaya proporsional.
 */
export function scaleToOrder(
  quantityPerBase: number,
  unit: UnitType,
  basePortions: number,
  orderQty: number,
): number {
  if (!Number.isFinite(basePortions) || basePortions <= 0) return 0;
  return round2((toBaseQty(quantityPerBase, unit) * orderQty) / basePortions);
}

/**
 * Biaya untuk baseQty (satuan dasar) pada harga per satu priceUnit, dibulatkan ke rupiah
 * terdekat. Contoh: 300 gram pada Rp36.000/kg = 300 * 36000 / 1000 = 10.800.
 */
export function costForBaseQty(baseQty: number, pricePerUnit: number, priceUnit: UnitType): number {
  return roundHalfAwayFromZero((baseQty * pricePerUnit) / unitFactor(priceUnit));
}

/**
 * Tampilan jumlah. Naik ke kg atau liter bila >= 1000, maksimal 2 desimal. Kenaikan diputuskan
 * SETELAH pembulatan, jadi 999,995 g tampil "1 kg" (bukan "1000 g").
 */
export function formatBaseQty(baseQty: number, baseUnit: BaseUnit): string {
  const rounded = round2(baseQty);
  switch (baseUnit) {
    case 'gram':
      return rounded >= 1000 ? `${formatDecimal(baseQty / 1000)} kg` : `${formatDecimal(rounded)} g`;
    case 'ml':
      return rounded >= 1000 ? `${formatDecimal(baseQty / 1000)} liter` : `${formatDecimal(rounded)} ml`;
    case 'pcs':
      return `${formatDecimal(rounded)} pcs`;
    case 'paket':
      return `${formatDecimal(rounded)} paket`;
  }
}
