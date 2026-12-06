/**
 * Pengenal media dari BYTE pertama file, bukan dari MIME atau nama file kiriman klien.
 * Alasan: browser sering mengirim MIME kosong atau salah untuk .ogg/.opus dari WhatsApp,
 * dan MIME yang tidak cocok dengan isi membuat Gemini membalas 400. Hasilnya dipakai
 * sebagai mimeType yang dikirim ke model.
 */

export type MediaKind = 'image' | 'audio';

export interface SniffedMedia {
  kind: MediaKind;
  mimeType: string;
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let s = '';
  for (let i = start; i < end && i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis']);
const HEIF_BRANDS = new Set(['mif1', 'msf1']);
const MP4_AUDIO_BRANDS = new Set(['isom', 'iso2', 'mp41', 'mp42', 'mp4a']);

/** Kembalikan jenis dan MIME bila formatnya dikenal dan didukung Gemini, selain itu null. */
export function sniffMedia(bytes: Uint8Array): SniffedMedia | null {
  if (bytes.length < 12) return null;

  // Gambar
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { kind: 'image', mimeType: 'image/jpeg' };
  if (ascii(bytes, 1, 4) === 'PNG' && bytes[0] === 0x89) return { kind: 'image', mimeType: 'image/png' };
  if (ascii(bytes, 0, 4) === 'RIFF') {
    const form = ascii(bytes, 8, 12);
    if (form === 'WEBP') return { kind: 'image', mimeType: 'image/webp' };
    if (form === 'WAVE') return { kind: 'audio', mimeType: 'audio/wav' };
    return null;
  }

  // Audio
  if (ascii(bytes, 0, 4) === 'OggS') {
    // Kontainer Ogg juga dipakai video (Theora). Hanya terima bila paket pertama berisi codec audio.
    const head = ascii(bytes, 0, 320);
    return /OpusHead|vorbis|Speex|FLAC/.test(head) ? { kind: 'audio', mimeType: 'audio/ogg' } : null;
  }
  if (ascii(bytes, 0, 4) === 'fLaC') return { kind: 'audio', mimeType: 'audio/flac' };
  if (ascii(bytes, 0, 4) === 'FORM' && ascii(bytes, 8, 12).startsWith('AIF')) return { kind: 'audio', mimeType: 'audio/aiff' };
  // Header ID3v2 valid: "ID3", versi mayor 2..4, revisi 0, bit flag rendah 0, dan 4 byte ukuran syncsafe (< 0x80)
  if (
    ascii(bytes, 0, 3) === 'ID3' &&
    bytes[3] >= 2 &&
    bytes[3] <= 4 &&
    bytes[4] === 0 &&
    (bytes[5] & 0x0f) === 0 &&
    bytes[6] < 0x80 &&
    bytes[7] < 0x80 &&
    bytes[8] < 0x80 &&
    bytes[9] < 0x80
  ) {
    return { kind: 'audio', mimeType: 'audio/mpeg' };
  }
  // Bingkai audio: ADTS AAC (layer 00) atau MPEG audio (layer 01..11)
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    const layer = (bytes[1] >> 1) & 0x03;
    const version = (bytes[1] >> 3) & 0x03;
    if (layer === 0) return { kind: 'audio', mimeType: 'audio/aac' };
    if (version !== 1) return { kind: 'audio', mimeType: 'audio/mpeg' };
    return null;
  }

  // Kontainer ISO (ftyp): HEIC dan HEIF untuk gambar, M4A dan MP4 (isom/iso2/mp41/mp42) untuk audio
  if (ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12).toLowerCase();
    if (HEIC_BRANDS.has(brand)) return { kind: 'image', mimeType: 'image/heic' };
    if (HEIF_BRANDS.has(brand)) return { kind: 'image', mimeType: 'image/heif' };
    if (brand === 'm4a ' || brand === 'm4b ') {
      return { kind: 'audio', mimeType: 'audio/m4a' };
    }
    if (MP4_AUDIO_BRANDS.has(brand)) {
      return { kind: 'audio', mimeType: 'audio/mp4' };
    }
    return null;
  }

  return null;
}

/** Base64 tanpa awalan data URL, sesuai yang diminta inlineData. */
export function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}
