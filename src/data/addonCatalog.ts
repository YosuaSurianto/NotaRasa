import type { AddonCatalogEntry, PackagingOption, PackagingType } from '../types/notarasa';

/**
 * Katalog add-on dan pilihan kemasan yang dikenali kode.
 * AI hanya mengekstrak NAMA dan KUTIPAN. Harga add-on selalu diambil dari sini
 * (guardrail PRD: AI dilarang menghitung uang). Add-on yang tidak ada di katalog
 * harus ditampilkan kuning dan harganya diisi pemilik.
 */

export const ADDON_CATALOG: readonly AddonCatalogEntry[] = [
  {
    id: 'lalapan',
    name: 'Lalapan',
    stall: 'SAYUR_CABAI',
    keywords: ['lalap'],
    // Tetap Rp25.000 per pesanan, bukan per box (SCRUM-8)
    costType: 'PER_ORDER',
    unitCost: 25000,
    // Tidak ada sumber harga resmi: ESTIMASI, kuning sampai dicentang pemilik
    priceLayer: 'ESTIMASI',
    sourceLabel: 'Estimasi tim (belum ada sumber)',
  },
];

/** Kemasan: engine menukar bahan kemasan resep (box-biasa) sesuai tipe yang disepakati. */
export const PACKAGING_OPTIONS: Readonly<Record<PackagingType, PackagingOption>> = {
  BIASA: { type: 'BIASA', ingredientId: 'box-biasa', label: 'Box mika biasa' },
  PREMIUM: { type: 'PREMIUM', ingredientId: 'box-premium', label: 'Box kraft premium' },
};

/** Cocokkan nama add-on dari AI ke katalog. Huruf besar kecil tidak dibedakan. */
export function findAddon(name: string): AddonCatalogEntry | undefined {
  const lower = name.toLowerCase();
  return ADDON_CATALOG.find((a) => a.keywords.some((k) => lower.includes(k)));
}
