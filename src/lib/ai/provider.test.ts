import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyError,
  createGeminiProvider,
  createProvider,
  createTelkomProvider,
  getAiMode,
  getModelChain,
  MODEL_DEFAULTS,
  prepareSchema,
  redact,
  toMetaAttempts,
  type GenAiClient,
  type ModelStep,
} from './provider';

const SECRET = 'TEST_SECRET_KEY_VALUE_1234567890';
const ENV = { GEMINI_API_KEY: SECRET };
const REQ = {
  systemInstruction: 'sys',
  parts: [{ text: 'halo' }],
  jsonSchema: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: {} },
};

interface Call {
  model: string;
  contents: unknown;
  config: Record<string, unknown>;
}

type Responder = (call: Call, index: number) => Promise<{ text?: string }>;

/** Klien palsu: mencatat panggilan dan menjawab sesuai skrip. */
function fake(responder: Responder): { client: GenAiClient; calls: Call[] } {
  const calls: Call[] = [];
  const client = {
    models: {
      generateContent: (params: unknown) => {
        const call = params as Call;
        calls.push(call);
        return responder(call, calls.length - 1);
      },
    },
  } as unknown as GenAiClient;
  return { client, calls };
}

const ok = (obj: unknown = { a: 1 }): Promise<{ text: string }> => Promise.resolve({ text: JSON.stringify(obj) });
const httpError = (status: number, message = 'boom'): Promise<never> =>
  Promise.reject(Object.assign(new Error(message), { status }));

describe('konfigurasi model (SCRUM-11)', () => {
  it('nilai bawaan sesuai kartu: level dan timeout per model', () => {
    expect(MODEL_DEFAULTS.PRIMARY).toEqual({ model: 'gemini-4-hydrogen', thinkingLevel: 'low', timeoutMs: 10_000 });
    expect(MODEL_DEFAULTS.FALLBACK_1).toEqual({ model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 8_000 });
    expect(MODEL_DEFAULTS.FALLBACK_2).toEqual({ model: 'gemini-3.6-flash', thinkingLevel: 'low', timeoutMs: 8_000 });
  });

  it('mode lite adalah DEFAULT: tanpa Primary', () => {
    const chain = getModelChain({});
    expect(chain.map((s) => s.role)).toEqual(['FALLBACK_1', 'FALLBACK_2']);
    expect(getAiMode({})).toBe('lite');
    expect(getAiMode({ AI_MODE: 'apa saja' })).toBe('lite');
    expect(getAiMode({ AI_MODE: '' })).toBe('lite');
  });

  it('satu flag AI_MODE=demo mengaktifkan Hydrogen sebagai primary', () => {
    expect(getAiMode({ AI_MODE: 'demo' })).toBe('demo');
    expect(getAiMode({ AI_MODE: '  DEMO ' })).toBe('demo');
    const chain = getModelChain({ AI_MODE: 'demo' });
    expect(chain.map((s) => s.role)).toEqual(['PRIMARY', 'FALLBACK_1', 'FALLBACK_2']);
    expect(chain[0]).toMatchObject({ model: 'gemini-4-hydrogen', thinkingLevel: 'low', timeoutMs: 10_000 });
    expect(chain[1]).toMatchObject({ thinkingLevel: 'minimal', timeoutMs: 8_000 });
    expect(chain[2]).toMatchObject({ thinkingLevel: 'low', timeoutMs: 8_000 });
  });

  it('nama model bisa ditimpa lewat env, level dan timeout tetap', () => {
    const chain = getModelChain({ AI_MODE: 'demo', AI_PRIMARY_MODEL: 'model-x', AI_FALLBACK_2_MODEL: '  model-y ' });
    expect(chain[0]).toMatchObject({ model: 'model-x', thinkingLevel: 'low', timeoutMs: 10_000 });
    expect(chain[2]).toMatchObject({ model: 'model-y', thinkingLevel: 'low', timeoutMs: 8_000 });
    // env kosong dianggap tidak diisi
    expect(getModelChain({ AI_FALLBACK_1_MODEL: '   ' })[0].model).toBe(MODEL_DEFAULTS.FALLBACK_1.model);
  });

  it('model generasi 4 tidak pernah menerima "minimal" (Hydrogen menolak dengan 400)', () => {
    const chain = getModelChain({ AI_FALLBACK_1_MODEL: 'gemini-4-hydrogen' });
    expect(chain[0]).toMatchObject({ model: 'gemini-4-hydrogen', thinkingLevel: 'low' });
    for (const mode of ['lite', 'demo']) {
      for (const s of getModelChain({ AI_MODE: mode })) {
        if (/gemini-4/.test(s.model)) expect(s.thinkingLevel).not.toBe('minimal');
      }
    }
  });
});

