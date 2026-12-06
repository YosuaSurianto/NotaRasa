import { describe, expect, it } from 'vitest';
import { hasEmbeddedMetadata, isHeicFile } from './imageCompressor';

const ascii = (s: string) => Array.from(s).map((c) => c.charCodeAt(0));

function jpegWith(segments: number[][]): Uint8Array {
  // SOI + segmen + SOS + data + EOI
  return new Uint8Array([0xff, 0xd8, ...segments.flat(), 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
}

function segment(marker: number, payload: number[]): number[] {
  const len = payload.length + 2;
  return [0xff, marker, (len >> 8) & 255, len & 255, ...payload];
}

const JFIF = segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const EXIF = segment(0xe1, [...ascii('Exif'), 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]);
const XMP = segment(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x/>'));

describe('hasEmbeddedMetadata', () => {
  it('JPEG bersih (hanya JFIF) lolos', () => {
    expect(hasEmbeddedMetadata(jpegWith([JFIF]))).toBe(false);
  });

  it('JPEG dengan EXIF terdeteksi, di posisi pertama maupun setelah JFIF', () => {
    expect(hasEmbeddedMetadata(jpegWith([EXIF]))).toBe(true);
    expect(hasEmbeddedMetadata(jpegWith([JFIF, EXIF]))).toBe(true);
  });

  it('JPEG dengan XMP atau IPTC terdeteksi', () => {
    expect(hasEmbeddedMetadata(jpegWith([JFIF, XMP]))).toBe(true);
    expect(hasEmbeddedMetadata(jpegWith([JFIF, segment(0xed, ascii('Photoshop 3.0\0'))]))).toBe(true);
  });

  it('APP1 bukan EXIF/XMP tidak dianggap metadata sensitif', () => {
    expect(hasEmbeddedMetadata(jpegWith([JFIF, segment(0xe1, ascii('Other\0data'))]))).toBe(false);
  });

  it('segmen rusak (panjang 0) tidak membuat loop tak berujung', () => {
    expect(hasEmbeddedMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe2, 0x00, 0x00, 0x01, 0x02]))).toBe(false);
  });

  it('data terpotong tidak melempar error', () => {
    expect(hasEmbeddedMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00]))).toBe(false);
    expect(hasEmbeddedMetadata(new Uint8Array([]))).toBe(false);
  });

  function png(chunks: Array<{ type: string; data: number[] }>): Uint8Array {
    const out: number[] = [0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a];
    for (const { type, data } of chunks) {
      out.push((data.length >>> 24) & 255, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255);
      out.push(...ascii(type), ...data, 0, 0, 0, 0);
    }
    return new Uint8Array(out);
  }

  it('PNG: eXIf serta tEXt/iTXt sebelum dan setelah IDAT terdeteksi, PNG bersih lolos', () => {
    const header = { type: 'IHDR', data: new Array(13).fill(0) };
    expect(hasEmbeddedMetadata(png([header, { type: 'eXIf', data: [1, 2, 3, 4] }, { type: 'IDAT', data: [0] }, { type: 'IEND', data: [] }]))).toBe(true);
    expect(hasEmbeddedMetadata(png([header, { type: 'IDAT', data: [0] }, { type: 'tEXt', data: ascii('Comment\0GPS') }, { type: 'IEND', data: [] }]))).toBe(true);
    expect(hasEmbeddedMetadata(png([header, { type: 'IDAT', data: [0] }, { type: 'IEND', data: [] }]))).toBe(false);
  });

  function webp(chunks: Array<{ type: string; data: number[] }>): Uint8Array {
    const body: number[] = [...ascii('WEBP')];
    for (const { type, data } of chunks) {
      body.push(...ascii(type), data.length & 255, (data.length >> 8) & 255, 0, 0, ...data);
      if (data.length % 2) body.push(0);
    }
    return new Uint8Array([...ascii('RIFF'), body.length & 255, (body.length >> 8) & 255, 0, 0, ...body]);
  }

  it('WebP: chunk EXIF atau XMP terdeteksi, WebP bersih lolos', () => {
    expect(hasEmbeddedMetadata(webp([{ type: 'VP8 ', data: [1, 2, 3] }, { type: 'EXIF', data: [9, 9] }]))).toBe(true);
    expect(hasEmbeddedMetadata(webp([{ type: 'XMP ', data: [9, 9] }]))).toBe(true);
    expect(hasEmbeddedMetadata(webp([{ type: 'VP8 ', data: [1, 2, 3] }]))).toBe(false);
  });
});

describe('isHeicFile', () => {
  const heicHead = new Uint8Array([0, 0, 0, 24, ...ascii('ftypheic'), 0, 0, 0, 0]);
  const mp4Head = new Uint8Array([0, 0, 0, 24, ...ascii('ftypisom'), 0, 0, 0, 0]);

  it('menolak berdasarkan MIME, ekstensi, atau byte', () => {
    expect(isHeicFile({ type: 'image/heic', name: 'a.jpg' })).toBe(true);
    expect(isHeicFile({ type: 'image/heif', name: 'a' })).toBe(true);
    expect(isHeicFile({ type: '', name: 'IMG_9.HEIC' })).toBe(true);
    expect(isHeicFile({ type: 'image/jpeg', name: 'palsu.jpg' }, heicHead)).toBe(true);
  });

  it('JPG, PNG, WebP, dan kontainer lain tidak dianggap HEIC', () => {
    expect(isHeicFile({ type: 'image/jpeg', name: 'a.jpg' })).toBe(false);
    expect(isHeicFile({ type: 'image/png', name: 'a.png' })).toBe(false);
    expect(isHeicFile({ type: 'image/webp', name: 'a.webp' })).toBe(false);
    expect(isHeicFile({ type: 'image/jpeg', name: 'a.jpg' }, mp4Head)).toBe(false);
  });
});
