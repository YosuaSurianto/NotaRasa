import { describe, expect, it } from 'vitest';
import { sniffMedia, toBase64 } from './media';

/** Susun byte: awalan teks atau angka, sisanya nol sampai panjang 32. */
function bytes(...head: Array<number | string>): Uint8Array {
  const out: number[] = [];
  for (const h of head) {
    if (typeof h === 'number') out.push(h);
    else for (const ch of h) out.push(ch.charCodeAt(0));
  }
  while (out.length < 32) out.push(0);
  return Uint8Array.from(out);
}

/** Ogg dengan paket pertama OpusHead, seperti voice note WhatsApp. */
const OGG_OPUS = bytes('OggS', 0, 2, ...new Array(22).fill(0), 1, 29, 'OpusHead', 1, 1);

describe('sniffMedia: gambar', () => {
  it('JPEG, PNG, WebP, HEIC, HEIF', () => {
    expect(sniffMedia(bytes(0xff, 0xd8, 0xff, 0xe0))).toEqual({ kind: 'image', mimeType: 'image/jpeg' });
    expect(sniffMedia(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a))).toEqual({ kind: 'image', mimeType: 'image/png' });
    expect(sniffMedia(bytes('RIFF', 0, 0, 0, 0, 'WEBP'))).toEqual({ kind: 'image', mimeType: 'image/webp' });
    expect(sniffMedia(bytes(0, 0, 0, 24, 'ftyp', 'heic'))).toEqual({ kind: 'image', mimeType: 'image/heic' });
    expect(sniffMedia(bytes(0, 0, 0, 24, 'ftyp', 'mif1'))).toEqual({ kind: 'image', mimeType: 'image/heif' });
  });
});

describe('sniffMedia: audio', () => {
  it('OGG (voice note WhatsApp Opus), MP3 dengan ID3, MP3 tanpa ID3, WAV, FLAC, M4A, MP4, AAC', () => {
    expect(sniffMedia(OGG_OPUS)).toEqual({ kind: 'audio', mimeType: 'audio/ogg' });
    expect(sniffMedia(bytes('OggS', 0, 2, ...new Array(24).fill(0), 1, 'vorbis'))).toEqual({ kind: 'audio', mimeType: 'audio/ogg' });
    expect(sniffMedia(bytes('ID3', 3))).toEqual({ kind: 'audio', mimeType: 'audio/mpeg' });
    expect(sniffMedia(bytes(0xff, 0xfb, 0x90))).toEqual({ kind: 'audio', mimeType: 'audio/mpeg' });
    expect(sniffMedia(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toEqual({ kind: 'audio', mimeType: 'audio/wav' });
    expect(sniffMedia(bytes('fLaC'))).toEqual({ kind: 'audio', mimeType: 'audio/flac' });
    expect(sniffMedia(bytes(0, 0, 0, 32, 'ftyp', 'M4A '))).toEqual({ kind: 'audio', mimeType: 'audio/m4a' });
    for (const brand of ['isom', 'iso2', 'mp41', 'mp42']) {
      expect(sniffMedia(bytes(0, 0, 0, 32, 'ftyp', brand))).toEqual({ kind: 'audio', mimeType: 'audio/mp4' });
    }
    expect(sniffMedia(bytes(0xff, 0xf1, 0x50))).toEqual({ kind: 'audio', mimeType: 'audio/aac' });
  });

  it('video yang berbagi kontainer tetap ditolak: Ogg Theora, WebM', () => {
    expect(sniffMedia(bytes('OggS', 0, 2, ...new Array(22).fill(0), 1, 42, 0x80, 'theora'))).toBeNull();
    expect(sniffMedia(bytes('OggS', 0, 2))).toBeNull();
    expect(sniffMedia(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBeNull();
  });
});

describe('sniffMedia: ditolak', () => {
  it('teks, HTML, PDF, file terlalu pendek, RIFF lain, ID3 palsu, brand ISO tak dikenal', () => {
    expect(sniffMedia(new TextEncoder().encode('ini bukan gambar sama sekali, hanya teks'))).toBeNull();
    expect(sniffMedia(new TextEncoder().encode('<!DOCTYPE html><html></html>'))).toBeNull();
    expect(sniffMedia(new TextEncoder().encode('%PDF-1.7 isi isi isi isi'))).toBeNull();
    expect(sniffMedia(new TextEncoder().encode('ID3 teks biasa bukan header mp3'))).toBeNull();
    expect(sniffMedia(Uint8Array.from([0xff, 0xd8, 0xff]))).toBeNull();
    expect(sniffMedia(bytes('RIFF', 0, 0, 0, 0, 'AVI '))).toBeNull();
    expect(sniffMedia(bytes(0, 0, 0, 24, 'ftyp', 'qt  '))).toBeNull();
    expect(sniffMedia(new Uint8Array(0))).toBeNull();
  });
});

describe('toBase64', () => {
  it('tanpa awalan data URL dan tidak terpengaruh offset buffer', () => {
    const big = new Uint8Array([9, 9, 72, 105, 9]);
    expect(toBase64(big.subarray(2, 4))).toBe(Buffer.from('Hi').toString('base64'));
  });
});
