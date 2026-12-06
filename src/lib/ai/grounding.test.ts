import { describe, expect, it } from 'vitest';
import type { AIExtractionResult } from '../../types/notarasa';
import { applyGuards, normalizeText, numberWordsToDigits, type GroundingContext } from './grounding';
import { EXAMPLE2_CHAT, EXAMPLE2_OUTPUT, EXAMPLE_CHAT, EXAMPLE_OUTPUT, EXAMPLE_TODAY_ISO, FEWSHOT_EXAMPLES } from './prompts';

const IDS = ['nasi-kuning-tumpeng-mini', 'nasi-ayam-bakar-sambal-bawang', 'hampers-kue-kering-brownies-nataru'];
const ctx = (over: Partial<GroundingContext> = {}): GroundingContext => ({
  chatText: EXAMPLE_CHAT,
  hasChatMedia: false,
  recipeIds: IDS,
  todayIso: EXAMPLE_TODAY_ISO,
  ...over,
});
const clone = (): AIExtractionResult => structuredClone(EXAMPLE_OUTPUT);
const withField = <K extends 'quantity' | 'deliveryDate' | 'deliveryTime' | 'customerName' | 'packagingType' | 'packagingNote' | 'agreedUnitPrice'>(
  key: K,
  field: AIExtractionResult[K],
): AIExtractionResult => ({ ...clone(), [key]: field });

describe('penjaga: keluaran yang benar', () => {
  it('kedua contoh few-shot lolos tanpa diubah sedikit pun', () => {
    for (const e of FEWSHOT_EXAMPLES) {
      expect(applyGuards(e.output, ctx({ chatText: e.chat, todayIso: e.todayIso }))).toEqual(e.output);
    }
  });

  it('tidak mengubah objek masukan', () => {
    const input = clone();
    input.quantity.sourceQuote = 'kutipan ngarang';
    const snapshot = structuredClone(input);
    applyGuards(input, ctx());
    expect(input).toEqual(snapshot);
  });
});

describe('penjaga: kutipan', () => {
  it('kutipan yang tidak ada di chat ditandai', () => {
    const out = applyGuards(withField('quantity', { value: 100, sourceQuote: 'satus box ngarang', needsReview: false }), ctx());
    expect(out.quantity.needsReview).toBe(true);
    expect(out.quantity.reviewReason).toBe('Kutipan tidak ditemukan di chat.');
  });

  it('dengan screenshot atau voice note kutipan tidak dibandingkan dengan teks, tetapi foto nota saja tidak menghapus verifikasi (QA #7)', () => {
    const d = withField('customerName', { value: 'Andi', sourceQuote: 'nama saya budi', needsReview: false });
    expect(applyGuards(d, ctx({ hasChatMedia: true })).customerName.needsReview).toBe(false);
    // hasChatMedia false = hanya foto nota atau tanpa lampiran: kutipan palsu tertangkap
    expect(applyGuards(d, ctx({ hasChatMedia: false })).customerName.needsReview).toBe(true);
  });

  it('chat kosong tanpa lampiran chat: kutipan apa pun tidak bisa benar (QA #7)', () => {
    const out = applyGuards(clone(), ctx({ chatText: '   ' }));
    expect(out.quantity.needsReview).toBe(true);
    expect(out.deliveryTime.needsReview).toBe(true);
  });

  it('perbandingan toleran terhadap huruf besar, spasi, ZWSP, LRM, NFD, dan kutip lengkung', () => {
    const chat = `‎[08.15] Pak Andi: Eh sidane satus box, dikirim maju jam 7 esuk. Ora ngerti’e`;
    const d = withField('quantity', { value: 100, sourceQuote: 'SIDANE   satus  box', needsReview: false });
    expect(applyGuards(d, ctx({ chatText: chat })).quantity.needsReview).toBe(false);
    // NFD (huruf dasar + aksen terpisah) vs NFC
    const nfd = 'sèket'.normalize('NFD');
    expect(normalizeText(nfd)).toBe(normalizeText('sèket'));
    expect(normalizeText('Ora ngerti’e')).toBe("ora ngerti'e");
    expect(normalizeText('a​b‎c')).toBe('abc');
  });

  it('ejaan harus sama: seratus bukan satus', () => {
    const d = withField('quantity', { value: 100, sourceQuote: 'sidane seratus box', needsReview: false });
    expect(applyGuards(d, ctx()).quantity.needsReview).toBe(true);
  });

  it('kutipan satu huruf terlalu pendek', () => {
    const d = withField('quantity', { value: 100, sourceQuote: 'a', needsReview: false });
    expect(applyGuards(d, ctx()).quantity.reviewReason).toMatch(/terlalu pendek/);
  });

  it('nilai tanpa kutipan dianggap tebakan', () => {
    const out = applyGuards(withField('customerName', { value: 'Andi', sourceQuote: '', needsReview: false }), ctx());
    expect(out.customerName.needsReview).toBe(true);
    expect(out.customerName.reviewReason).toMatch(/Tidak ada kutipan/);
  });

  it('field kosong tanpa kutipan wajib dicek, kecuali catatan kemasan', () => {
    const d: AIExtractionResult = {
      ...clone(),
      deliveryTime: { value: '', sourceQuote: '', needsReview: false },
      packagingNote: { value: '', sourceQuote: '', needsReview: false },
    };
    const out = applyGuards(d, ctx());
    expect(out.deliveryTime.needsReview).toBe(true);
    expect(out.packagingNote.needsReview).toBe(false);
  });

  it('nilai kosong padahal ada kutipan valid ditandai (QA #7)', () => {
    const out = applyGuards(withField('deliveryTime', { value: '', sourceQuote: 'dikirim maju jam 7 esuk', needsReview: false }), ctx());
    expect(out.deliveryTime.needsReview).toBe(true);
  });

  it('alasan dari AI dipertahankan dan tanda tidak pernah dihapus', () => {
    const d = withField('deliveryDate', { value: '2026-12-09', sourceQuote: 'Rabu', needsReview: true, reviewReason: 'alasan AI' });
    expect(applyGuards(d, ctx()).deliveryDate.reviewReason).toBe('alasan AI');
  });
});