describe('permintaan ke SDK', () => {
  it('config persis: JSON, schema tanpa $schema, thinkingLevel eksplisit, tanpa knob terlarang', async () => {
    const { client, calls } = fake(() => ok());
    const p = createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client });
    const r = await p.generateJson(REQ);
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);

    const c = calls[0];
    expect(c.model).toBe('gemini-4-hydrogen');
    expect(Object.keys(c.config).sort()).toEqual(
      ['abortSignal', 'responseJsonSchema', 'responseMimeType', 'systemInstruction', 'thinkingConfig'].sort(),
    );
    expect(c.config.responseMimeType).toBe('application/json');
    expect(c.config.responseJsonSchema).toEqual({ type: 'object', properties: {} });
    expect(c.config.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
    expect(c.config.systemInstruction).toBe('sys');
    for (const banned of ['thinkingBudget', 'temperature', 'topP', 'topK', 'top_p', 'top_k']) {
      expect(c.config).not.toHaveProperty(banned);
      expect(c.config.thinkingConfig).not.toHaveProperty(banned);
    }
    expect(c.contents).toEqual([{ role: 'user', parts: [{ text: 'halo' }] }]);
  });

  it('level per model terkirim benar: flash-lite minimal, 3.6-flash low', async () => {
    const { client, calls } = fake((_c, i) => (i < 2 ? httpError(429) : ok()));
    const p = createGeminiProvider({ env: ENV, client });
    const r = await p.generateJson(REQ);
    expect(r.ok).toBe(false);
    expect(calls.map((c) => (c.config.thinkingConfig as { thinkingLevel: string }).thinkingLevel)).toEqual([
      'MINIMAL',
      'LOW',
    ]);
  });

  it('prepareSchema tidak mengubah objek asli', () => {
    const original = { $schema: 'x', type: 'object' };
    expect(prepareSchema(original)).toEqual({ type: 'object' });
    expect(original.$schema).toBe('x');
  });

  it('media inline diteruskan apa adanya', async () => {
    const { client, calls } = fake(() => ok());
    const parts = [
      { text: 'chat' },
      { inlineData: { mimeType: 'audio/ogg', data: 'AAAA' } },
      { inlineData: { mimeType: 'image/jpeg', data: 'BBBB' } },
    ];
    await createGeminiProvider({ env: ENV, client }).generateJson({ ...REQ, parts });
    expect((calls[0].contents as Array<{ parts: unknown }>)[0].parts).toEqual(parts);
  });
});

