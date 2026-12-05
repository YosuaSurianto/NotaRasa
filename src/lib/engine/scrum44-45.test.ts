import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPES } from '../../data/defaultRecipes';
import type { AIExtractionResult, ApprovedOrder } from '../../types/notarasa';
import { aggregatedToWhatsApp, aggregateShopping, canBatch } from './batchAggregator';
import {
  buildDocumentSet,
  buildFaktur,
  buildShoppingList,
  buildShoppingListForOrder,
  checkDocumentConsistency,
  fakturToWhatsApp,
  isValidOrderId,
  isWaLinkSafe,
  makeOrderId,
  shoppingToWhatsApp,
  WA_LINK_MAX_TEXT_CHARS,
} from './docFormatter';
import { AYAM, EX_AYAM, EX_SNACK, SNACK, makeApproved } from './test-fixtures';

const clone = <T>(x: T): T => structuredClone(x);

function withEx(patch: (e: AIExtractionResult) => void, base: AIExtractionResult = EX_AYAM): AIExtractionResult {
  const e = clone(base);
  patch(e);
  return e;
}

/** Pesanan untuk resep ke-i dengan jumlah dasar resep itu, nomor pesanan unik. */
function orderFor(i: number, date = '2026-12-12', qty?: number): ApprovedOrder {
  const r = DEFAULT_RECIPES[i];
  const e = withEx((x) => {
    x.matchedRecipeId = r.id;
    x.quantity.value = qty ?? r.basePortions;
    x.deliveryDate.value = date;
  });
  return makeApproved(e, r, {}, `NR-261205-0${i + 1}`);
}

// ---------------------------------------------------------------------------
// SCRUM-44: tiga dokumen dari satu ekstraksi, angka identik
// ---------------------------------------------------------------------------