describe('penjaga: jumlah dan harga', () => {
  it('kutipan harus memuat angka jumlah: digit atau kata bilangan Jawa dan Indonesia', () => {
    const noNumber = withField('quantity', { value: 75, sourceQuote: 'pesan nasi kuning tumpeng mini', needsReview: false });
    expect(applyGuards(noNumber, ctx({ chatText: 'pesan nasi kuning tumpeng mini 75 box' })).quantity.reviewReason).toMatch(/angka jumlah/);
    const word = (q: string, v: number, chat: string) =>
      applyGuards(
        { ...withField('quantity', { value: v, sourceQuote: q, needsReview: false }), cancelledRevisions: [] },
        ctx({ chatText: chat }),
      ).quantity.needsReview;
    expect(word('seket box', 50, 'seket box')).toBe(false);
    expect(word('sewidak box', 60, 'sewidak box')).toBe(false);
    expect(word('swidak box', 60, 'swidak box')).toBe(false);
    expect(word('selawe box', 25, 'selawe box')).toBe(false);
    expect(word('pitung puluh box', 70, 'pitung puluh box')).toBe(false);
    expect(word('lima puluh box', 50, 'lima puluh box')).toBe(false);
    expect(word('seket box', 60, 'seket box')).toBe(true);
    // kutipan satu huruf untuk jumlah 999
    expect(word('a', 999, 'a b c')).toBe(true);
  });

  it('jumlah pecahan, nol, negatif, NaN, dan terlalu besar ditandai', () => {
    for (const q of [7.5, 0.5, 33.3, 0, -3, Number.NaN, 1e9, 1e15, 10001]) {
      const out = applyGuards(withField('quantity', { value: q, sourceQuote: 'sidane satus box', needsReview: false }), ctx());
      expect(out.quantity.needsReview, String(q)).toBe(true);
    }
    const ok = applyGuards(withField('quantity', { value: 100, sourceQuote: 'sidane satus box', needsReview: false }), ctx());
    expect(ok.quantity.needsReview).toBe(false);
  });

  it('harga tidak masuk akal atau tidak ada di kutipan ditandai, 18rb dan 18.000 benar', () => {
    const chat = 'Harga Rp18.000 per box atau 18rb saja, bukan 18 rupiah';
    const price = (v: number, q: string) =>
      applyGuards(withField('agreedUnitPrice', { value: v, sourceQuote: q, needsReview: false }), ctx({ chatText: chat })).agreedUnitPrice.needsReview;
    expect(price(18000, 'Rp18.000 per box')).toBe(false);
    expect(price(18000, '18rb saja')).toBe(false);
    expect(price(18, '18 rupiah')).toBe(true); // salah baca 18rb
    expect(price(18000.5, 'Rp18.000 per box')).toBe(true);
    expect(price(-18000, 'Rp18.000 per box')).toBe(true);
    expect(price(20000, 'Rp18.000 per box')).toBe(true); // kutipan tidak memuat 20000
  });
});

