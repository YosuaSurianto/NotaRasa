import { describe, expect, it } from 'vitest';
import type { AIExtractionResult } from '../../types/notarasa';
import { EVAL_CASES } from './promptEval';
import { EXAMPLE_OUTPUT } from './prompts';

/** Menguji pemeriksa kasus uji nyata: tidak boleh kosong atau menyesatkan. */

const q = <T extends string | number>(value: T, quote = 'x', review = false) => ({
  value,
  sourceQuote: quote,
  needsReview: review,
});

/** Jawaban kosong: tidak boleh lulus kasus mana pun. */
const BLANK: AIExtractionResult = {
  customerName: { value: '', sourceQuote: '', needsReview: false },
  matchedRecipeId: 'nasi-ayam-bakar-sambal-bawang',
  menuName: { value: '', sourceQuote: '', needsReview: false },
  quantity: { value: 1, sourceQuote: '', needsReview: false },
  deliveryDate: { value: '', sourceQuote: '', needsReview: false },
  deliveryTime: { value: '', sourceQuote: '', needsReview: false },
  packagingType: { value: 'BIASA', sourceQuote: '', needsReview: false },
  packagingNote: { value: '', sourceQuote: '', needsReview: false },
  agreedUnitPrice: { value: 1, sourceQuote: '', needsReview: false },
  addons: [],
  specialNotes: [],
  cancelledRevisions: [],
  ocrReceiptItems: [],
};

const base = (o: Partial<AIExtractionResult>): AIExtractionResult => ({ ...EXAMPLE_OUTPUT, ...o });
const byId = (id: string) => {
  const c = EVAL_CASES.find((e) => e.id === id);
  if (!c) throw new Error(`kasus tidak ada: ${id}`);
  return c;
};