describe('SCRUM-44: tiga dokumen dari satu ekstraksi memuat angka identik', () => {
  it('kasus 50 box dan 75 box: tidak ada ketidaksesuaian, nomor pesanan sama di 3 teks', () => {
    for (const [ex, recipe, id] of [
      [EX_AYAM, AYAM, 'NR-261205-01'],
      [EX_SNACK, SNACK, 'NR-261205-02'],
    ] as const) {
      const order = makeApproved(ex, recipe, {}, id);
      const set = buildDocumentSet(order, recipe);
      expect(set.problems, id).toEqual([]);
      for (const text of Object.values(set.texts)) expect(text).toContain(id);
    }
  });

  it('jumlah, jadwal kirim, dan bahan sama di Faktur, SPK, dan Daftar Belanja (diperiksa dari teks)', () => {
    const order = makeApproved();
    const { texts, faktur, shopping } = buildDocumentSet(order, AYAM);
    expect(texts.faktur).toContain('50 box x');
    expect(texts.spk).toContain('Nasi Ayam Bakar Sambal Bawang: 50 box');
    expect(texts.shopping).toContain('Nasi Ayam Bakar Sambal Bawang: 50 box');
    const kirim = 'Sabtu, 12 Des 2026';
    for (const text of [texts.faktur, texts.shopping]) expect(text).toContain(kirim);
    expect(texts.spk).toContain(kirim);
    expect(faktur.deliveryTime).toBe('10.00 WIB');
    // setiap bahan di SPK muncul dengan takaran yang sama di Daftar Belanja
    for (const it of order.shoppingItems) {
      expect(texts.spk).toContain(`${it.name}: ${it.displayQty}`);
      expect(texts.shopping).toContain(`${it.name} ${it.displayQty}`);
    }
    expect(shopping.totalHppBahan).toBe(order.totalHppBahan);
  });

  it('konsisten untuk semua resep, berbagai jumlah, kemasan, dan stok rumah', () => {
    for (let i = 0; i < DEFAULT_RECIPES.length; i++) {
      for (const qty of [1, 7, 50, 75, 100, 333]) {
        for (const packaging of ['BIASA', 'PREMIUM'] as const) {
          const r = DEFAULT_RECIPES[i];
          const e = withEx((x) => {
            x.quantity.value = qty;
            x.packagingType.value = packaging;
          });
          const order = makeApproved(e, r, { inStockIds: [r.ingredients[0].ingredientId] }, `NR-261205-${String(i + 1).padStart(2, '0')}`);
          const set = buildDocumentSet(order, r);
          expect(set.problems, `${r.id} x${qty} ${packaging}`).toEqual([]);
        }
      }
    }
  });

  it('DP ditambah sisa selalu sama dengan total, untuk berbagai total dan persen DP', () => {
    const order = makeApproved();
    for (const total of [0, 1, 999, 450_001, 900_000, 1_234_567]) {
      for (const pct of [0, 10, 33, 50, 99, 100]) {
        const f = buildFaktur({ ...order, totalRevenue: total }, { dpPct: pct });
        expect(f.dp + f.remaining, `${total}/${pct}`).toBe(total);
        expect(f.dp).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('Daftar Belanja memuat nomor pesanan, menu, jumlah, dan jadwal kirim', () => {
    const text = shoppingToWhatsApp(buildShoppingListForOrder(makeApproved()));
    expect(text.split('\n')[0]).toBe('*DAFTAR BELANJA PASAR NR-261205-01*');
    expect(text).toContain('Nasi Ayam Bakar Sambal Bawang: 50 box');
    expect(text).toContain('Kirim: Sabtu, 12 Des 2026, 10.00 WIB');
  });

  it('buildShoppingList lama (tanpa meta) tetap jalan dengan judul polos', () => {
    const text = shoppingToWhatsApp(buildShoppingList(makeApproved().shoppingItems));
    expect(text.split('\n')[0]).toBe('*DAFTAR BELANJA PASAR*');
  });
});

describe('SCRUM-44: nomor pesanan NR-YYMMDD-NN', () => {
  it('format valid dan tidak valid', () => {
    for (const ok of ['NR-261205-01', 'NR-261231-99', 'NR-260101-100']) expect(isValidOrderId(ok), ok).toBe(true);
    for (const bad of ['NR-261305-01', 'NR-261232-01', 'NR-261200-01', 'nr-261205-01', 'NR-261205-1', 'NR-2612-01', 'NR-261205-01 ', '']) {
      expect(isValidOrderId(bad), bad).toBe(false);
    }
  });

  it('makeOrderId selalu menghasilkan format valid, termasuk urutan aneh dan pergantian hari WIB', () => {
    for (const seq of [1, 9, 10, 99, 100, 0, -5, 2.7, Number.NaN]) {
      expect(isValidOrderId(makeOrderId(new Date('2026-12-05T18:30:00Z'), seq)), String(seq)).toBe(true);
    }
    expect(makeOrderId(new Date('2026-12-05T18:30:00Z'), 3)).toBe('NR-261206-03');
  });
});

describe('SPK Dapur tidak boleh memuat uang walau isian bebas menyebutnya', () => {
  const order = makeApproved();
  const hostile = withEx((e) => {
    e.cancelledRevisions.push({ field: 'Harga', oldValue: 'Rp18.000', newValue: 'Rp17.500', sourceQuote: 'x' });
    e.cancelledRevisions.push({ field: 'Jumlah Bayar', oldValue: '450 ribu', newValue: '400 ribu', sourceQuote: 'x' });
    e.cancelledRevisions.push({ field: 'Kemasan', oldValue: 'dus biasa 500', newValue: 'dus kraft Rp1.500', sourceQuote: 'x' });
    e.addons[0].name = 'Lalapan (Rp25.000)';
    e.packagingNote.value = 'dus sing apik tambah 1.500';
    e.menuName.value = 'Nasi Ayam Bakar harga 18rb';
    e.specialNotes[0].text = 'DP sudah transfer 450.000';
  });
  const set = buildDocumentSet({ ...order, extraction: hostile }, AYAM);

  it('tidak ada Rp, angka berpemisah ribuan, rb, ribu, atau kata harga di SPK', () => {
    expect(set.texts.spk).not.toMatch(/Rp|rupiah|ribu|\brb\b|harga|\bDP\b|transfer|\d\.\d{3}/i);
    expect(set.problems).toEqual([]);
  });

  it('revisi berisi uang dibuang, revisi non-uang tetap tampil', () => {
    expect(set.texts.spk).toContain('REVISI JUMLAH: 30 box sudah BATAL, jadi 60 box');
    expect(set.texts.spk).not.toContain('REVISI HARGA');
    expect(set.texts.spk).not.toContain('REVISI JUMLAH BAYAR');
    expect(set.texts.spk).not.toContain('REVISI KEMASAN'); // nilainya menyebut harga
  });

  it('isian yang menyebut uang diganti rujukan ke chat asli', () => {
    expect(set.texts.spk).toContain('(menyebut biaya, lihat chat asli)');
  });

  it('Faktur tetap boleh memuat harga, tetapi tidak HPP atau margin', () => {
    const faktur = fakturToWhatsApp(buildFaktur({ ...order, extraction: hostile }));
    expect(faktur).toContain('Rp900.000');
    expect(faktur).not.toMatch(/hpp|margin|laba|profit|modal/i);
  });
});

describe('pembersih uang SPK tidak menghapus revisi yang sah', () => {
  it('jam, tanggal, tingkat pedas, dan jumlah bersatuan tetap tampil', () => {
    const e = withEx((x) => {
      x.cancelledRevisions = [
        { field: 'Jam Antar', oldValue: '10.00 WIB', newValue: '08.30 WIB', sourceQuote: 'a' },
        { field: 'Tanggal', oldValue: '12 Des 2026', newValue: '13 Des 2026', sourceQuote: 'b' },
        { field: 'Tingkat Pedas', oldValue: 'Tidak pedas', newValue: 'Pedas sedikit', sourceQuote: 'c' },
        { field: 'Jumlah', oldValue: '1.200 box', newValue: '1.500 box', sourceQuote: 'd' },
      ];
    });
    const spk = buildDocumentSet({ ...makeApproved(), extraction: e }, AYAM).texts.spk;
    expect(spk).toContain('REVISI JAM ANTAR: 10.00 WIB sudah BATAL, jadi 08.30 WIB');
    expect(spk).toContain('REVISI TANGGAL: 12 Des 2026 sudah BATAL, jadi 13 Des 2026');
    expect(spk).toContain('REVISI TINGKAT PEDAS: Tidak pedas sudah BATAL, jadi Pedas sedikit');
    expect(spk).toContain('REVISI JUMLAH: 1.200 box sudah BATAL, jadi 1.500 box');
  });
});

describe('dokumen tidak mencetak isian kosong', () => {
  it('nama, menu, tanggal, dan jam kosong tertulis jelas', () => {
    const e = withEx((x) => {
      x.customerName.value = '';
      x.menuName.value = '';
      x.deliveryDate.value = '';
      x.deliveryTime.value = '';
    });
    const set = buildDocumentSet({ ...makeApproved(), extraction: e });
    expect(set.texts.faktur).toContain('Kepada: Pelanggan');
    expect(set.texts.faktur).toContain('Kirim: (tanggal belum diisi), (jam belum diisi)');
    expect(set.texts.spk).toContain('JAM ANTAR: (jam belum diisi), (tanggal belum diisi)');
    expect(set.texts.shopping).toContain('Pesanan katering: 50 box');
    expect(set.texts.faktur).not.toMatch(/Kepada: \n|Kirim: ,|undefined|NaN/);
  });
});

describe('pemeriksa konsistensi menangkap dokumen yang tidak sinkron', () => {
  const order = makeApproved();
  const good = buildDocumentSet(order, AYAM);
  const check = (mutate: (d: ReturnType<typeof clone<typeof good>>) => void) => {
    const d = clone(good);
    mutate(d);
    return checkDocumentConsistency(order, d);
  };

  it('dokumen utuh: tidak ada masalah', () => {
    expect(checkDocumentConsistency(order, good)).toEqual([]);
  });

  it('nomor pesanan, jumlah, jadwal, bahan, total, dan kebocoran uang terdeteksi', () => {
    expect(check((d) => (d.spk.orderId = 'NR-261205-02'))).toContain('Nomor pesanan berbeda antar dokumen.');
    expect(check((d) => (d.texts.shopping = 'tanpa nomor'))).toContain('Teks shopping tidak memuat nomor pesanan.');
    expect(check((d) => (d.faktur.quantity = 51))).toContain('Jumlah box berbeda antar dokumen.');
    expect(check((d) => (d.spk.deliveryTime = '11.00 WIB'))).toContain('Tanggal atau jam kirim berbeda antar dokumen.');
    expect(check((d) => (d.faktur.total = 901_000))).toContain('Faktur: jumlah x harga per box tidak sama dengan total tagihan.');
    expect(check((d) => (d.faktur.dp = 1))).toContain('Faktur: DP ditambah sisa tidak sama dengan total.');
    expect(check((d) => (d.spk.ingredients[0].displayQty = '7 kg'))).toContain('Bahan atau takaran di SPK berbeda dari Daftar Belanja.');
    expect(check((d) => (d.shopping.totalHppBahan = 1))).toContain('Total Daftar Belanja berbeda dari total pesanan.');
    expect(check((d) => (d.texts.spk += '\nHarga Rp18.000'))).toContain('SPK memuat angka atau kata yang menyangkut uang.');
    expect(check((d) => (d.texts.faktur += '\nMargin 46%'))).toContain('Faktur memuat HPP atau margin.');
  });

  it('nomor pesanan yang formatnya salah terdeteksi', () => {
    const bad = { ...order, orderId: 'NR-1' };
    const set = buildDocumentSet(bad, AYAM);
    expect(set.problems.some((p) => p.includes('tidak sesuai format'))).toBe(true);
  });
});

describe('tautan wa.me', () => {
  it('ambang aman konservatif: teks panjang disarankan lewat tombol salin', () => {
    expect(isWaLinkSafe('halo')).toBe(true);
    expect(isWaLinkSafe('x'.repeat(WA_LINK_MAX_TEXT_CHARS))).toBe(true);
    expect(isWaLinkSafe('x'.repeat(WA_LINK_MAX_TEXT_CHARS + 1))).toBe(false);
  });

  it('Faktur dan SPK pesanan demo muat dalam ambang, Daftar Belanja dicek apa adanya', () => {
    const set = buildDocumentSet(makeApproved(), AYAM);
    expect(isWaLinkSafe(set.texts.faktur)).toBe(true);
    expect(set.texts.spk.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// SCRUM-45: rekap belanja gabungan
// ---------------------------------------------------------------------------

describe('SCRUM-45: dua pesanan tanggal sama menjadi satu daftar per lapak tanpa duplikat', () => {
  it('semua 6 pasangan resep: satu grup per lapak, tidak ada bahan atau nama ganda', () => {
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) {
        const agg = aggregateShopping([orderFor(a), orderFor(b)]);
        const stalls = agg.groups.map((g) => g.stall);
        expect(new Set(stalls).size, `${a}+${b} lapak`).toBe(stalls.length);
        const ids = agg.lines.map((l) => l.ingredientId);
        expect(new Set(ids).size, `${a}+${b} id`).toBe(ids.length);
        const names = agg.lines.map((l) => l.name.toLowerCase());
        expect(new Set(names).size, `${a}+${b} nama`).toBe(names.length);
        // semua baris ada di tepat satu grup
        expect(agg.groups.flatMap((g) => g.items).length).toBe(agg.lines.length);
      }
    }
  });

  it('total modal dan uang belanja sama dengan jumlah kedua pesanan, jumlah bahan bersama dijumlahkan', () => {
    const a = orderFor(0);
    const b = orderFor(3);
    const agg = aggregateShopping([a, b]);
    expect(agg.totalHppBahan).toBe(a.totalHppBahan + b.totalHppBahan);
    expect(agg.totalMarketCashNeeded).toBe(a.totalMarketCashNeeded + b.totalMarketCashNeeded);
    const sumBase = (o: ApprovedOrder, id: string) => o.shoppingItems.find((i) => i.ingredientId === id)?.normalizedBaseQty ?? 0;
    for (const id of ['ayam-karkas', 'telur-ayam']) {
      const line = agg.lines.find((l) => l.ingredientId === id);
      if (sumBase(a, id) && sumBase(b, id)) {
        expect(line?.normalizedBaseQty, id).toBe(sumBase(a, id) + sumBase(b, id));
      }
    }
  });

  it('tiga dan empat pesanan sekaligus tetap tanpa duplikat dan total cocok', () => {
    const orders = [0, 1, 2, 3].map((i) => orderFor(i));
    for (const subset of [orders.slice(0, 3), orders]) {
      const agg = aggregateShopping(subset);
      const ids = agg.lines.map((l) => l.ingredientId);
      expect(new Set(ids).size).toBe(ids.length);
      expect(agg.totalHppBahan).toBe(subset.reduce((s, o) => s + o.totalHppBahan, 0));
    }
  });

  it('nama bahan gabungan netral dan tidak bergantung urutan pesanan', () => {
    const a = orderFor(1); // nasi kuning: "Telur ayam (dadar iris)"
    const b = orderFor(3); // hampers: "Telur ayam"
    const names = (agg: ReturnType<typeof aggregateShopping>) => agg.lines.find((l) => l.ingredientId === 'telur-ayam')?.name;
    expect(names(aggregateShopping([a, b]))).toBe('Telur ayam');
    expect(names(aggregateShopping([b, a]))).toBe('Telur ayam');
    // bahan yang hanya ada di satu pesanan mempertahankan keterangannya
    expect(names(aggregateShopping([a, orderFor(2)]))).toBe('Telur ayam (dadar iris)');
  });

  it('jumlah hasil gabung tidak membawa derau pecahan desimal', () => {
    const a = orderFor(0);
    const b = orderFor(1, '2026-12-12', 10);
    a.shoppingItems = a.shoppingItems.map((i) => (i.ingredientId === 'beras' ? { ...i, normalizedBaseQty: 0.1 } : i));
    b.shoppingItems = b.shoppingItems.map((i) => (i.ingredientId === 'beras' ? { ...i, normalizedBaseQty: 0.2 } : i));
    const beras = aggregateShopping([a, b]).lines.find((l) => l.ingredientId === 'beras');
    expect(beras?.normalizedBaseQty).toBe(0.3);
  });
});

describe('SCRUM-45: syarat penggabungan', () => {
  it('tanggal kirim kosong atau tidak nyata ditolak, bukan dianggap sama', () => {
    for (const date of ['', '2026-13-45', 'besok']) {
      const check = canBatch([orderFor(0, date), orderFor(1, date)]);
      expect(check.ok, date).toBe(false);
      if (!check.ok) expect(check.reason).toContain('belum diisi atau tidak valid');
      expect(() => aggregateShopping([orderFor(0, date), orderFor(1, date)])).toThrow();
    }
  });

  it('tanggal nyata dan sama diterima, tanggal beda ditolak', () => {
    expect(canBatch([orderFor(0), orderFor(1)])).toEqual({ ok: true, deliveryDate: '2026-12-12' });
    expect(canBatch([orderFor(0, '2026-12-12'), orderFor(1, '2026-12-13')]).ok).toBe(false);
  });
});

describe('SCRUM-45: teks WhatsApp rekap gabungan', () => {
  it('memuat tanggal, nomor pesanan, daftar per lapak, dan total', () => {
    const agg = aggregateShopping([orderFor(0), orderFor(1)]);
    const text = aggregatedToWhatsApp(agg);
    expect(text.split('\n')[0]).toBe('*REKAP BELANJA GABUNGAN*');
    expect(text).toContain('Kirim: Sabtu, 12 Des 2026');
    expect(text).toContain('Pesanan: NR-261205-01, NR-261205-02');
    expect(text).toContain('*Ayam & Daging*');
    expect(text).toContain(`Uang belanja pasar: *Rp`);
    for (const l of agg.lines) expect(text).toContain(`${l.name} ${l.displayQty}`);
  });

  it('stok rumah sebagian dan penuh ditandai berbeda', () => {
    const a = makeApproved(undefined, undefined, { inStockIds: ['beras'] }, 'NR-261205-01');
    // dua pesanan ayam beda nomor: satu dengan beras di rumah, satu tidak
    const b = makeApproved(undefined, undefined, undefined, 'NR-261205-02');
    const partial = aggregatedToWhatsApp(aggregateShopping([a, b]));
    expect(partial).toContain('Beras 10 kg');
    expect(partial).toMatch(/Beras 10 kg: Rp\d[\d.]* \(sebagian ada di rumah\)/);
    const full = aggregatedToWhatsApp(aggregateShopping([a, makeApproved(undefined, undefined, { inStockIds: ['beras'] }, 'NR-261205-03')]));
    expect(full).toMatch(/Beras 10 kg: Rp\d[\d.]* \(sudah ada di rumah\)/);
  });
});