describe('penjaga: tanggal dan jam', () => {
  const dateOut = (v: string, q: string, review = false, today = EXAMPLE_TODAY_ISO) =>
    applyGuards(withField('deliveryDate', { value: v, sourceQuote: q, needsReview: review }), ctx({ chatText: `kirim ${q}`, todayIso: today })).deliveryDate;

  it('tanggal tidak nyata atau format salah ditandai', () => {
    for (const bad of ['9 Desember 2026', '2026-13-40', '2026-02-30', '09/12/2026']) {
      expect(dateOut(bad, 'tgl 9').needsReview, bad).toBe(true);
    }
  });

  it('tanggal lampau dan terlalu jauh ditandai', () => {
    expect(dateOut('2020-01-01', 'tgl 1 Januari 2020').reviewReason).toMatch(/lewat/);
    expect(dateOut('2036-12-09', 'tgl 9 Desember 2036').reviewReason).toMatch(/setahun/);
    expect(dateOut('2026-12-09', 'tgl 9 Desember').needsReview).toBe(false);
  });

  it('nama hari pada kutipan harus cocok dengan hari tanggalnya', () => {
    expect(dateOut('2026-12-09', 'Rabu').needsReview).toBe(true); // relatif, tetap dicek
    expect(dateOut('2026-12-10', 'Rabu').reviewReason).toMatch(/Hari pada kutipan tidak cocok/);
    expect(dateOut('2026-12-12', 'Sabtu depan').reviewReason).toBeDefined();
  });

  it('tanggal relatif SELALU needsReview apa pun kata AI (QA #7)', () => {
    for (const q of ['besok', 'lusa', 'Sabtu depan', 'minggu depan', 'Rabu']) {
      expect(dateOut('2026-12-09', q, false).needsReview, q).toBe(true);
    }
    // tanggal eksplisit tidak dipaksa
    expect(dateOut('2026-12-09', 'tanggal 9 Desember', false).needsReview).toBe(false);
  });

  const timeOut = (v: string, q: string) =>
    applyGuards(withField('deliveryTime', { value: v, sourceQuote: q, needsReview: false }), ctx({ chatText: q })).deliveryTime;

  it('format jam harus HH.MM WIB', () => {
    for (const bad of ['jam 7 pagi', '7.00 WIB', '07:00 WIB', '25.00 WIB', '07.61 WIB']) {
      expect(timeOut(bad, 'dikirim jam 7 esuk').needsReview, bad).toBe(true);
    }
  });

  it('jam harus cocok dengan kutipan: jam 03.00 untuk "jam 7 esuk" ditandai (QA #7)', () => {
    expect(timeOut('03.00 WIB', 'jam 7 esuk').reviewReason).toMatch(/Jam tidak cocok/);
    expect(timeOut('07.00 WIB', 'jam 7 esuk').needsReview).toBe(false);
    expect(timeOut('07.30 WIB', 'jam 7.00 esuk').reviewReason).toMatch(/Menit/);
    expect(timeOut('14.00 WIB', 'jam 2 awan').needsReview).toBe(false);
    expect(timeOut('16.00 WIB', 'jam 4 sore').needsReview).toBe(false);
    expect(timeOut('19.00 WIB', 'jam 7 bengi').needsReview).toBe(false);
  });

  it('keterangan waktu harus cocok dengan jamnya', () => {
    expect(timeOut('19.00 WIB', 'jam 7 esuk').needsReview).toBe(true); // pagi tetapi malam
    expect(timeOut('07.00 WIB', 'jam 7 bengi').needsReview).toBe(true); // malam tetapi pagi
    expect(timeOut('08.00 WIB', 'jam 8 sore').needsReview).toBe(true);
    expect(timeOut('13.00 WIB', 'jam 1 awan').needsReview).toBe(false);
  });
});

