/**
 * Rate limit sederhana di memori untuk /api/extract: batas per IP dan batas global per jendela waktu.
 *
 * Catatan jujur: di serverless, memori tidak dibagi antar instance dan hilang saat instance mati,
 * jadi ini pengaman kasar (menahan satu klien yang menembak terus, melindungi kuota API), bukan
 * jaminan. Perlindungan kuota yang sebenarnya adalah memisahkan key dev dan key demo.
 * Batas sengaja longgar supaya banyak juri di satu jaringan WiFi tidak saling memblokir.
 */

export interface RateLimiterOptions {
  windowMs: number;
  perIp: number;
  global: number;
  now?: () => number;
}

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSec: number; scope: 'ip' | 'global' };

export interface RateLimiter {
  check(key: string): RateDecision;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_TRACKED_KEYS = 2_000;

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const now = options.now ?? Date.now;
  const buckets = new Map<string, Bucket>();
  const globalBucket: Bucket = { count: 0, resetAt: 0 };

  function take(bucket: Bucket, limit: number, t: number): number | null {
    if (t >= bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = t + options.windowMs;
    }
    if (bucket.count >= limit) return Math.max(1, Math.ceil((bucket.resetAt - t) / 1000));
    return null;
  }

  return {
    check(key: string): RateDecision {
      const t = now();
      // Bersihkan jendela yang sudah lewat agar peta tidak membesar tanpa batas
      if (buckets.size > MAX_TRACKED_KEYS) {
        for (const [k, b] of buckets) if (t >= b.resetAt) buckets.delete(k);
        if (buckets.size > MAX_TRACKED_KEYS) buckets.clear();
      }
      const ipBucket = buckets.get(key) ?? { count: 0, resetAt: 0 };
      buckets.set(key, ipBucket);

      const ipWait = take(ipBucket, options.perIp, t);
      if (ipWait !== null) return { allowed: false, retryAfterSec: ipWait, scope: 'ip' };
      const globalWait = take(globalBucket, options.global, t);
      if (globalWait !== null) return { allowed: false, retryAfterSec: globalWait, scope: 'global' };

      ipBucket.count += 1;
      globalBucket.count += 1;
      return { allowed: true };
    },
  };
}

/** IP klien dari header proksi. Di Vercel header ini diisi platform, bukan klien. */
export function clientIp(headers: Headers): string {
  const real = headers.get('x-real-ip')?.trim();
  if (real) return real;
  const first = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return first || 'unknown';
}