describe('cascade fail-fast', () => {
  it('429 di model pertama langsung lanjut ke model kedua, tanpa retry model sama', async () => {
    const { client, calls } = fake((c) => (c.model.includes('flash-lite') ? httpError(429) : ok({ x: 1 })));
    const r = await createGeminiProvider({ env: ENV, client }).generateJson(REQ);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.model).toBe(MODEL_DEFAULTS.FALLBACK_2.model);
      expect(r.data).toEqual({ x: 1 });
      expect(r.attempts.map((a) => a.outcome)).toEqual(['RATE_LIMIT', 'OK']);
    }
    expect(calls).toHaveLength(2);
  });

  it('503, 504, dan error umum diklasifikasi, lalu lanjut', async () => {
    const { client } = fake((_c, i) => (i === 0 ? httpError(503) : httpError(504)));
    const r = await createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client }).generateJson(REQ);
    expect(r.ok).toBe(false);
    expect(r.attempts.map((a) => a.outcome)).toEqual(['OVERLOADED', 'TIMEOUT', 'TIMEOUT']);
  });

  it('timeout klien: model yang menggantung diputus tepat waktu lalu lanjut', async () => {
    const chain: ModelStep[] = [
      { role: 'FALLBACK_1', model: 'm1', thinkingLevel: 'minimal', timeoutMs: 40 },
      { role: 'FALLBACK_2', model: 'm2', thinkingLevel: 'low', timeoutMs: 40 },
    ];
    const { client, calls } = fake((c) => {
      if (c.model === 'm1') {
        // tidak pernah selesai, hanya berhenti kalau diabort
        return new Promise(() => undefined);
      }
      return ok();
    });
    const t0 = Date.now();
    const r = await createGeminiProvider({ env: ENV, client, chain }).generateJson(REQ);
    expect(r.ok).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.attempts[0]).toMatchObject({ model: 'm1', outcome: 'TIMEOUT' });
    expect((calls[0].config.abortSignal as AbortSignal).aborted).toBe(true);
  });

  it('abort dari SDK (AbortError) dihitung TIMEOUT', async () => {
    const { client } = fake((_c, i) =>
      i === 0 ? Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })) : ok(),
    );
    const r = await createGeminiProvider({ env: ENV, client }).generateJson(REQ);
    expect(r.attempts[0].outcome).toBe('TIMEOUT');
  });

  it('JSON rusak, respons kosong, dan gagal validasi zod lanjut ke model berikutnya', async () => {
    const { client } = fake((_c, i) => {
      if (i === 0) return Promise.resolve({ text: '{bukan json' });
      if (i === 1) return Promise.resolve({ text: undefined });
      return ok({ valid: true });
    });
    const chain = getModelChain({ AI_MODE: 'demo' });
    const r = await createGeminiProvider({ env: ENV, client, chain }).generateJson(REQ);
    expect(r.ok).toBe(true);
    expect(r.attempts.map((a) => a.detail)).toEqual(['INVALID_JSON', 'EMPTY_RESPONSE', undefined]);

    const { client: c2 } = fake((_c, i) => (i === 0 ? ok({ salah: true }) : ok({ benar: true })));
    const parse = (j: unknown) => {
      if (!(j as { benar?: boolean }).benar) throw new Error('skema salah');
      return j as { benar: boolean };
    };
    const r2 = await createGeminiProvider({ env: ENV, client: c2 }).generateJson({ ...REQ, parse });
    expect(r2.ok).toBe(true);
    expect(r2.attempts.map((a) => a.detail)).toEqual(['SCHEMA_MISMATCH', undefined]);
    if (r2.ok) expect(r2.data).toEqual({ benar: true });
  });

  it('semua model gagal: ok:false, tidak pernah melempar', async () => {
    const { client, calls } = fake(() => httpError(500, `boom ${SECRET}`));
    const r = await createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client }).generateJson(REQ);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('ALL_MODELS_FAILED');
      expect(r.attempts).toHaveLength(3);
      expect(r.message).not.toContain(SECRET);
    }
    expect(calls).toHaveLength(3);
  });

  it('kunci ditolak (401, 403, atau 400 API_KEY_INVALID): berhenti di percobaan pertama', async () => {
    for (const mk of [
      () => httpError(401),
      () => httpError(403),
      () => httpError(400, 'API key not valid. Please pass a valid API key.'),
      () => httpError(400, 'reason: API_KEY_INVALID'),
    ]) {
      const { client, calls } = fake(() => mk());
      const r = await createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client }).generateJson(REQ);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe('AUTH');
      expect(calls).toHaveLength(1);
    }
  });

  it('error 400 biasa (bukan kunci) tidak dianggap fatal', () => {
    expect(classifyError(Object.assign(new Error('bad request'), { status: 400 })).fatal).toBe(false);
    expect(classifyError(Object.assign(new Error('x'), { status: 429 })).outcome).toBe('RATE_LIMIT');
    expect(classifyError('string aneh').outcome).toBe('ERROR');
  });

  it('tanpa GEMINI_API_KEY: ok:false NO_API_KEY dan tidak menghubungi siapa pun', async () => {
    const r = await createGeminiProvider({ env: {} }).generateJson(REQ);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('NO_API_KEY');
      expect(r.attempts).toEqual([]);
    }
  });

  it('toMetaAttempts cocok dengan ExtractMeta.attempts', async () => {
    const { client } = fake((_c, i) => (i === 0 ? httpError(429) : ok()));
    const r = await createGeminiProvider({ env: ENV, client }).generateJson(REQ);
    expect(toMetaAttempts(r.attempts)).toEqual([
      { model: MODEL_DEFAULTS.FALLBACK_1.model, outcome: 'RATE_LIMIT' },
      { model: MODEL_DEFAULTS.FALLBACK_2.model, outcome: 'OK' },
    ]);
  });
});

describe('slot adapter Telkom AI', () => {
  it('belum terhubung: ok:false PROVIDER_NOT_CONFIGURED, tidak melempar', async () => {
    const r = await createTelkomProvider().generateJson(REQ);
    expect(r).toMatchObject({ ok: false, reason: 'PROVIDER_NOT_CONFIGURED' });
  });

  it('createProvider memilih dari AI_PROVIDER, default gemini', () => {
    expect(createProvider({ env: {} }).name).toBe('gemini');
    expect(createProvider({ env: { AI_PROVIDER: 'gemini' } }).name).toBe('gemini');
    expect(createProvider({ env: { AI_PROVIDER: ' Telkom ' } }).name).toBe('telkom');
  });
});

describe('keamanan rahasia', () => {
  it('redact membuang key dari teks', () => {
    expect(redact(`error ${SECRET} lagi ${SECRET}`, SECRET)).toBe('error *** lagi ***');
    expect(redact('aman', undefined)).toBe('aman');
  });
});

describe('penjaga repo (SCRUM-11)', () => {
  const SRC = resolve(import.meta.dirname, '..', '..');
  const MODEL_PREFIX = ['gemini', '-'].join('');

  function listSource(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return listSource(full);
      return /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
  }

  const others = listSource(SRC).filter((f) => !/[\\/]lib[\\/]ai[\\/]provider(\.test)?\.ts$/.test(f));

  it('tidak ada string model di file lain selain provider.ts', () => {
    expect(others.length).toBeGreaterThan(5);
    const offenders = others.filter((f) => readFileSync(f, 'utf8').includes(MODEL_PREFIX));
    expect(offenders).toEqual([]);
  });

  it('tidak ada API key yang ditulis langsung di src', () => {
    const all = listSource(SRC);
    const offenders = all.filter((f) => /AIza[0-9A-Za-z_-]{20,}/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('konfigurasi thinking tidak tersebar: hanya provider.ts yang menyebut thinkingLevel atau thinkingConfig', () => {
    const offenders = others.filter((f) => /thinkingLevel|thinkingConfig|ThinkingLevel/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
