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
 *  - Retry (SCRUM-13), maksimal 1x per model, SDK retry sengaja mati (httpOptions.retryOptions
 *    tidak pernah diisi, jadi satu panggilan SDK = satu request):
 *      400, 401, 403        : tanpa retry. 401 dan API key invalid menghentikan seluruh rantai.
 *                             403 dan 400 lain lanjut ke model berikutnya (bisa spesifik model,
 *                             contoh Hydrogen menolak thinkingLevel atau akses preview). Bila
 *                             SEMUA percobaan berakhir 403, hasil akhirnya reason AUTH.
 *      429 tanpa penanda harian/menit tetapi dengan waktu tunggu <= 5 dtk: 1x retry.
 *      429 harian (RPD, per day, spend) atau jenis tak dikenal: langsung model berikutnya.
 *      429 per menit (RPM, TPM) : tunggu Retry-After, 1x retry, lalu model berikutnya. Bila
 *                             penyedia meminta tunggu lebih dari 5 detik, retry pasti gagal, jadi
 *                             langsung model berikutnya.
 *      503, 504             : backoff 1 dtk, 1x retry, lalu model berikutnya.
 *      Timeout klien (AbortError): langsung model berikutnya, tidak pernah retry model yang sama.
 *    Seluruh rantai dibatasi anggaran waktu total supaya muat di maxDuration route.
 *    abortSignal hanya membatalkan di sisi klien (kuota tetap terpakai).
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
  /** Anggaran waktu untuk permintaan ini (ms), bila lebih kecil dari anggaran bawaan. Route mengisi sisa waktu setelah upload. */
  budgetMs?: number;
  /** Pembatalan dari pemanggil (contoh klien memutus koneksi): rantai berhenti, tidak ada percobaan baru. */
  signal?: AbortSignal;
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

export type ErrorKind =
  | 'AUTH'
  | 'QUOTA_DAILY'
  | 'RATE_MINUTE'
  | 'RATE_UNKNOWN'
  | 'OVERLOADED'
  | 'GATEWAY_TIMEOUT'
  | 'CLIENT_TIMEOUT'
  | 'BAD_REQUEST'
  | 'OTHER';

export interface ClassifiedError {
  outcome: AttemptOutcome;
  detail: string;
  /** true = semua model akan gagal sama (kunci salah), hentikan seluruh rantai. */
  fatal: boolean;
  kind: ErrorKind;
  /** Waktu tunggu yang diminta penyedia (RetryInfo atau "retry in Ns"), dalam ms. */
  retryAfterMs?: number;
}

// Penanda kuota harian: kartu SCRUM-13 menyebut daily, RPD, per day, spend.
const DAILY_QUOTA_RE = /per[\s_-]?day|daily|\brpd\b|\bspend|quota_exceeded/i;
// Penanda batas per menit: RPM, TPM, per minute.
const MINUTE_RATE_RE = /per[\s_-]?minute|\brpm\b|\btpm\b|per[\s_-]?second|rate_limit_exceeded/i;

/** Ambil waktu tunggu dari body error Gemini. Header Retry-After tidak terbaca lewat SDK. */
export function parseRetryAfterMs(msg: string): number | undefined {
  const m =
    msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i) ??
    msg.match(/retry (?:in|after)\s+(\d+(?:\.\d+)?)\s*s/i);
  if (!m) return undefined;
  const sec = Number(m[1]);
  return Number.isFinite(sec) && sec >= 0 ? Math.ceil(sec * 1000) : undefined;
}