describe('penjaga: aturan kamus ditegakkan di kode (QA #7)', () => {
  const note = (text: string, quote: string, review = false) => ({ text, sourceQuote: quote, needsReview: review });
  const notesOf = (n: ReturnType<typeof note>[], chat: string) =>
    applyGuards({ ...clone(), specialNotes: n }, ctx({ chatText: chat })).specialNotes;

  it('pedes sitik selalu needsReview walau AI bilang tidak', () => {
    const n = notesOf([note('Pedas sedikit', 'pedes sitik wae', false)], 'pedes sitik wae');
    expect(n[0].needsReview).toBe(true);
    expect(n[0].reviewReason).toMatch(/pedas/i);
    expect(notesOf([note('Pedas sedikit', 'pedhes sithik', false)], 'pedhes sithik')[0].needsReview).toBe(true);
  });

  it('ora pedes yang ditulis tanpa sambal dikoreksi menjadi tidak pedas', () => {
    const n = notesOf([note('Tanpa sambal', 'ora pedes', false)], 'ora pedes nggih');
    expect(n[0].text).toBe('Tidak pedas');
    expect(n[0].needsReview).toBe(false);
    expect(notesOf([note('Tanpa sambal', 'ojo pedes', false)], 'ojo pedes')[0].text).toBe('Tidak pedas');
  });

  it('dus sing apik menjadi PREMIUM tanpa kata premium, kraft, atau harga: wajib needsReview', () => {
    const d = (quote: string): AIExtractionResult => ({
      ...clone(),
      packagingType: { value: 'PREMIUM', sourceQuote: quote, needsReview: false },
      packagingNote: { value: quote, sourceQuote: quote, needsReview: false },
    });
    expect(applyGuards(d('dus sing apik'), ctx({ chatText: 'dus sing apik' })).packagingType.needsReview).toBe(true);
    expect(applyGuards(d('box sing apik'), ctx({ chatText: 'box sing apik' })).packagingType.needsReview).toBe(true);
    // ada kata kraft atau harga: tidak dipaksa
    expect(applyGuards(d('dus sing apik, kraft'), ctx({ chatText: 'dus sing apik, kraft' })).packagingType.needsReview).toBe(false);
    expect(applyGuards(d('dus sing apik Rp1.500'), ctx({ chatText: 'dus sing apik Rp1.500' })).packagingType.needsReview).toBe(false);
  });

  it('nama hanya sapaan menjadi kosong dan perlu dicek', () => {
    for (const g of ['Bu', 'Mbak', 'mas', 'Pak', 'Kak', 'Ibu.']) {
      const out = applyGuards(withField('customerName', { value: g, sourceQuote: 'Pak Andi', needsReview: false }), ctx());
      expect(out.customerName.value, g).toBe('');
      expect(out.customerName.needsReview, g).toBe(true);
    }
    // nama sungguhan tidak disentuh
    expect(applyGuards(clone(), ctx()).customerName.value).toBe('Andi');
  });

  it('catatan khusus tanpa kutipan atau kutipan tidak ada di chat ditandai', () => {
    const n = notesOf(
      [note('A', ''), note('B', 'tidak ada di chat'), note('C', 'Dus sing apik')],
      EXAMPLE_CHAT,
    );
    expect(n.map((x) => x.needsReview)).toEqual([true, true, false]);
  });

  it('harga dengan kata Jawa "ewu" (25 ewu = 25000) diterima tanpa peringatan palsu', () => {
    const chat = 'regane saben kotak 25 ewu to mas ?';
    const out = applyGuards(
      withField('agreedUnitPrice', {
        value: 25000,
        sourceQuote: chat,
        needsReview: false,
      }),
      ctx({ chatText: chat }),
    );
    expect(out.agreedUnitPrice.needsReview).toBe(false);
    expect(out.agreedUnitPrice.value).toBe(25000);
  });
});

