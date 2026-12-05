import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from '@google/genai';
import type { ExtractMeta } from '../../types/notarasa';

/**
 * Adapter AI (SCRUM-11). File ini adalah SATU-SATUNYA tempat yang boleh memuat nama
 * model, thinkingLevel, dan timeout. Kode lain memanggil `createProvider()` dan tidak
 * pernah menulis string model sendiri (dijaga oleh provider.test.ts).
 *
 * Mode (satu flag config, env AI_MODE):
 *  - "lite" (DEFAULT, untuk latihan dan retry): Fallback 1, lalu Fallback 2.
 *  - "demo" (hanya demo utama): Primary, lalu Fallback 1, lalu Fallback 2.
 * Lapis terakhir (form manual) bukan model: pemanggil mendapat ok:false dan membuka
 * Langkah 2 mode edit. generateJson tidak pernah melempar error.
 *
 * Aturan teknis (hasil verifikasi dokumen resmi 2026-12-05):
 *  - Model generasi 4 menolak thinkingLevel "minimal" dengan error 400, jadi otomatis
 *    dinaikkan ke "low" bila dikonfigurasi salah lewat env.
 *  - Default thinking generasi 4 adalah "high" (lambat), jadi level SELALU dikirim eksplisit.
 *  - Jangan kirim thinkingBudget, temperature, top_p, top_k (diabaikan atau 400).
 *  - Fail-fast: kegagalan satu model langsung lanjut ke model berikutnya, tanpa retry
 *    ke model yang sama. abortSignal hanya membatalkan di sisi klien (kuota tetap terpakai).
 *  - API key hanya dibaca dari env GEMINI_API_KEY. Jangan hardcode, jangan commit,
 *    jangan masuk log atau pesan error (selalu lewat redact()).
 */

export type AiMode = 'lite' | 'demo';
export type ThinkingSetting = 'minimal' | 'low';
export type ModelRole = 'PRIMARY' | 'FALLBACK_1' | 'FALLBACK_2';
export type EnvLike = Record<string, string | undefined>;

export interface ModelStep {
  role: ModelRole;
  model: string;
  thinkingLevel: ThinkingSetting;
  timeoutMs: number;
}

/** Konfigurasi bawaan. Nama model bisa ditimpa lewat env, level dan timeout tetap di sini. */
export const MODEL_DEFAULTS: Readonly<Record<ModelRole, Omit<ModelStep, 'role'>>> = {
  PRIMARY: { model: 'gemini-4-hydrogen', thinkingLevel: 'low', timeoutMs: 10_000 },
  FALLBACK_1: { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 8_000 },
  FALLBACK_2: { model: 'gemini-3.6-flash', thinkingLevel: 'low', timeoutMs: 8_000 },
};

const ENV_MODEL_KEY: Readonly<Record<ModelRole, string>> = {
  PRIMARY: 'AI_PRIMARY_MODEL',
  FALLBACK_1: 'AI_FALLBACK_1_MODEL',
  FALLBACK_2: 'AI_FALLBACK_2_MODEL',
};

/** Satu flag config: AI_MODE=demo mengaktifkan Primary. Selain itu (termasuk kosong) = lite. */
export function getAiMode(env: EnvLike = process.env): AiMode {
  return env.AI_MODE?.trim().toLowerCase() === 'demo' ? 'demo' : 'lite';
}

function resolveStep(role: ModelRole, env: EnvLike): ModelStep {
  const def = MODEL_DEFAULTS[role];
  const model = env[ENV_MODEL_KEY[role]]?.trim() || def.model;
  // Generasi 4 menolak "minimal" (400): paksa ke "low".
  const thinkingLevel: ThinkingSetting =
    def.thinkingLevel === 'minimal' && /gemini-4/i.test(model) ? 'low' : def.thinkingLevel;
  return { role, model, thinkingLevel, timeoutMs: def.timeoutMs };
}

/** Urutan model yang dicoba, sesuai mode. */
export function getModelChain(env: EnvLike = process.env): ModelStep[] {
  const roles: ModelRole[] =
    getAiMode(env) === 'demo' ? ['PRIMARY', 'FALLBACK_1', 'FALLBACK_2'] : ['FALLBACK_1', 'FALLBACK_2'];
  return roles.map((r) => resolveStep(r, env));
}