/** Ubah error SDK menjadi hasil percobaan beserta jenisnya (menentukan boleh retry atau tidak). */
export function classifyError(err: unknown): ClassifiedError {
  const status = statusOf(err);
  const msg = messageOf(err);
  const name = err instanceof Error ? err.name : '';

  if (err instanceof DeadlineError || name === 'AbortError' || name === 'TimeoutError') {
    return { outcome: 'TIMEOUT', detail: 'timeout klien', fatal: false, kind: 'CLIENT_TIMEOUT' };
  }
  // Kunci salah (401 atau 400 API_KEY_INVALID): semua model gagal sama, hentikan rantai
  if (status === 401 || /API[_ ]KEY[_ ]?(NOT )?(VALID|INVALID)|API key not valid/i.test(msg)) {
    return { outcome: 'ERROR', detail: `HTTP ${status ?? 400} auth`, fatal: true, kind: 'AUTH' };
  }
  // 403 bisa spesifik model (akses preview belum diberikan), jadi tidak menghentikan rantai.
  // Tanpa retry. Bila SEMUA percobaan berakhir 403, hasil akhirnya tetap reason AUTH.
  if (status === 403) {
    return { outcome: 'ERROR', detail: 'HTTP 403 auth', fatal: false, kind: 'AUTH' };
  }
  if (status === 429) {
    const retryAfterMs = parseRetryAfterMs(msg);
    // Harian dicek lebih dulu: bila kedua penanda muncul, anggap harian (jalur aman, tanpa menunggu)
    if (DAILY_QUOTA_RE.test(msg)) {
      return { outcome: 'RATE_LIMIT', detail: 'HTTP 429 kuota harian', fatal: false, kind: 'QUOTA_DAILY', retryAfterMs };
    }
    if (MINUTE_RATE_RE.test(msg)) {
      return { outcome: 'RATE_LIMIT', detail: 'HTTP 429 per menit', fatal: false, kind: 'RATE_MINUTE', retryAfterMs };
    }
    return { outcome: 'RATE_LIMIT', detail: 'HTTP 429', fatal: false, kind: 'RATE_UNKNOWN', retryAfterMs };
  }
  if (status === 503) return { outcome: 'OVERLOADED', detail: 'HTTP 503', fatal: false, kind: 'OVERLOADED' };
  if (status === 504) return { outcome: 'TIMEOUT', detail: 'HTTP 504', fatal: false, kind: 'GATEWAY_TIMEOUT' };
  if (status === 400) return { outcome: 'ERROR', detail: 'HTTP 400', fatal: false, kind: 'BAD_REQUEST' };
  return {
    outcome: 'ERROR',
    detail: status ? `HTTP ${status}` : 'error tidak dikenal',
    fatal: false,
    kind: 'OTHER',
  };
}

// ---------------------------------------------------------------------------
// Kebijakan retry dan anggaran waktu (SCRUM-13)
// ---------------------------------------------------------------------------

export interface RetryPolicy {
  /** Jeda sebelum retry 503 atau 504. */
  backoffMs: number;
  /** Batas atas tunggu 429 per menit. Lebih lama dari ini, langsung model berikutnya. */
  rateMaxWaitMs: number;
  /** Tunggu 429 per menit bila penyedia tidak menyebut waktu. */
  rateDefaultWaitMs: number;
  /** Anggaran waktu seluruh rantai. Route memakai maxDuration 60 dtk, sisanya untuk baca upload. */
  totalBudgetMs: number;
  /** Sisa waktu minimum agar satu percobaan baru masih layak dimulai. */
  minAttemptMs: number;
}

export const RETRY_DEFAULTS: Readonly<RetryPolicy> = {
  backoffMs: 1_000,
  rateMaxWaitMs: 5_000,
  rateDefaultWaitMs: 2_000,
  totalBudgetMs: 40_000,
  minAttemptMs: 1_500,
};

