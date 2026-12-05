import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  classifyError,
  createGeminiProvider,
  createProvider,
  createTelkomProvider,
  getAiMode,
  getModelChain,
  MODEL_DEFAULTS,
  parseRetryAfterMs,
  planRetry,
  prepareSchema,
  redact,
  RETRY_DEFAULTS,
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

describe('cascade dan klasifikasi', () => {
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

  it('503, 504, dan error umum diklasifikasi (tiap model dicoba, 503 dan 504 diulang 1x)', async () => {
    const { client } = fake((c) => (c.model === MODEL_DEFAULTS.PRIMARY.model ? httpError(503) : httpError(504)));
    const r = await createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client, sleep: async () => {} }).generateJson(REQ);
    expect(r.ok).toBe(false);
    expect(r.attempts.map((a) => a.outcome)).toEqual([
      'OVERLOADED', 'OVERLOADED', 'TIMEOUT', 'TIMEOUT', 'TIMEOUT', 'TIMEOUT',
    ]);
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

  it('kunci ditolak (401 atau 400 API_KEY_INVALID): berhenti di percobaan pertama', async () => {
    for (const mk of [
      () => httpError(401),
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

// ---------------------------------------------------------------------------
// SCRUM-13: retry, klasifikasi 429, anggaran waktu
// ---------------------------------------------------------------------------

/** Bentuk body 429 Google yang masuk akal (RetryInfo + QuotaFailure). Dokumen resmi tidak merinci formatnya, jadi uji juga varian teks. */
const quota429 = (quotaId: string, retryDelay?: string): string =>
  JSON.stringify({
    error: {
      code: 429,
      message: 'You exceeded your current quota, please check your plan and billing details.',
      status: 'RESOURCE_EXHAUSTED',
      details: [
        { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaMetric: 'generate_content_free_tier_requests', quotaId }] },
        ...(retryDelay ? [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay }] : []),
      ],
    },
  });

/** Penyedia dengan sleep palsu yang mencatat lama tunggu. */
function lite(client: GenAiClient, extra: Parameters<typeof createGeminiProvider>[0] = {}) {
  const sleeps: number[] = [];
  const provider = createGeminiProvider({
    env: ENV,
    client,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...extra,
  });
  return { provider, sleeps };
}

describe('SCRUM-13: klasifikasi error', () => {
  it('tiap jenis error masuk kategori yang benar', () => {
    const kind = (status: number | undefined, msg = 'x') =>
      classifyError(status === undefined ? new Error(msg) : Object.assign(new Error(msg), { status })).kind;
    expect(kind(400)).toBe('BAD_REQUEST');
    expect(kind(401)).toBe('AUTH');
    expect(kind(403)).toBe('AUTH');
    expect(kind(400, 'API key not valid')).toBe('AUTH');
    expect(kind(429, quota429('GenerateRequestsPerDayPerProjectPerModel-FreeTier'))).toBe('QUOTA_DAILY');
    expect(kind(429, quota429('GenerateContentInputTokensPerModelPerMinute-FreeTier'))).toBe('RATE_MINUTE');
    expect(kind(429, 'Quota exceeded: RPD limit reached')).toBe('QUOTA_DAILY');
    expect(kind(429, 'daily quota exhausted')).toBe('QUOTA_DAILY');
    expect(kind(429, 'spend limit exceeded')).toBe('QUOTA_DAILY');
    expect(kind(429, 'Too many requests: RPM exceeded')).toBe('RATE_MINUTE');
    expect(kind(429, 'TPM exceeded')).toBe('RATE_MINUTE');
    expect(kind(429, 'sesuatu yang tidak dikenal')).toBe('RATE_UNKNOWN');
    expect(kind(503)).toBe('OVERLOADED');
    expect(kind(504)).toBe('GATEWAY_TIMEOUT');
    expect(kind(500)).toBe('OTHER');
    expect(kind(undefined)).toBe('OTHER');
    expect(classifyError(Object.assign(new Error('x'), { name: 'AbortError' })).kind).toBe('CLIENT_TIMEOUT');
  });

  it('bila penanda harian dan menit muncul bersamaan, harian menang (jalur tanpa menunggu)', () => {
    const e = Object.assign(new Error('PerDay and PerMinute'), { status: 429 });
    expect(classifyError(e).kind).toBe('QUOTA_DAILY');
  });

  it('parseRetryAfterMs membaca RetryInfo dan teks "retry in"', () => {
    expect(parseRetryAfterMs(quota429('x', '34s'))).toBe(34_000);
    expect(parseRetryAfterMs('Please retry in 7.5s.')).toBe(7_500);
    expect(parseRetryAfterMs('retry after 2 s')).toBe(2_000);
    expect(parseRetryAfterMs('tanpa info')).toBeUndefined();
  });

  it('planRetry: hanya 503, 504, dan 429 per menit yang boleh diulang', () => {
    const c = (kind: Parameters<typeof planRetry>[0]['kind'], retryAfterMs?: number) =>
      ({ outcome: 'ERROR', detail: '', fatal: false, kind, retryAfterMs }) as Parameters<typeof planRetry>[0];
    expect(planRetry(c('OVERLOADED'), 30_000)).toBe(1_000);
    expect(planRetry(c('GATEWAY_TIMEOUT'), 30_000)).toBe(1_000);
    expect(planRetry(c('RATE_MINUTE', 3_000), 30_000)).toBe(3_000);
    expect(planRetry(c('RATE_MINUTE'), 30_000)).toBe(RETRY_DEFAULTS.rateDefaultWaitMs);
    expect(planRetry(c('RATE_MINUTE', 5_000), 30_000)).toBe(5_000);
    expect(planRetry(c('RATE_MINUTE', 5_001), 30_000)).toBeNull();
    for (const k of ['AUTH', 'QUOTA_DAILY', 'RATE_UNKNOWN', 'CLIENT_TIMEOUT', 'BAD_REQUEST', 'OTHER'] as const) {
      expect(planRetry(c(k), 30_000), k).toBeNull();
    }
    // sisa waktu tidak cukup untuk menunggu dan satu percobaan lagi
    expect(planRetry(c('OVERLOADED'), 2_000)).toBeNull();
  });
});

describe('SCRUM-13: kriteria penerimaan kartu', () => {
  it('429 RPD tersimulasi: fallback langsung tanpa loop dan tanpa menunggu', async () => {
    for (const msg of [
      quota429('GenerateRequestsPerDayPerProjectPerModel-FreeTier'),
      'Quota exceeded for RPD',
      'daily limit',
      'per day limit',
      'spend cap reached',
    ]) {
      const { client, calls } = fake((c) => (c.model === MODEL_DEFAULTS.FALLBACK_1.model ? httpError(429, msg) : ok({ x: 1 })));
      const { provider, sleeps } = lite(client);
      const r = await provider.generateJson(REQ);
      expect(r.ok, msg).toBe(true);
      if (r.ok) expect(r.model).toBe(MODEL_DEFAULTS.FALLBACK_2.model);
      expect(calls, msg).toHaveLength(2); // satu per model, tidak ada pengulangan
      expect(sleeps, msg).toEqual([]);
    }
  });

  it('503 diulang tepat 1x (dengan backoff) lalu pindah model', async () => {
    const { client, calls } = fake((c) => (c.model === MODEL_DEFAULTS.FALLBACK_1.model ? httpError(503) : ok({ x: 1 })));
    const { provider, sleeps } = lite(client);
    const r = await provider.generateJson(REQ);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.model).toBe(MODEL_DEFAULTS.FALLBACK_2.model);
      expect(r.attempts.map((a) => `${a.model}:${a.outcome}`)).toEqual([
        `${MODEL_DEFAULTS.FALLBACK_1.model}:OVERLOADED`,
        `${MODEL_DEFAULTS.FALLBACK_1.model}:OVERLOADED`,
        `${MODEL_DEFAULTS.FALLBACK_2.model}:OK`,
      ]);
    }
    expect(calls.map((c) => c.model)).toEqual([
      MODEL_DEFAULTS.FALLBACK_1.model,
      MODEL_DEFAULTS.FALLBACK_1.model,
      MODEL_DEFAULTS.FALLBACK_2.model,
    ]);
    expect(sleeps).toEqual([RETRY_DEFAULTS.backoffMs]);
  });

  it('503 yang sembuh pada retry: tetap di model yang sama', async () => {
    const { client, calls } = fake((_c, i) => (i === 0 ? httpError(503) : ok({ x: 1 })));
    const { provider } = lite(client);
    const r = await provider.generateJson(REQ);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.model).toBe(MODEL_DEFAULTS.FALLBACK_1.model);
    expect(calls).toHaveLength(2);
  });

  it('504 juga diulang 1x', async () => {
    const { client, calls } = fake((c) => (c.model === MODEL_DEFAULTS.FALLBACK_1.model ? httpError(504) : ok({ x: 1 })));
    const { provider, sleeps } = lite(client);
    await provider.generateJson(REQ);
    expect(calls).toHaveLength(3);
    expect(sleeps).toHaveLength(1);
  });

  it('429 per menit: tunggu Retry-After, 1x retry, lalu pindah model', async () => {
    const { client, calls } = fake((c) =>
      c.model === MODEL_DEFAULTS.FALLBACK_1.model ? httpError(429, quota429('RequestsPerMinute-FreeTier', '3s')) : ok({ x: 1 }),
    );
    const { provider, sleeps } = lite(client);
    const r = await provider.generateJson(REQ);
    expect(r.ok).toBe(true);
    expect(sleeps).toEqual([3_000]);
    expect(calls.map((c) => c.model)).toEqual([
      MODEL_DEFAULTS.FALLBACK_1.model,
      MODEL_DEFAULTS.FALLBACK_1.model,
      MODEL_DEFAULTS.FALLBACK_2.model,
    ]);
  });

  it('429 per menit tanpa info waktu: tunggu bawaan 2 dtk', async () => {
    const { client } = fake((_c, i) => (i === 0 ? httpError(429, 'RPM exceeded') : ok({ x: 1 })));
    const { provider, sleeps } = lite(client);
    await provider.generateJson(REQ);
    expect(sleeps).toEqual([RETRY_DEFAULTS.rateDefaultWaitMs]);
  });

  it('429 per menit dengan permintaan tunggu di atas 5 dtk: langsung pindah model, tidak menunggu', async () => {
    const { client, calls } = fake((c) =>
      c.model === MODEL_DEFAULTS.FALLBACK_1.model ? httpError(429, quota429('RequestsPerMinute-FreeTier', '30s')) : ok({ x: 1 }),
    );
    const { provider, sleeps } = lite(client);
    const r = await provider.generateJson(REQ);
    expect(r.ok).toBe(true);
    expect(sleeps).toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it('400 dan timeout klien tidak pernah diulang pada model yang sama', async () => {
    const a = fake((c) => (c.model === MODEL_DEFAULTS.FALLBACK_1.model ? httpError(400, 'invalid argument') : ok({ x: 1 })));
    const la = lite(a.client);
    await la.provider.generateJson(REQ);
    expect(a.calls).toHaveLength(2);
    expect(la.sleeps).toEqual([]);

    const abort = () => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const b = fake((c) => (c.model === MODEL_DEFAULTS.FALLBACK_1.model ? abort() : ok({ x: 1 })));
    const lb = lite(b.client);
    await lb.provider.generateJson(REQ);
    expect(b.calls).toHaveLength(2);
    expect(lb.sleeps).toEqual([]);
  });

  it('timeout Hydrogen pindah ke Lite dengan total di bawah 20 detik (waktu virtual)', async () => {
    vi.useFakeTimers();
    try {
      const { client, calls } = fake((c) =>
        c.model === MODEL_DEFAULTS.PRIMARY.model ? new Promise<never>(() => {}) : ok({ x: 1 }),
      );
      const provider = createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client });
      const promise = provider.generateJson(REQ);
      await vi.advanceTimersByTimeAsync(MODEL_DEFAULTS.PRIMARY.timeoutMs + 50);
      const r = await promise;
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.model).toBe(MODEL_DEFAULTS.FALLBACK_1.model);
        expect(r.latencyMs).toBeLessThan(20_000);
        expect(r.attempts.map((a) => a.outcome)).toEqual(['TIMEOUT', 'OK']);
      }
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('kasus terburuk tiga model hang tetap berhenti di anggaran waktu total (waktu virtual)', async () => {
    vi.useFakeTimers();
    try {
      const { client } = fake(() => new Promise<never>(() => {}));
      const provider = createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client });
      const promise = provider.generateJson(REQ);
      await vi.advanceTimersByTimeAsync(60_000);
      const r = await promise;
      expect(r.ok).toBe(false);
      // 10 + 8 + 8 = 26 dtk, jauh di bawah anggaran 40 dtk dan maxDuration 60 dtk
      expect(r.latencyMs).toBeLessThanOrEqual(RETRY_DEFAULTS.totalBudgetMs);
      expect(r.attempts.map((a) => a.outcome)).toEqual(['TIMEOUT', 'TIMEOUT', 'TIMEOUT']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('anggaran waktu habis menghentikan rantai: tidak ada percobaan baru', async () => {
    let clock = 0;
    const { client, calls } = fake(() => {
      clock += 9_000; // satu percobaan memakan 9 dtk dari anggaran 10 dtk
      return httpError(429, 'tak dikenal');
    });
    const provider = createGeminiProvider({
      env: { ...ENV, AI_MODE: 'demo' },
      client,
      now: () => clock,
      retry: { totalBudgetMs: 10_000 },
    });
    const r = await provider.generateJson(REQ);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('ALL_MODELS_FAILED');
    expect(calls).toHaveLength(1);
  });

  it('retry tidak dilakukan bila sisa waktu tidak cukup', async () => {
    let clock = 0;
    const { client, calls } = fake(() => {
      clock += 8_000;
      return httpError(503);
    });
    const provider = createGeminiProvider({
      env: ENV,
      client,
      now: () => clock,
      sleep: async () => {},
      retry: { totalBudgetMs: 10_000 },
    });
    await provider.generateJson(REQ);
    // sisa 2 dtk < backoff 1 dtk + minimum percobaan 1,5 dtk: model yang sama TIDAK diulang,
    // tetapi model berikutnya masih boleh dicoba (sisa 2 dtk >= minimum 1,5 dtk)
    expect(calls).toHaveLength(2);
    expect(calls[0].model).not.toBe(calls[1].model);
  });

  it('model yang berhasil tercatat (dasar log modelUsed)', async () => {
    const { client } = fake(() => ok({ x: 1 }));
    const { provider } = lite(client);
    const r = await provider.generateJson(REQ);
    expect(r.ok && r.model).toBe(MODEL_DEFAULTS.FALLBACK_1.model);
    expect(toMetaAttempts(r.attempts)).toEqual([{ model: MODEL_DEFAULTS.FALLBACK_1.model, outcome: 'OK' }]);
  });

  it('SDK retry dimatikan: klien dibuat tanpa httpOptions dan retryOptions', () => {
    const src = readFileSync(resolve(__dirname, 'provider.ts'), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/httpOptions|retryOptions/);
    expect(code).toMatch(/new GoogleGenAI\(\{ apiKey \}\)/);
  });
});

describe('SCRUM-13: temuan QA (403, 429 tanpa penanda, pembatalan, penolakan terlambat)', () => {
  it('403 spesifik model tidak menghentikan rantai: model berikutnya tetap dicoba', async () => {
    const { client, calls } = fake((c) => (c.model === MODEL_DEFAULTS.PRIMARY.model ? httpError(403) : ok({ x: 1 })));
    const r = await createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client, sleep: async () => {} }).generateJson(REQ);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.model).toBe(MODEL_DEFAULTS.FALLBACK_1.model);
    expect(calls).toHaveLength(2); // 403 tidak diulang
  });

  it('403 di SEMUA model: reason tetap AUTH, tiap model dicoba sekali tanpa retry', async () => {
    const { client, calls } = fake(() => httpError(403));
    const r = await createGeminiProvider({ env: { ...ENV, AI_MODE: 'demo' }, client, sleep: async () => {} }).generateJson(REQ);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('AUTH');
    expect(calls).toHaveLength(3);
  });

  it('403 bercampur kegagalan lain: reason ALL_MODELS_FAILED, bukan AUTH', async () => {
    const { client } = fake((c) => (c.model === MODEL_DEFAULTS.FALLBACK_1.model ? httpError(403) : httpError(400, 'bad')));
    const r = await createGeminiProvider({ env: ENV, client, sleep: async () => {} }).generateJson(REQ);
    if (!r.ok) expect(r.reason).toBe('ALL_MODELS_FAILED');
  });

  it('429 tanpa penanda harian atau menit tetapi dengan waktu tunggu pendek: 1x retry', async () => {
    const body = JSON.stringify({ error: { code: 429, message: 'Resource exhausted. Please retry in 3s.', status: 'RESOURCE_EXHAUSTED' } });
    const { client, calls } = fake((_c, i) => (i === 0 ? httpError(429, body) : ok({ x: 1 })));
    const { provider, sleeps } = lite(client);
    const r = await provider.generateJson(REQ);
    expect(r.ok).toBe(true);
    expect(sleeps).toEqual([3_000]);
    expect(calls).toHaveLength(2);
    // tanpa waktu tunggu sama sekali atau terlalu lama: langsung model berikutnya
    const none = fake((c) => (c.model === MODEL_DEFAULTS.FALLBACK_1.model ? httpError(429, 'x') : ok({ x: 1 })));
    const l2 = lite(none.client);
    await l2.provider.generateJson(REQ);
    expect(l2.sleeps).toEqual([]);
  });

  it('sinyal dibatalkan sebelum mulai: tidak ada panggilan ke model', async () => {
    const { client, calls } = fake(() => ok({ x: 1 }));
    const ctl = new AbortController();
    ctl.abort();
    const r = await lite(client).provider.generateJson({ ...REQ, signal: ctl.signal });
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('sinyal dibatalkan saat model bekerja: panggilan diputus dan tidak ada model berikutnya', async () => {
    const ctl = new AbortController();
    const { client, calls } = fake(
      (call) =>
        new Promise<never>((_resolve, reject) => {
          const sig = (call.config as { abortSignal?: AbortSignal }).abortSignal;
          sig?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
          setTimeout(() => ctl.abort(), 5);
        }),
    );
    const r = await lite(client).provider.generateJson({ ...REQ, signal: ctl.signal });
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('budgetMs per permintaan membatasi rantai lebih ketat dari anggaran bawaan', async () => {
    let clock = 0;
    const { client, calls } = fake(() => {
      clock += 3_000;
      return httpError(400, 'bad');
    });
    const provider = createGeminiProvider({ env: ENV, client, now: () => clock });
    await provider.generateJson({ ...REQ, budgetMs: 4_000 });
    // percobaan pertama memakan 3 dtk dari 4 dtk, sisa 1 dtk < minimum 1,5 dtk: berhenti
    expect(calls).toHaveLength(1);
  });

  it('penolakan terlambat dari panggilan yang sudah kalah deadline tidak menjadi unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const handler = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', handler);
    try {
      const chain: ModelStep[] = [{ role: 'FALLBACK_1', model: 'm1', thinkingLevel: 'minimal', timeoutMs: 20 }];
      const { client } = fake(
        () => new Promise<never>((_r, reject) => setTimeout(() => reject(Object.assign(new Error('late'), { name: 'AbortError' })), 60)),
      );
      const r = await createGeminiProvider({ env: ENV, client, chain }).generateJson(REQ);
      expect(r.ok).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 120)); // tunggu penolakan terlambat terjadi
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', handler);
    }
  });
});
