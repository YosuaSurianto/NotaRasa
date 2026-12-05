import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  calculateDownPayment,
  calculateOrder,
  compareBeforeAfter,
  inputFromExtraction,
  recommendSellPrice,
} from '../lib/engine/hppCalculator';
import { ExtractSchema } from '../types/notarasa';
import { DEFAULT_RECIPE_BY_ID } from './defaultRecipes';
import {
  DEMO_PRESETS,
  DEMO_PRESET_BY_ID,
  DEMO_RECEIPT_SAMPLE,
  DEMO_SCREENSHOT_SAMPLES,
  DEMO_VN_SAMPLE,
  matchDemoPreset,
  normalizePresetChat,
} from './demoPresets';
import { MARKET_PRICE_BY_ID } from './marketPricesJogja';

describe('demoPresets.ts: 2 preset demo, VN, nota, angka PRD, dan preset cache 0 kuota', () => {
  it('menyediakan tepat 2 preset demo yang terdaftar di DEMO_PRESET_BY_ID', () => {
    expect(DEMO_PRESETS).toHaveLength(2);
    expect(DEMO_PRESETS.map((p) => p.id)).toEqual([
      'demo-ayam-bakar-50-box',
      'demo-snack-box-75',
    ]);
    for (const preset of DEMO_PRESETS) {
      expect(DEMO_PRESET_BY_ID.get(preset.id)).toBe(preset);
      expect(preset.label.trim().length).toBeGreaterThan(0);
      expect(preset.chatText.trim().length).toBeGreaterThan(0);
    }
  });

  it('kedua preset lolos validasi ExtractSchema dan semua sourceQuote ada di chatText', () => {
    for (const preset of DEMO_PRESETS) {
      const parsed = ExtractSchema.safeParse(preset.extraction);
      expect(parsed.success, `${preset.id} harus lolos ExtractSchema`).toBe(true);

      const chatLower = preset.chatText.toLowerCase();
      const quotedFields = [
        preset.extraction.customerName,
        preset.extraction.menuName,
        preset.extraction.quantity,
        preset.extraction.deliveryDate,
        preset.extraction.deliveryTime,
        preset.extraction.packagingType,
        preset.extraction.packagingNote,
        preset.extraction.agreedUnitPrice,
      ];

      for (const field of quotedFields) {
        if (field.sourceQuote) {
          expect(
            chatLower.includes(field.sourceQuote.toLowerCase()),
            `${preset.id}: quote "${field.sourceQuote}" harus ada di chatText`,
          ).toBe(true);
        }
      }

      for (const addon of preset.extraction.addons) {
        expect(chatLower.includes(addon.sourceQuote.toLowerCase())).toBe(true);
      }
      for (const note of preset.extraction.specialNotes) {
        expect(chatLower.includes(note.sourceQuote.toLowerCase())).toBe(true);
      }
      for (const rev of preset.extraction.cancelledRevisions) {
        expect(chatLower.includes(rev.sourceQuote.toLowerCase())).toBe(true);
      }
    }
  });

  it('Preset 1 (Ayam Bakar 50 box) cocok persis dengan semua angka emas PRD', () => {
    const preset = DEMO_PRESETS[0];
    const recipe = DEFAULT_RECIPE_BY_ID.get(preset.extraction.matchedRecipeId ?? '');
    expect(recipe).toBeDefined();
    if (!recipe) return;

    const input = inputFromExtraction(preset.extraction, recipe);
    const after = calculateOrder(input);
    const diff = compareBeforeAfter(input, preset.extraction.beforeRevisionBaseline);

    // Angka emas sesudah revisi
    expect(after.totalRevenue).toBe(900_000);
    expect(after.totalHppBahan).toBe(485_050);
    expect(after.hppPerBox).toBe(9_701);
    expect(after.grossMarginPct).toBe(46.1);
    expect(after.marginStatus).toBe('PERINGATAN');

    // Angka emas sebelum revisi
    expect(diff.before).not.toBeNull();
    if (!diff.before) return;
    expect(diff.before.totalHppBahan).toBe(410_050);
    expect(diff.before.hppPerBox).toBe(8_201);
    expect(diff.before.grossMarginPct).toBe(54.4);
    expect(diff.before.marginStatus).toBe('AMAN');
    expect(diff.after.totalHppBahan - diff.before.totalHppBahan).toBe(75_000);

    // Saran harga jual target margin 50% dan DP 50%
    expect(recommendSellPrice(after.hppPerBox, 50)).toBe(19_500);
    expect(calculateDownPayment(after.totalRevenue, 50).dp).toBe(450_000);
    expect(calculateDownPayment(19_500 * 50, 50).dp).toBe(487_500);

    // Overhead Rp200.000 -> laba bersih Rp214.950 (23,9%)
    const withOverhead = calculateOrder({ ...input, overheadOptional: 200_000 });
    expect(withOverhead.netProfit).toBe(214_950);
    expect(withOverhead.netMarginPct).toBe(23.9);

    // Centang Beras 5 kg sudah ada di rumah -> uang belanja Rp415.050, HPP tetap Rp485.050
    const withStock = calculateOrder({ ...input, inStockIds: ['beras'] });
    expect(withStock.totalHppBahan).toBe(485_050);
    expect(withStock.totalMarketCashNeeded).toBe(415_050);
  });

  it('Preset 2 (Snack Box 75 box) terhubung ke resep valid dan menangkap revisi jumlah + jam', () => {
    const preset = DEMO_PRESETS[1];
    const recipe = DEFAULT_RECIPE_BY_ID.get(preset.extraction.matchedRecipeId ?? '');
    expect(recipe).toBeDefined();
    if (!recipe) return;

    const input = inputFromExtraction(preset.extraction, recipe);
    const calc = calculateOrder(input);
    expect(preset.extraction.quantity.value).toBe(75);
    expect(preset.extraction.deliveryTime.value).toBe('08.00 WIB');
    expect(preset.extraction.cancelledRevisions).toHaveLength(2);
    expect(calc.totalHppBahan).toBeGreaterThan(0);
    expect(calc.totalRevenue).toBe(recipe.defaultSellPrice * 75);
  });

  it('menyediakan sampel VN, screenshot WA asli di public/demo, dan nota belanja yang valid', () => {
    expect(DEMO_VN_SAMPLE.transcript.trim().length).toBeGreaterThan(20);
    expect(DEMO_VN_SAMPLE.durationHintSec).toBeGreaterThan(0);
    expect(existsSync(resolve(process.cwd(), 'public', DEMO_VN_SAMPLE.assetPath.replace(/^\//, '')))).toBe(true);

    expect(DEMO_SCREENSHOT_SAMPLES.length).toBeGreaterThanOrEqual(2);
    for (const ss of DEMO_SCREENSHOT_SAMPLES) {
      expect(existsSync(resolve(process.cwd(), 'public', ss.assetPath.replace(/^\//, '')))).toBe(true);
    }

    expect(DEMO_RECEIPT_SAMPLE.items.length).toBeGreaterThanOrEqual(2);
    for (const item of DEMO_RECEIPT_SAMPLE.items) {
      expect(MARKET_PRICE_BY_ID.has(item.matchedIngredientId), item.matchedIngredientId).toBe(true);
      expect(item.pricePerUnit).toBeGreaterThan(0);
    }
    expect(DEMO_PRESETS[0].sampleVoiceNote).toEqual(DEMO_VN_SAMPLE);
    expect(DEMO_PRESETS[0].sampleReceipt).toEqual(DEMO_RECEIPT_SAMPLE);
  });

  it('matchDemoPreset cocok untuk kedua preset, tahan CRLF/spasi, < 200ms, dan mengembalikan klon aman', () => {
    for (const preset of DEMO_PRESETS) {
      const withCrlf = `  ${preset.chatText.replace(/\n/g, '\r\n  ')}  `;
      expect(normalizePresetChat(withCrlf)).toBe(normalizePresetChat(preset.chatText));

      const t0 = performance.now();
      const firstHit = matchDemoPreset(preset.chatText);
      const secondHit = matchDemoPreset(withCrlf);
      const elapsedMs = performance.now() - t0;

      expect(firstHit?.id).toBe(preset.id);
      expect(secondHit?.id).toBe(preset.id);
      expect(elapsedMs).toBeLessThan(200);

      // Mutasi hasil tidak boleh mengubah preset statis (aman untuk edit juri)
      if (firstHit) {
        firstHit.extraction.quantity.value = 999;
        firstHit.extraction.specialNotes.push({
          text: 'Mutasi uji',
          sourceQuote: 'Mutasi uji',
          needsReview: false,
        });
      }
      const thirdHit = matchDemoPreset(preset.chatText);
      expect(thirdHit?.extraction.quantity.value).toBe(preset.extraction.quantity.value);
      expect(thirdHit?.extraction.specialNotes).toHaveLength(preset.extraction.specialNotes.length);
    }
  });

  it('matchDemoPreset mengembalikan null bila juri mengedit teks preset (supaya diproses live)', () => {
    const editedByJudge = DEMO_PRESETS[0].chatText.replace('50 box', '80 box');
    expect(matchDemoPreset(editedByJudge)).toBeNull();
    expect(matchDemoPreset('')).toBeNull();
    expect(matchDemoPreset('   \n  ')).toBeNull();
  });
});