/** Berapa ms menunggu sebelum retry model yang sama, atau null bila tidak boleh retry. */
export function planRetry(c: ClassifiedError, remainingMs: number, policy: RetryPolicy = RETRY_DEFAULTS): number | null {
  let wait: number | null = null;
  switch (c.kind) {
    case 'OVERLOADED':
    case 'GATEWAY_TIMEOUT':
      wait = policy.backoffMs;
      break;
    case 'RATE_MINUTE': {
      const asked = c.retryAfterMs ?? policy.rateDefaultWaitMs;
      wait = asked <= policy.rateMaxWaitMs ? asked : null;
      break;
    }
    case 'RATE_UNKNOWN':
      // Tanpa penanda harian atau menit: hanya diulang bila penyedia sendiri meminta tunggu singkat
      wait = c.retryAfterMs !== undefined && c.retryAfterMs <= policy.rateMaxWaitMs ? c.retryAfterMs : null;
      break;
    default:
      wait = null; // AUTH, harian, timeout klien, 400, lainnya
  }
  if (wait === null) return null;
  // Setelah menunggu, harus masih ada waktu untuk satu percobaan penuh
  return wait + policy.minAttemptMs <= remainingMs ? wait : null;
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
  /** Timpa sebagian kebijakan retry dan anggaran waktu. */
  retry?: Partial<RetryPolicy>;
  /** Untuk test: pengganti setTimeout dan jam. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createGeminiProvider(options: GeminiProviderOptions = {}): AIProvider {
  const env = options.env ?? process.env;
  const policy: RetryPolicy = { ...RETRY_DEFAULTS, ...options.retry };
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? Date.now;

  return {
    name: 'gemini',
    async generateJson<T = unknown>(req: GenerateRequest<T>): Promise<GenerateResult<T>> {
      const started = now();
      const elapsed = () => now() - started;
      const attempts: AttemptRecord[] = [];
      const apiKey = env.GEMINI_API_KEY?.trim();
      const fail = (reason: AiFailureReason, message: string): GenerateResult<T> => ({
        ok: false,
        reason,
        message: redact(message, apiKey),
        attempts,
        latencyMs: elapsed(),
      });

      let client = options.client;
      if (!client) {
        if (!apiKey) return fail('NO_API_KEY', 'GEMINI_API_KEY belum diisi di env.');
        // Sengaja TANPA httpOptions.retryOptions: satu panggilan SDK = satu request.
        client = new GoogleGenAI({ apiKey });
      }

      const chain = options.chain ?? getModelChain(env);
      const schema = prepareSchema(req.jsonSchema);
      const budgetMs = Math.min(policy.totalBudgetMs, req.budgetMs ?? Number.POSITIVE_INFINITY);
      let authFailure = false;
      let otherFailure = false;

      for (const step of chain) {
        let retried = false;
        // Satu model: percobaan pertama, lalu paling banyak satu retry (lihat planRetry)
        for (;;) {
          if (req.signal?.aborted) {
            return fail('ALL_MODELS_FAILED', 'Permintaan dibatalkan.');
          }
          const remaining = budgetMs - elapsed();
          if (remaining < policy.minAttemptMs) {
            return fail('ALL_MODELS_FAILED', 'Waktu habis sebelum ada model yang berhasil. Buka Langkah 2 dalam mode edit manual.');
          }
          const timeoutMs = Math.min(step.timeoutMs, remaining);
          const t0 = now();
          const controller = new AbortController();
          const onCallerAbort = () => controller.abort();
          req.signal?.addEventListener('abort', onCallerAbort, { once: true });
          let timer: ReturnType<typeof setTimeout> | undefined;
          const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              reject(new DeadlineError());
            }, timeoutMs);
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
              attempts.push({ model: step.model, outcome: 'ERROR', ms: now() - t0, detail: 'EMPTY_RESPONSE' });
              otherFailure = true;
              break; // model berikutnya, tanpa retry
            }
            let json: unknown;
            try {
              json = JSON.parse(text);
            } catch {
              attempts.push({ model: step.model, outcome: 'ERROR', ms: now() - t0, detail: 'INVALID_JSON' });
              otherFailure = true;
              break;
            }
            let data: T;
            try {
              data = req.parse ? req.parse(json) : (json as T);
            } catch {
              attempts.push({ model: step.model, outcome: 'ERROR', ms: now() - t0, detail: 'SCHEMA_MISMATCH' });
              otherFailure = true;
              break;
            }
            attempts.push({ model: step.model, outcome: 'OK', ms: now() - t0 });
            return { ok: true, data, model: step.model, attempts, latencyMs: elapsed() };
          } catch (err) {
            clearTimeout(timer);
            const c = classifyError(err);
            attempts.push({ model: step.model, outcome: c.outcome, ms: now() - t0, detail: c.detail });
            if (c.fatal) {
              return fail('AUTH', 'API key ditolak oleh penyedia. Cek GEMINI_API_KEY.');
            }
            if (c.kind === 'AUTH') authFailure = true;
            else otherFailure = true;
            const wait = retried || req.signal?.aborted ? null : planRetry(c, budgetMs - elapsed(), policy);
            if (wait === null) break; // model berikutnya
            retried = true;
            await sleep(wait);
          } finally {
            req.signal?.removeEventListener('abort', onCallerAbort);
          }
        }
      }

      if (authFailure && !otherFailure) {
        return fail('AUTH', 'Akses ke semua model ditolak (403). Cek GEMINI_API_KEY dan izin project.');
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
