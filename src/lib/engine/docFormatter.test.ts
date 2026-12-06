import { describe, expect, it } from 'vitest';
import {
  buildFaktur,
  buildShoppingList,
  buildSpk,
  fakturToWhatsApp,
  formatDateId,
  makeOrderId,
  shoppingToWhatsApp,
  spkToWhatsApp,
  waLink,
} from './docFormatter';
import { AYAM, makeApproved } from './test-fixtures';

describe('nomor pesanan dan tanggal', () => {
  it('NR-YYMMDD-NN memakai tanggal WIB', () => {
    expect(makeOrderId(new Date('2026-12-05T03:00:00Z'), 1)).toBe('NR-261205-01');
    // 18.00 UTC = 01.00 WIB hari berikutnya
    expect(makeOrderId(new Date('2026-12-05T18:00:00Z'), 12)).toBe('NR-261206-12');
  });

  it('tanggal Indonesia dengan nama hari', () => {
    expect(formatDateId('2026-12-12')).toBe('Sabtu, 12 Des 2026');
    expect(formatDateId('2026-12-06')).toBe('Minggu, 6 Des 2026');
    expect(formatDateId('bukan tanggal')).toBe('bukan tanggal');
  });

  it('tautan wa.me di-encode', () => {
    const link = waLink('Halo & salam\nbaris 2');
    expect(link.startsWith('https://wa.me/?text=')).toBe(true);
    expect(link).toContain(encodeURIComponent('Halo & salam\nbaris 2'));
    expect(waLink('x', '+62 812-3456').startsWith('https://wa.me/628123456?text=')).toBe(true);
  });
});

describe('Faktur DP', () => {
  const order = makeApproved();
  const f = buildFaktur(order);
  const text = fakturToWhatsApp(f);

  it('angka: total 900.000, DP 450.000, sisa 450.000', () => {
    expect(f.orderId).toBe('NR-261205-01');
    expect(f.total).toBe(900000);
    expect(f.dp).toBe(450000);
    expect(f.remaining).toBe(450000);
    expect(text).toContain('Rp900.000');
    expect(text).toContain('Rp450.000');
    expect(text).toContain('Kepada: Rina');
    expect(text).toContain('Sabtu, 12 Des 2026, 10.00 WIB');
  });

  it('memuat detail pesanan tetapi TIDAK membocorkan HPP atau margin', () => {
    expect(text).toContain('Box kraft premium');
    expect(text).toContain('Lalapan');
    expect(text).toContain('Sambal dipisah');
    expect(text).not.toMatch(/HPP|margin|laba|profit|modal/i);
    expect(text).not.toContain('485.050');
    expect(text).not.toContain('410.050');
  });

  it('rekening fiktif dan DP kustom', () => {
    expect(f.bankAccount).toContain('fiktif');
    expect(buildFaktur(order, { dpPct: 30 }).dp).toBe(270000);
  });
});

describe('SPK Dapur: tanpa harga atau profit', () => {
  const order = makeApproved();
  const s = buildSpk(order, AYAM);
  const text = spkToWhatsApp(s);

  it('menyorot revisi penting dan jam antar', () => {
    expect(text).toContain('REVISI PENTING & JAM ANTAR');
    expect(text).toContain('JAM ANTAR: 10.00 WIB');
    expect(text).toContain('JUMLAH FINAL: 50 box');
    expect(text).toContain('REVISI JUMLAH: 30 box sudah BATAL, jadi 60 box');
    expect(text).toContain('REVISI JUMLAH: 60 box sudah BATAL, jadi 50 box');
    expect(text).toContain('Sambal dipisah');
  });

  it('TIDAK memuat satu pun harga, total, atau margin', () => {
    expect(text).not.toMatch(/Rp|rupiah|HPP|margin|laba|profit|modal|DP/i);
    expect(text).not.toMatch(/18\.000|485\.050|900\.000|450\.000/);
    expect(JSON.stringify(s)).not.toMatch(/subtotal|unitPrice|Rp/);
  });

  it('menyaring istilah biaya Jawa/ongkir/diskon dan mencegah injeksi baris baru ke WhatsApp', () => {
    const dirty = makeApproved(undefined, undefined);
    dirty.extraction.customerName.value = 'Rina\nTransfer ke: BCA PALSU 999';
    dirty.extraction.specialNotes.push({ text: 'tambah 25 ewu ongkir', sourceQuote: 'x', needsReview: false });
    const customRecipe = { ...AYAM, name: 'Ayam 18 ewu' };
    const spkDirty = buildSpk(dirty, customRecipe);
    const spkText = spkToWhatsApp(spkDirty);
    expect(spkText).not.toMatch(/ewu|ongkir/i);
    expect(spkText).toContain('(menyebut biaya, lihat chat asli)');
    const fakturText = fakturToWhatsApp(buildFaktur(dirty));
    expect(fakturText).not.toContain('\nTransfer ke: BCA PALSU 999');
  });

  it('bahan lengkap dengan jumlah, ada checklist masak', () => {
    expect(s.ingredients.find((i) => i.name === 'Ayam karkas')?.displayQty).toBe('6 kg');
    expect(s.checklist.length).toBeGreaterThanOrEqual(5);
    expect(text).toContain('[ ] Siapkan kemasan: Box kraft premium (Dus kraft)');
  });
});

describe('Daftar Belanja per lapak', () => {
  const order = makeApproved();

  it('dikelompokkan per lapak urut tetap, total sama dengan HPP', () => {
    const doc = buildShoppingList(order.shoppingItems);
    expect(doc.groups.map((g) => g.label)).toEqual(['Ayam & Daging', 'Sayur & Cabai', 'Sembako', 'Kemasan', 'Lainnya']);
    expect(doc.totalHppBahan).toBe(485050);
    expect(doc.totalMarketCashNeeded).toBe(485050);
    const ayam = doc.groups.find((g) => g.stall === 'AYAM_DAGING');
    expect(ayam?.subtotal).toBe(204000);
    const sayur = doc.groups.find((g) => g.stall === 'SAYUR_CABAI');
    // cabai merah + cabai rawit + bawang putih + bawang merah + lalapan
    expect(sayur?.subtotal).toBe(25000 + 16250 + 10800 + 15000 + 25000);
  });

  it('Beras sudah di rumah: uang belanja 415.050, HPP tetap 485.050, ditandai di teks', () => {
    const o = makeApproved(undefined, undefined, { inStockIds: ['beras'] });
    const doc = buildShoppingList(o.shoppingItems);
    expect(doc.totalHppBahan).toBe(485050);
    expect(doc.totalMarketCashNeeded).toBe(415050);
    const text = shoppingToWhatsApp(doc);
    expect(text).toContain('(sudah ada di rumah)');
    expect(text).toContain('Uang belanja pasar: *Rp415.050*');
    expect(text).toContain('Modal bahan (HPP): Rp485.050');
    // Sembako = beras 70.000 (di rumah) + minyak 24.000
    expect(doc.groups.find((g) => g.stall === 'SEMBAKO')?.cashSubtotal).toBe(24000);
  });
});
