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
  /** Cek dan catat batas per IP saja (sebelum validasi berat), tanpa memakan jatah global. */
  checkIp?(key: string): RateDecision;
  /** Cek dan catat batas global saja (tepat sebelum memanggil penyedia AI). */
  checkGlobal?(): RateDecision;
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

  function pruneBuckets(t: number): void {
    if (buckets.size <= MAX_TRACKED_KEYS) return;
    for (const [k, b] of buckets) {
      if (t >= b.resetAt) buckets.delete(k);
    }
    // Pertahankan IP yang sedang aktif diblokir: gusur entri lama yang belum kena blokir dulu
    if (buckets.size > MAX_TRACKED_KEYS) {
      const targetSize = MAX_TRACKED_KEYS - Math.max(1, Math.floor(MAX_TRACKED_KEYS / 8));
      for (const [k, b] of buckets) {
        if (buckets.size <= targetSize) break;
        if (b.count < options.perIp) buckets.delete(k);
      }
      for (const k of buckets.keys()) {
        if (buckets.size <= targetSize) break;
        buckets.delete(k);
      }
    }
  }

  function touchIpBucket(key: string, t: number): Bucket {
    pruneBuckets(t);
    const existing = buckets.get(key);
    let ipBucket: Bucket;
    if (existing) {
      // Segarkan posisi entri di Map agar IP yang aktif tidak tergusur lebih dulu
      buckets.delete(key);
      ipBucket = existing;
    } else {
      ipBucket = { count: 0, resetAt: 0 };
    }
    buckets.set(key, ipBucket);
    return ipBucket;
  }

  return {
    check(key: string): RateDecision {
      const t = now();
      const ipBucket = touchIpBucket(key, t);

      const ipWait = take(ipBucket, options.perIp, t);
      if (ipWait !== null) return { allowed: false, retryAfterSec: ipWait, scope: 'ip' };
      const globalWait = take(globalBucket, options.global, t);
      if (globalWait !== null) return { allowed: false, retryAfterSec: globalWait, scope: 'global' };

      ipBucket.count += 1;
      globalBucket.count += 1;
      return { allowed: true };
    },
    checkIp(key: string): RateDecision {
      const t = now();
      const ipBucket = touchIpBucket(key, t);
      const ipWait = take(ipBucket, options.perIp, t);
      if (ipWait !== null) return { allowed: false, retryAfterSec: ipWait, scope: 'ip' };
      ipBucket.count += 1;
      return { allowed: true };
    },
    checkGlobal(): RateDecision {
      const t = now();
      const globalWait = take(globalBucket, options.global, t);
      if (globalWait !== null) return { allowed: false, retryAfterSec: globalWait, scope: 'global' };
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