// ---------------------------------------------------------------------------
// Antarmuka adapter (slot untuk penyedia lain, contoh Telkom AI)
// ---------------------------------------------------------------------------

export type AiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export interface GenerateRequest<T> {
  systemInstruction: string;
  /** Teks dan media (screenshot, nota, VN). Media dikirim inline base64. */
  parts: AiPart[];
  /** JSON Schema keluaran, contoh z.toJSONSchema(ExtractSchema). */
  jsonSchema: Record<string, unknown>;
  /** Validasi hasil (contoh ExtractSchema.parse). Jika melempar, model berikutnya dicoba. */
  parse?: (json: unknown) => T;
}

export type AttemptOutcome = ExtractMeta['attempts'][number]['outcome'];

export interface AttemptRecord {
  model: string;
  outcome: AttemptOutcome;
  ms: number;
  /** Detail singkat tanpa rahasia, contoh "HTTP 429" atau "INVALID_JSON". */
  detail?: string;
}

export type AiFailureReason =
  | 'NO_API_KEY'
  | 'AUTH'
  | 'ALL_MODELS_FAILED'
  | 'PROVIDER_NOT_CONFIGURED';

export type GenerateResult<T> =
  | { ok: true; data: T; model: string; attempts: AttemptRecord[]; latencyMs: number }
  | { ok: false; reason: AiFailureReason; message: string; attempts: AttemptRecord[]; latencyMs: number };

export interface AIProvider {
  readonly name: string;
  /** Tidak pernah melempar. Kegagalan dikembalikan sebagai ok:false. */
  generateJson<T = unknown>(req: GenerateRequest<T>): Promise<GenerateResult<T>>;
}

/** Bentuk klien yang dipakai provider. Aslinya GoogleGenAI, di test diganti fake. */
export type GenAiClient = { models: Pick<GoogleGenAI['models'], 'generateContent'> };

/** Bentuk ExtractMeta.attempts dari catatan percobaan. */
export function toMetaAttempts(attempts: AttemptRecord[]): ExtractMeta['attempts'] {
  return attempts.map((a) => ({ model: a.model, outcome: a.outcome }));
}

// ---------------------------------------------------------------------------
// Implementasi Gemini
// ---------------------------------------------------------------------------

/** Hapus API key dari teks apa pun sebelum dicatat atau dikembalikan. */
export function redact(text: string, secret: string | undefined): string {
  if (!secret) return text;
  return text.split(secret).join('***');
}

/** Gemini tidak membutuhkan "$schema". Dibuang di akar supaya tidak jadi sumber 400. */
export function prepareSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...schema };
  delete copy.$schema;
  return copy;
}

class DeadlineError extends Error {
  constructor() {
    super('deadline');
    this.name = 'DeadlineError';
  }
}

function statusOf(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const s = (err as { status: unknown }).status;
    if (typeof s === 'number') return s;
  }
  return undefined;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Ubah error SDK menjadi hasil percobaan. fatal = semua model akan gagal sama (kunci salah). */
export function classifyError(err: unknown): { outcome: AttemptOutcome; detail: string; fatal: boolean } {
  const status = statusOf(err);
  const msg = messageOf(err);
  const name = err instanceof Error ? err.name : '';

  if (err instanceof DeadlineError || name === 'AbortError' || name === 'TimeoutError') {
    return { outcome: 'TIMEOUT', detail: 'timeout klien', fatal: false };
  }
  // Kunci salah: Google membalas 400 API_KEY_INVALID, atau 401/403
  if (status === 401 || status === 403 || /API[_ ]KEY[_ ]?(NOT )?(VALID|INVALID)|API key not valid/i.test(msg)) {
    return { outcome: 'ERROR', detail: `HTTP ${status ?? 400} auth`, fatal: true };
  }
  if (status === 429) return { outcome: 'RATE_LIMIT', detail: 'HTTP 429', fatal: false };
  if (status === 503) return { outcome: 'OVERLOADED', detail: 'HTTP 503', fatal: false };
  if (status === 504) return { outcome: 'TIMEOUT', detail: 'HTTP 504', fatal: false };
  return { outcome: 'ERROR', detail: status ? `HTTP ${status}` : 'error tidak dikenal', fatal: false };
}