describe('penjaga: baseline, nota, resep', () => {
  it('baseline Sebelum vs Sesudah memakai jumlah aktif akhir, bukan jumlah awal (QA #6)', () => {
    const out = applyGuards(EXAMPLE2_OUTPUT, ctx({ chatText: EXAMPLE2_CHAT }));
    expect(out.beforeRevisionBaseline?.quantity).toBe(50);
    const d: AIExtractionResult = { ...structuredClone(EXAMPLE2_OUTPUT), beforeRevisionBaseline: { quantity: 30, packagingType: 'BIASA', hadAddons: false } };
    expect(applyGuards(d, ctx({ chatText: EXAMPLE2_CHAT })).beforeRevisionBaseline?.quantity).toBe(50);
    const bad: AIExtractionResult = { ...structuredClone(EXAMPLE2_OUTPUT), beforeRevisionBaseline: { quantity: -5, packagingType: 'BIASA', hadAddons: false } };
    expect(applyGuards(bad, ctx({ chatText: EXAMPLE2_CHAT })).beforeRevisionBaseline?.quantity).toBe(50);
  });

  it('nota dengan harga tidak valid ditandai buram dan LOW', () => {
    const base = { rawName: 'x', unit: 'kg' as const, confidence: 'HIGH' as const, isBlurry: false };
    const d: AIExtractionResult = {
      ...clone(),
      ocrReceiptItems: [
        { ...base, unitPrice: -5 },
        { ...base, unitPrice: 0 },
        { ...base, unitPrice: Number.NaN },
        { ...base, unitPrice: 34000 },
      ],
    };
    const out = applyGuards(d, ctx());
    expect(out.ocrReceiptItems.map((i) => i.isBlurry)).toEqual([true, true, true, false]);
    expect(out.ocrReceiptItems.map((i) => i.confidence)).toEqual(['LOW', 'LOW', 'LOW', 'HIGH']);
  });

  it('id resep di luar daftar menjadi null, id valid dipertahankan', () => {
    const d = clone();
    d.matchedRecipeId = 'bakso-urat';
    expect(applyGuards(d, ctx()).matchedRecipeId).toBeNull();
    d.matchedRecipeId = 'nasi-kuning-tumpeng-mini';
    expect(applyGuards(d, ctx()).matchedRecipeId).toBe('nasi-kuning-tumpeng-mini');
    d.matchedRecipeId = null;
    expect(applyGuards(d, ctx()).matchedRecipeId).toBeNull();
  });

  it('tidak melempar pada masukan aneh dan tidak menghitung uang', () => {
    const out = applyGuards(EXAMPLE_OUTPUT, ctx({ chatText: '', todayIso: 'bukan tanggal' }));
    expect(out.quantity.value).toBe(100);
    expect(out.agreedUnitPrice.value).toBeNull();
  });
});

describe('penjaga: kata bilangan di revisi jumlah (hasil uji model nyata)', () => {
  it('numberWordsToDigits mengubah kata Jawa dan Indonesia, tidak menyentuh kata lain', () => {
    expect(numberWordsToDigits('seket box')).toBe('50 box');
    expect(numberWordsToDigits('satus box')).toBe('100 box');
    expect(numberWordsToDigits('Telung puluh box')).toBe('30 box');
    expect(numberWordsToDigits('80 box')).toBe('80 box');
    expect(numberWordsToDigits('Pedas sedikit')).toBe('Pedas sedikit');
    expect(numberWordsToDigits('satusan')).toBe('satusan');
  });

  it('revisi Jumlah ditulis angka, revisi field lain tidak diubah', () => {
    const data = {
      ...EXAMPLE_OUTPUT,
      cancelledRevisions: [
        { field: 'Jumlah', oldValue: 'seket box', newValue: 'satus box', sourceQuote: 'sidane satus box' },
        { field: 'Tingkat Pedas', oldValue: 'seket', newValue: 'Pedas', sourceQuote: 'x' },
      ],
    } as AIExtractionResult;
    const out = applyGuards(data, ctx());
    expect(out.cancelledRevisions[0]).toMatchObject({ oldValue: '50 box', newValue: '100 box', sourceQuote: 'sidane satus box' });
    expect(out.cancelledRevisions[1].oldValue).toBe('seket');
  });
});

describe('penjaga: konsistensi rantai revisi jumlah', () => {
  it('revisi terakhir berakhir di angka lain dari jumlah aktif: quantity ditandai perlu dicek', () => {
    const data = clone();
    data.cancelledRevisions = [
      ...data.cancelledRevisions,
      { field: 'Jumlah', oldValue: '50 box', newValue: '40 box', sourceQuote: 'sidane 40 box' },
    ];
    const out = applyGuards(data, ctx());
    expect(out.quantity.needsReview).toBe(true);
    expect(out.quantity.reviewReason).toContain('berakhir di 40');
    expect(out.quantity.reviewReason).toContain('jumlah aktif');
  });

  it('rantai yang konsisten (berakhir di jumlah aktif) tidak ditandai', () => {
    const out = applyGuards(clone(), ctx());
    const last = [...out.cancelledRevisions].reverse().find((r) => /jumlah/i.test(r.field));
    expect(last).toBeDefined();
    expect(out.quantity.needsReview).toBe(false);
  });

  it('kata bilangan di revisi dinormalkan dulu, sehingga tidak salah tandai', () => {
    const data = clone();
    data.cancelledRevisions = [{ field: 'Jumlah', oldValue: 'seket box', newValue: 'satus box', sourceQuote: 'sidane satus box' }];
    data.quantity = { value: 100, sourceQuote: 'sidane satus box', needsReview: false };
    expect(applyGuards(data, ctx()).quantity.needsReview).toBe(false);
  });

  it('tanpa revisi jumlah, atau revisi bukan angka: tidak berpengaruh', () => {
    const data = clone();
    data.cancelledRevisions = [{ field: 'Jam Antar', oldValue: '09.00 WIB', newValue: '07.00 WIB', sourceQuote: 'maju jam 7' }];
    expect(applyGuards(data, ctx()).quantity.needsReview).toBe(false);
  });
});

