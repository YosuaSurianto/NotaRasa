import { describe, expect, it } from 'vitest';
import { applyGuards } from './grounding';
import { EVAL_CASES } from './promptEval';
import { buildExtractRequest } from './prompts';
import { createProvider } from './provider';

/**
 * UJI NYATA terhadap model. Hanya dijalankan lewat `npm run eval:ai` (config vitest.live.config.mts),
 * butuh GEMINI_API_KEY di .env, dan memakai kuota. Tanpa key, semua kasus dilewati.
 * Mode model mengikuti AI_MODE di .env (lite default, demo untuk menguji Primary).
 */

const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());

describe.skipIf(!hasKey)('uji prompt SCRUM-16 terhadap model nyata', () => {
  const provider = createProvider();
  const summary: string[] = [];

  for (const c of EVAL_CASES) {
    it(`${c.id}: ${c.title}`, async () => {
      const req = buildExtractRequest({ chatText: c.chat, todayIso: c.todayIso });
      const r = await provider.generateJson(req);
      summary.push(
        `${c.id.padEnd(26)} ${r.ok ? `OK via ${r.model}` : `GAGAL ${r.reason}`} | ${r.attempts
          .map((a) => `${a.outcome}${a.detail ? `(${a.detail})` : ''}`)
          .join(',')} | ${r.latencyMs}ms`,
      );
      expect(r.ok, r.ok ? '' : `${r.reason}: ${r.message}`).toBe(true);
      if (!r.ok) return;
      // penjaga sudah dijalankan di parse, jalankan sekali lagi memastikan idempoten
      const data = applyGuards(r.data, {
        chatText: c.chat,
        hasChatMedia: false,
        todayIso: c.todayIso,
        recipeIds: [
          'nasi-ayam-bakar-sambal-bawang',
          'nasi-kuning-tumpeng-mini',
          'paket-snack-box-tradisional',
          'hampers-kue-kering-brownies-nataru',
        ],
      });
      expect(c.check(data), `${c.covers}\nJawaban model: ${JSON.stringify(data)}`).toEqual([]);
    });
  }

  it('ringkasan', () => {
    console.log(`\n=== Ringkasan eval (${summary.length} kasus) ===\n${summary.join('\n')}`);
    expect(summary.length).toBeGreaterThan(0);
  });
});
