import { afterEach, describe, expect, it } from 'vitest';
import { DEMO_PRESETS } from '../../data/demoPresets';
import type { StorageLike } from '../storage';
import {
  DEMO_INPUT_PRESETS,
  MAX_CLIENT_CACHE_ENTRIES,
  clearClientExtractCache,
  computeCanonicalInputHash,
  getCachedExtraction,
  getMemoryCacheSize,
  lookupPresetCache,
  setCachedExtraction,
} from './cache';

function createMockStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('cache.ts: preset cache 0 kuota (<200ms) + SHA-256 client cache', () => {
  afterEach(() => {
    clearClientExtractCache();
  });

  it('DEMO_INPUT_PRESETS diturunkan dari DEMO_PRESETS dengan 2 preset sinkron', () => {
    expect(DEMO_INPUT_PRESETS).toHaveLength(DEMO_PRESETS.length);
    expect(DEMO_INPUT_PRESETS.map((p) => p.id)).toEqual(DEMO_PRESETS.map((p) => p.id));
  });

  it('lookupPresetCache klik kedua < 200ms, 0 kuota, dan tidak memutasi sumber', () => {
    const first = lookupPresetCache({
      rawChat: DEMO_PRESETS[0].chatText,
      hasAttachments: false,
    });
    expect(first?.id).toBe('demo-ayam-bakar-50-box');

    const t0 = performance.now();
    const second = lookupPresetCache({
      rawChat: DEMO_PRESETS[1].chatText,
      hasAttachments: false,
    });
    const elapsedMs = performance.now() - t0;

    expect(second?.id).toBe('demo-snack-box-75');
    expect(elapsedMs).toBeLessThan(200);

    // Mutasi hasil tidak boleh mengubah DEMO_PRESETS
    if (first) {
      first.extraction.quantity.value = 123;
    }
    const checkAgain = lookupPresetCache({
      rawChat: DEMO_PRESETS[0].chatText,
      hasAttachments: false,
    });
    expect(checkAgain?.extraction.quantity.value).toBe(50);
  });

  it('lookupPresetCache miss bila ada lampiran (foto/VN) atau teks diedit juri', () => {
    expect(
      lookupPresetCache({
        rawChat: DEMO_PRESETS[0].chatText,
        hasAttachments: true,
      }),
    ).toBeNull();

    expect(
      lookupPresetCache({
        rawChat: `${DEMO_PRESETS[0].chatText}\nBu Rina: tambah 10 box lagi ya`,
        hasAttachments: false,
      }),
    ).toBeNull();
  });

  it('SHA-256 cache deterministik, hit < 200ms, dan dibatasi LRU 5 entri di sessionStorage', async () => {
    const session = createMockStorage();
    const blobA = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' });
    const blobB = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' });

    const hash1 = await computeCanonicalInputHash({
      rawChat: '  Bu pesan 40 box ayam bakar  \r\n',
      screenshots: [blobA],
      receiptPhoto: null,
      voiceNote: null,
    });
    const hash2 = await computeCanonicalInputHash({
      rawChat: 'Bu pesan 40 box ayam bakar',
      screenshots: [blobB],
      receiptPhoto: null,
      voiceNote: null,
    });

    expect(hash1).toBeTruthy();
    expect(hash1).toBe(hash2);

    setCachedExtraction(hash1, DEMO_PRESETS[0].extraction, session);

    const t0 = performance.now();
    const cached = getCachedExtraction(hash2, session);
    const elapsedMs = performance.now() - t0;

    expect(cached?.quantity.value).toBe(50);
    expect(elapsedMs).toBeLessThan(200);

    // Uji batas LRU 5 entri
    for (let i = 0; i < MAX_CLIENT_CACHE_ENTRIES + 2; i++) {
      setCachedExtraction(`hash-${i}`, DEMO_PRESETS[0].extraction, session);
    }
    expect(getMemoryCacheSize()).toBe(MAX_CLIENT_CACHE_ENTRIES);
    expect(getCachedExtraction('hash-0', session)).toBeNull();
    expect(getCachedExtraction(`hash-${MAX_CLIENT_CACHE_ENTRIES + 1}`, session)).not.toBeNull();

    clearClientExtractCache(session);
    expect(getMemoryCacheSize()).toBe(0);
    expect(getCachedExtraction(`hash-${MAX_CLIENT_CACHE_ENTRIES + 1}`, session)).toBeNull();
  });

  it('hash SHA-256 dihitung dari isi byte file terkompresi, BUKAN dari nama file', async () => {
    const bytesSame = new Uint8Array([10, 20, 30, 40, 50]);
    const bytesDiff = new Uint8Array([10, 20, 30, 40, 99]);

    const fileNameA = new File([bytesSame], 'screenshot-wa-1.jpg', { type: 'image/jpeg' });
    const fileNameB = new File([bytesSame], 'IMG_20261205_9999.jpg', { type: 'image/jpeg' });
    const fileSameNameDiffBytes = new File([bytesDiff], 'screenshot-wa-1.jpg', { type: 'image/jpeg' });

    const hashA = await computeCanonicalInputHash({
      rawChat: 'Bu pesan 20 box nasi kuning',
      screenshots: [fileNameA],
      receiptPhoto: null,
      voiceNote: null,
    });
    const hashB = await computeCanonicalInputHash({
      rawChat: 'Bu pesan 20 box nasi kuning',
      screenshots: [fileNameB],
      receiptPhoto: null,
      voiceNote: null,
    });
    const hashDiff = await computeCanonicalInputHash({
      rawChat: 'Bu pesan 20 box nasi kuning',
      screenshots: [fileSameNameDiffBytes],
      receiptPhoto: null,
      voiceNote: null,
    });

    expect(hashA).toBeTruthy();
    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashDiff);
  });
});