function levelOf(setting: ThinkingSetting): ThinkingLevel {
  return setting === 'low' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL;
}

export interface GeminiProviderOptions {
  env?: EnvLike;
  /** Klien siap pakai (untuk test). Default dibuat dari GEMINI_API_KEY. */
  client?: GenAiClient;
  /** Timpa urutan model (untuk test, contoh timeout sangat pendek). */
  chain?: ModelStep[];
}

export function createGeminiProvider(options: GeminiProviderOptions = {}): AIProvider {
  const env = options.env ?? process.env;

  return {
    name: 'gemini',
    async generateJson<T = unknown>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
      const started = Date.now();
      const attempts: AttemptRecord[] = [];
      const apiKey = env.GEMINI_API_KEY?.trim();
      const fail = (reason: AiFailureReason, message: string): GenerateResult<T> => ({
        ok: false,
        reason,
        message: redact(message, apiKey),
        attempts,
        latencyMs: Date.now() - started,
      });

      let client = options.client;
      if (!client) {
        if (!apiKey) return fail('NO_API_KEY', 'GEMINI_API_KEY belum diisi di env.');
        client = new GoogleGenAI({ apiKey });
      }

      const chain = options.chain ?? getModelChain(env);
      const schema = prepareSchema(req.jsonSchema);

      for (const step of chain) {
        const t0 = Date.now();
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new DeadlineError());
          }, step.timeoutMs);
        });

        const config: GenerateContentConfig = {
          systemInstruction: req.systemInstruction,
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
          thinkingConfig: { thinkingLevel: levelOf(step.thinkingLevel) },
          abortSignal: controller.signal,
        };

        try {
          const response = await Promise.race([
            client.models.generateContent({
              model: step.model,
              contents: [{ role: 'user', parts: req.parts }],
              config,
            }),
            deadline,
          ]);
          clearTimeout(timer);

          const text = response.text;
          if (!text) {
            attempts.push({ model: step.model, outcome: 'ERROR', ms: Date.now() - t0, detail: 'EMPTY_RESPONSE' });
            continue;
          }
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            attempts.push({ model: step.model, outcome: 'ERROR', ms: Date.now() - t0, detail: 'INVALID_JSON' });
            continue;
          }
          let data: T;
          try {
            data = req.parse ? req.parse(json) : (json as T);
          } catch {
            attempts.push({ model: step.model, outcome: 'ERROR', ms: Date.now() - t0, detail: 'SCHEMA_MISMATCH' });
            continue;
          }
          attempts.push({ model: step.model, outcome: 'OK', ms: Date.now() - t0 });
          return { ok: true, data, model: step.model, attempts, latencyMs: Date.now() - started };
        } catch (err) {
          clearTimeout(timer);
          const c = classifyError(err);
          attempts.push({ model: step.model, outcome: c.outcome, ms: Date.now() - t0, detail: c.detail });
          if (c.fatal) {
            return fail('AUTH', 'API key ditolak oleh penyedia. Cek GEMINI_API_KEY.');
          }
        }
      }

      return fail('ALL_MODELS_FAILED', 'Semua model gagal. Buka Langkah 2 dalam mode edit manual.');
    },
  };
}

// ---------------------------------------------------------------------------
// Slot Telkom AI (belum diimplementasi)
// ---------------------------------------------------------------------------

/**
 * Slot untuk Telkom AI Connect. Sengaja belum terhubung: mengembalikan ok:false
 * supaya alur jatuh ke form manual, bukan melempar error.
 */
export function createTelkomProvider(): AIProvider {
  return {
    name: 'telkom',
    async generateJson<T = unknown>(): Promise<GenerateResult<T>> {
      return {
        ok: false,
        reason: 'PROVIDER_NOT_CONFIGURED',
        message: 'Adapter Telkom AI belum dikonfigurasi.',
        attempts: [],
        latencyMs: 0,
      };
    },
  };
}

/** Pilih penyedia dari env AI_PROVIDER ("gemini" default, "telkom" slot kosong). */
export function createProvider(options: GeminiProviderOptions = {}): AIProvider {
  const env = options.env ?? process.env;
  return env.AI_PROVIDER?.trim().toLowerCase() === 'telkom'
    ? createTelkomProvider()
    : createGeminiProvider(options);
}