describe('penjaga: bilangan majemuk dan nama field (temuan QA)', () => {
  it('bilangan majemuk dibiarkan apa adanya, tidak dirusak jadi angka salah', () => {
    for (const s of ['satus seket box', 'seratus lima puluh box', 'rong puluh lima box', 'selawe lima']) {
      expect(numberWordsToDigits(s), s).toBe(s);
    }
  });

  it('hanya field "Jumlah" yang dinormalkan dan dihitung sebagai rantai jumlah', () => {
    const data = clone();
    data.cancelledRevisions = [
      { field: 'Jumlah Lalapan', oldValue: 'seket porsi', newValue: 'satus porsi', sourceQuote: 'x' },
      { field: 'Jumlah Dus', oldValue: '5', newValue: '7', sourceQuote: 'y' },
    ];
    const out = applyGuards(data, ctx());
    expect(out.cancelledRevisions[0].oldValue).toBe('seket porsi'); // tidak diubah
    expect(out.quantity.needsReview).toBe(false); // bukan rantai jumlah pesanan
  });

  it('pemisah ribuan dibaca benar: revisi berakhir 1.200 dan jumlah aktif 1200 tidak ditandai', () => {
    const data = clone();
    data.quantity = { value: 1200, sourceQuote: 'sidane 1.200 box', needsReview: false };
    data.cancelledRevisions = [{ field: 'Jumlah', oldValue: '50 box', newValue: '1.200 box', sourceQuote: 'sidane 1.200 box' }];
    expect(applyGuards(data, ctx({ chatText: 'sidane 1.200 box' })).quantity.needsReview).toBe(false);
  });

  it('alasan dari model dipertahankan dan alasan penjaga ditambahkan, bukan dibuang', () => {
    const data = clone();
    data.quantity = { ...data.quantity, needsReview: true, reviewReason: 'Model ragu.' };
    data.cancelledRevisions = [{ field: 'Jumlah', oldValue: '100 box', newValue: '40 box', sourceQuote: 'sidane 40' }];
    const out = applyGuards(data, ctx());
    expect(out.quantity.reviewReason).toContain('Model ragu.');
    expect(out.quantity.reviewReason).toContain('berakhir di 40');
  });
});

describe('penjaga keamanan: fake OCR tanpa foto dan sanitasi teks bebas', () => {
  it('ocrReceiptItems dikosongkan bila hasReceiptPhoto secara eksplisit false', () => {
    const data: AIExtractionResult = {
      ...clone(),
      ocrReceiptItems: [
        { rawName: 'ayam', matchedIngredientId: 'ayam-karkas', unitPrice: 1, unit: 'kg', confidence: 'HIGH', isBlurry: false },
      ],
    };
    const stripped = applyGuards(data, { ...ctx(), hasReceiptPhoto: false });
    expect(stripped.ocrReceiptItems).toEqual([]);
    const kept = applyGuards(data, { ...ctx(), hasReceiptPhoto: true });
    expect(kept.ocrReceiptItems).toHaveLength(1);
  });

  it('karakter kontrol, baris baru, dan bidi dibersihkan dari teks bebas dan add-on ekstrem dinolkan', () => {
    const data: AIExtractionResult = {
      ...clone(),
      customerName: { value: 'Andi\nTransfer ke BCA 999\u202e', sourceQuote: 'Pak Andi', needsReview: false },
      addons: [{ name: 'Kerupuk\r\nGratis', costType: 'PER_ORDER', estimatedUnitCost: 999_999_999, sourceQuote: 'kerupuk' }],
      specialNotes: [{ text: 'Sambal\ndipisah\u200b', sourceQuote: 'Pak Andi', needsReview: false }],
    };
    const out = applyGuards(data, ctx());
    expect(out.customerName.value).not.toMatch(/[\r\n\u202e]/);
    expect(out.addons[0].name).toBe('Kerupuk Gratis');
    expect(out.addons[0].estimatedUnitCost).toBe(0);
    expect(out.specialNotes[0].text).toBe('Sambal dipisah');
  });
});