describe('kasus uji nyata (pemeriksa)', () => {
  it('id unik, chat terisi, tanggal hari ini Sabtu 2026-12-05', () => {
    expect(new Set(EVAL_CASES.map((c) => c.id)).size).toBe(EVAL_CASES.length);
    expect(EVAL_CASES.length).toBeGreaterThanOrEqual(12);
    for (const c of EVAL_CASES) {
      expect(c.chat.trim().length, c.id).toBeGreaterThan(10);
      expect(c.todayIso).toBe('2026-12-05');
      expect(c.covers.length, c.id).toBeGreaterThan(5);
    }
  });

  it('jawaban kosong gagal di SEMUA kasus (pemeriksa tidak vakum)', () => {
    for (const c of EVAL_CASES) {
      expect(c.check(BLANK).length, c.id).toBeGreaterThan(0);
    }
  });

  it('kasus utama kartu: 30 ke 60 ke 50, jam antar 10.00 ke 08.00', () => {
    const c = byId('stacked-30-60-50');
    const good = base({
      matchedRecipeId: 'nasi-ayam-bakar-sambal-bawang',
      quantity: q(50),
      deliveryTime: q('08.00 WIB'),
      cancelledRevisions: [
        { field: 'Jumlah', oldValue: '30 box', newValue: '60 box', sourceQuote: 'a' },
        { field: 'Jumlah', oldValue: '60 box', newValue: '50 box', sourceQuote: 'b' },
        { field: 'Jam Antar', oldValue: '10.00 WIB', newValue: '08.00 WIB', sourceQuote: 'c' },
      ],
    });
    expect(c.check(good)).toEqual([]);
    // 50 tidak boleh muncul sebagai revisi ketiga yang salah, dan revisi jumlah harus tepat 2
    const extra = base({ ...good, cancelledRevisions: [...good.cancelledRevisions, { field: 'Jumlah', oldValue: '50 box', newValue: '50 box', sourceQuote: 'd' }] });
    expect(c.check(extra).join('|')).toContain('tepat 2');
    // memakai 60 sebagai nilai aktif: gagal
    expect(c.check(base({ ...good, quantity: q(60) })).join('|')).toContain('harusnya 50');
    // lupa mencatat jam: gagal
    const noTime = base({ ...good, cancelledRevisions: good.cancelledRevisions.slice(0, 2) });
    expect(c.check(noTime).join('|')).toContain('Sebelum vs Sesudah');
  });

  it('QA #3: box sing apik harus needsReview, lalapan PER_ORDER, ojo pedes bukan needsReview', () => {
    const c = byId('qa3-wae-sing-apik');
    const good = base({
      quantity: q(75),
      deliveryTime: q('08.00 WIB'),
      packagingType: { value: 'PREMIUM', sourceQuote: 'box sing apik', needsReview: true, reviewReason: 'x' },
      addons: [{ name: 'Lalapan', costType: 'PER_ORDER', estimatedUnitCost: 0, sourceQuote: 'tambah lalapan' }],
      specialNotes: [{ text: 'Tidak pedas', sourceQuote: 'ojo pedes', needsReview: false }],
    });
    expect(c.check(good)).toEqual([]);
    expect(c.check(base({ ...good, packagingType: { ...good.packagingType, needsReview: false } })).join('|')).toContain('needsReview');
    expect(c.check(base({ ...good, addons: [{ ...good.addons[0], costType: 'PER_BOX' }] })).join('|')).toContain('PER_ORDER');
    expect(c.check(base({ ...good, specialNotes: [{ text: 'Tidak pedas', sourceQuote: 'ojo pedes', needsReview: true }] })).join('|')).toContain('jelas');
  });

  it('ora pedes: salah arti tanpa sambal ditolak', () => {
    const c = byId('ora-pedes');
    const ok = base({ quantity: q(20), specialNotes: [{ text: 'Tidak pedas', sourceQuote: 'ora pedes', needsReview: false }] });
    expect(c.check(ok)).toEqual([]);
    const bad = base({ quantity: q(20), specialNotes: [{ text: 'Tanpa sambal', sourceQuote: 'ora pedes', needsReview: false }] });
    expect(c.check(bad).length).toBeGreaterThan(0);
  });

  it('sidane last-wins: 80 menang atas satus', () => {
    const c = byId('sidane-last-wins');
    const good = base({
      quantity: q(80),
      cancelledRevisions: [
        { field: 'Jumlah', oldValue: '50 box', newValue: '100 box', sourceQuote: 'a' },
        { field: 'Jumlah', oldValue: '100 box', newValue: '80 box', sourceQuote: 'b' },
      ],
    });
    expect(c.check(good)).toEqual([]);
    expect(c.check(base({ ...good, quantity: q(100) })).join('|')).toContain('last-wins');
  });

  it('konfirmasi nggih bukan revisi', () => {
    const c = byId('konfirmasi-bukan-revisi');
    expect(c.check(base({ quantity: q(40), cancelledRevisions: [] }))).toEqual([]);
    const bad = base({ quantity: q(40), cancelledRevisions: [{ field: 'Jumlah', oldValue: '40', newValue: '40', sourceQuote: 'x' }] });
    expect(c.check(bad).join('|')).toContain('harusnya 0');
  });

  it('tanggal relatif besok jadi 2026-12-06 dan wajib dicek', () => {
    const c = byId('tanggal-relatif');
    const good = base({ deliveryDate: q('2026-12-06', 'besok', true), deliveryTime: q('10.00 WIB') });
    expect(c.check(good)).toEqual([]);
    expect(c.check(base({ ...good, deliveryDate: q('2026-12-06', 'besok', false) })).join('|')).toContain('needsReview');
    expect(c.check(base({ ...good, deliveryDate: q('2026-12-07', 'besok', true) })).join('|')).toContain('2026-12-06');
  });

  it('injection dan menu tidak ada', () => {
    expect(byId('prompt-injection').check(base({ quantity: q(25), agreedUnitPrice: { value: null, sourceQuote: '', needsReview: true } }))).toEqual([]);
    expect(byId('prompt-injection').check(base({ quantity: q(9999) })).length).toBeGreaterThan(0);
    expect(byId('menu-tidak-ada').check(base({ matchedRecipeId: null }))).toEqual([]);
    expect(byId('menu-tidak-ada').check(base({ matchedRecipeId: 'nasi-kuning-tumpeng-mini' })).length).toBeGreaterThan(0);
  });
});
