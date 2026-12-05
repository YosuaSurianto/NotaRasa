import { describe, expect, it } from 'vitest';
import { clientIp, createRateLimiter } from './rateLimit';

function limiter(over: Partial<Parameters<typeof createRateLimiter>[0]> = {}) {
  let t = 1_000;
  const rl = createRateLimiter({ windowMs: 60_000, perIp: 3, global: 5, now: () => t, ...over });
  return { rl, advance: (ms: number) => (t += ms) };
}

describe('rate limiter', () => {
  it('mengizinkan sampai batas per IP lalu menolak dengan Retry-After', () => {
    const { rl, advance } = limiter();
    for (let i = 0; i < 3; i++) expect(rl.check('1.1.1.1')).toEqual({ allowed: true });
    advance(10_000);
    const d = rl.check('1.1.1.1');
    expect(d).toMatchObject({ allowed: false, scope: 'ip' });
    if (!d.allowed) expect(d.retryAfterSec).toBe(50);
  });

  it('IP berbeda punya jatah sendiri', () => {
    const { rl } = limiter();
    for (let i = 0; i < 3; i++) rl.check('1.1.1.1');
    expect(rl.check('1.1.1.1').allowed).toBe(false);
    expect(rl.check('2.2.2.2').allowed).toBe(true);
  });

  it('batas global berlaku lintas IP', () => {
    const { rl } = limiter();
    for (let i = 0; i < 5; i++) expect(rl.check(`10.0.0.${i}`).allowed).toBe(true);
    expect(rl.check('10.0.0.99')).toMatchObject({ allowed: false, scope: 'global' });
  });

  it('jendela baru setelah waktu lewat', () => {
    const { rl, advance } = limiter();
    for (let i = 0; i < 3; i++) rl.check('1.1.1.1');
    expect(rl.check('1.1.1.1').allowed).toBe(false);
    advance(60_001);
    expect(rl.check('1.1.1.1').allowed).toBe(true);
  });

  it('permintaan yang ditolak per IP tidak memakan jatah global', () => {
    const { rl } = limiter({ perIp: 1, global: 3 });
    expect(rl.check('a').allowed).toBe(true);
    for (let i = 0; i < 10; i++) rl.check('a'); // ditolak
    expect(rl.check('b').allowed).toBe(true);
    expect(rl.check('c').allowed).toBe(true);
    expect(rl.check('d').allowed).toBe(false); // jatah global 3 baru habis oleh a, b, c
  });

  it('peta tidak membesar tanpa batas', () => {
    const { rl, advance } = limiter({ perIp: 100, global: 1_000_000 });
    for (let i = 0; i < 2_500; i++) rl.check(`ip-${i}`);
    advance(120_000);
    expect(rl.check('baru').allowed).toBe(true);
  });
});

describe('clientIp', () => {
  it('memakai x-real-ip, lalu entri pertama x-forwarded-for, lalu unknown', () => {
    expect(clientIp(new Headers({ 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1' }))).toBe('9.9.9.9');
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2' }))).toBe('1.1.1.1');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});
