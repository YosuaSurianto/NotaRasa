import type {
  ApprovedOrder,
  BaseUnit,
  PriceLayer,
  ShoppingLineItem,
  UnitType,
} from '../../types/notarasa';
import { buildShoppingList, formatDateId, STALL_LABEL, type ShoppingGroup } from './docFormatter';
import { formatRupiah } from './format';
import { formatBaseQty, round2, unitFactor } from './unitConverter';
import { isRealDate } from './validation';

/**
 * Rekap Belanja Gabungan: menjumlahkan bahan lintas pesanan pada tanggal kirim yang sama.
 * Semua jumlah sudah dalam satuan dasar (gram, ml, pcs, paket), jadi 500 g + 0,5 kg
 * menjadi satu baris "1 kg" tanpa duplikat.
 */

export interface AggregatedShoppingLine extends ShoppingLineItem {
  /** Uang yang perlu dibawa untuk baris ini (hanya bagian yang tidak ada di rumah). */
  cashSubtotal: number;
  /** Pesanan yang menyumbang ke baris ini. */
  orderIds: string[];
}

export interface AggregatedShopping {
  deliveryDate: string;
  orderIds: string[];
  lines: AggregatedShoppingLine[];
  groups: ShoppingGroup[];
  /** Total modal bahan semua pesanan. */
  totalHppBahan: number;
  /** Total uang belanja pasar semua pesanan. */
  totalMarketCashNeeded: number;
}

export type BatchCheck = { ok: true; deliveryDate: string } | { ok: false; reason: string };

/** Bisa digabung bila ada 2+ pesanan berbeda dan semuanya tanggal kirim sama. */
export function canBatch(orders: ApprovedOrder[]): BatchCheck {
  if (orders.length < 2) return { ok: false, reason: 'Pilih minimal 2 pesanan.' };
  if (new Set(orders.map((o) => o.orderId)).size !== orders.length) {
    return { ok: false, reason: 'Pesanan yang sama dipilih dua kali, belanjanya akan terhitung ganda.' };
  }
  const dates = new Set(orders.map((o) => o.extraction.deliveryDate.value));
  // Tanggal kosong atau tidak nyata bukan "tanggal yang sama": belanja tidak bisa digabung tanpa jadwal pasti
  if ([...dates].some((d) => !isRealDate(d))) {
    return { ok: false, reason: 'Tanggal kirim pesanan belum diisi atau tidak valid, belum bisa digabung.' };
  }
  if (dates.size > 1) {
    return { ok: false, reason: 'Tanggal kirim pesanan harus sama untuk digabung.' };
  }
  return { ok: true, deliveryDate: [...dates][0] };
}

const LAYER_RANK: Record<PriceLayer, number> = { PORTAL_RESMI: 0, NOTA_UMKM: 1, ESTIMASI: 2 };

/** Nama bahan tanpa keterangan dalam kurung milik satu resep. */
function baseName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || name;
}

export function aggregateShopping(orders: ApprovedOrder[]): AggregatedShopping {
  const check = canBatch(orders);
  if (!check.ok) throw new Error(check.reason);

  const byKey = new Map<string, AggregatedShoppingLine>();
  const stockAll = new Map<string, boolean>();
  const labels = new Map<string, Set<string>>();
  const priceUnits = new Map<string, UnitType>();

  for (const order of orders) {
    for (const it of order.shoppingItems) {
      const key = `${it.ingredientId}|${it.baseUnit}`;
      const cash = it.alreadyInStock ? 0 : it.subtotal;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, { ...it, cashSubtotal: cash, orderIds: [order.orderId] });
        stockAll.set(key, it.alreadyInStock);
        labels.set(key, new Set([it.sourceLabel]));
        priceUnits.set(key, it.priceUnit);
        continue;
      }
      existing.normalizedBaseQty = round2(existing.normalizedBaseQty + it.normalizedBaseQty);
      // Nama berbeda antar resep (contoh "Telur ayam (dadar iris)" dan "Telur ayam"): pakai nama dasar tanpa keterangan resep
      if (existing.name !== it.name) existing.name = baseName(existing.name);
      existing.subtotal += it.subtotal;
      existing.cashSubtotal += cash;
      existing.orderIds.push(order.orderId);
      existing.needsConfirmation = existing.needsConfirmation || it.needsConfirmation;
      if (LAYER_RANK[it.priceLayer] > LAYER_RANK[existing.priceLayer]) existing.priceLayer = it.priceLayer;
      stockAll.set(key, (stockAll.get(key) ?? false) && it.alreadyInStock);
      labels.get(key)?.add(it.sourceLabel);
    }
  }

  const lines = [...byKey.entries()].map(([key, line]) => {
    const priceUnit = priceUnits.get(key) ?? line.priceUnit;
    const baseUnit: BaseUnit = line.baseUnit;
    return {
      ...line,
      baseUnit,
      priceUnit,
      displayQty: formatBaseQty(line.normalizedBaseQty, baseUnit),
      // Harga rata-rata tertimbang per satu priceUnit
      unitPrice:
        line.normalizedBaseQty > 0
          ? Math.round((line.subtotal * unitFactor(priceUnit)) / line.normalizedBaseQty)
          : line.unitPrice,
      sourceLabel: [...(labels.get(key) ?? [])].join(' + '),
      alreadyInStock: stockAll.get(key) ?? false,
    };
  });

  const doc = buildShoppingList(lines);

  return {
    deliveryDate: check.deliveryDate,
    orderIds: orders.map((o) => o.orderId),
    lines,
    groups: doc.groups.map((g) => ({
      ...g,
      // Uang belanja per lapak memakai cashSubtotal agregat (stok rumah per pesanan bisa berbeda)
      cashSubtotal: g.items.reduce((s, it) => s + ((it as AggregatedShoppingLine).cashSubtotal ?? 0), 0),
    })),
    totalHppBahan: lines.reduce((s, l) => s + l.subtotal, 0),
    totalMarketCashNeeded: lines.reduce((s, l) => s + l.cashSubtotal, 0),
  };
}

/**
 * Teks WhatsApp rekap belanja gabungan: satu daftar per lapak untuk semua pesanan di tanggal yang sama.
 * Baris yang sebagian stoknya ada di rumah diberi tanda sendiri, karena uang belanjanya lebih kecil dari modalnya.
 */
export function aggregatedToWhatsApp(agg: AggregatedShopping): string {
  const lines: string[] = [
    '*REKAP BELANJA GABUNGAN*',
    `Kirim: ${formatDateId(agg.deliveryDate)}`,
    `Pesanan: ${agg.orderIds.join(', ')}`,
  ];
  for (const g of agg.groups) {
    lines.push('', `*${STALL_LABEL[g.stall]}*`);
    for (const it of g.items as AggregatedShoppingLine[]) {
      const stock =
        it.cashSubtotal === 0 ? ' (sudah ada di rumah)' : it.cashSubtotal < it.subtotal ? ' (sebagian ada di rumah)' : '';
      const flag = it.needsConfirmation ? ' [perlu dicek]' : '';
      lines.push(`[ ] ${it.name} ${it.displayQty}: ${formatRupiah(it.subtotal)}${stock}${flag}`);
    }
  }
  lines.push('', `Uang belanja pasar: *${formatRupiah(agg.totalMarketCashNeeded)}*`);
  lines.push(`Modal bahan (HPP): ${formatRupiah(agg.totalHppBahan)}`);
  return lines.join('\n');
}
