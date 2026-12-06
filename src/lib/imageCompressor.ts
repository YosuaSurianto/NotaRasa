/**
 * Utilitas kompresi gambar berbasis HTML5 Canvas di sisi klien (SCRUM-21).
 *
 * Dirancang untuk screenshot chat WhatsApp dan foto nota belanja UMKM agar
 * selalu di bawah 200 KB sebelum dikirim ke /api/extract atau disimpan di cache.
 */

export const DEFAULT_MAX_IMAGE_BYTES = 195 * 1024; // 199.680 byte (< 200 KB desimal & biner)
export const DEFAULT_MAX_DIMENSION = 1600;
export const DEFAULT_INITIAL_QUALITY = 0.85;
export const DEFAULT_MIN_QUALITY = 0.42;

const MIN_DIMENSION_FLOOR = 320;
const ABSOLUTE_MIN_DIMENSION = 64;
const DIMENSION_STEP_SCALE = 0.78;
const MAX_SCALE_STEPS = 6;
const QUALITY_BINARY_SEARCH_STEPS = 3;

export type CompressibleImageMimeType = 'image/webp' | 'image/jpeg';
export type OutputImageMimeType = CompressibleImageMimeType | 'image/png';

const PASSTHROUGH_MIME_TYPES: ReadonlySet<string> = new Set<OutputImageMimeType>([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const SUPPORTED_EXTENSIONS_REGEX = /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i;
const SVG_EXTENSION_REGEX = /\.svg$/i;

export interface CompressImageOptions {
  /** Batas maksimum ukuran hasil kompresi dalam byte. Default: 195 KiB (199.680 B). */
  maxBytes?: number;
  /** Sisi terpanjang maksimum dalam piksel. Default: 1600 px. */
  maxDimension?: number;
  /** Format target utama. Otomatis fallback ke image/jpeg bila browser tidak mendukung WebP. */
  preferredMimeType?: CompressibleImageMimeType;
  /** Kualitas awal (0..1). Default: 0.85. */
  initialQuality?: number;
  /** Batas bawah kualitas sebelum resolusi diturunkan (0..1). Default: 0.42. */
  minQuality?: number;
  /** Paksa render ulang lewat canvas meskipun ukuran file sudah di bawah maxBytes. */
  forceReencode?: boolean;
}

export interface CompressedImageResult {
  file: File;
  blob: Blob;
  mimeType: OutputImageMimeType;
  /** Payload base64 mentah (tanpa awalan data:...;base64,), siap kirim ke API Gemini. */
  base64: string;
  /** Data URL lengkap, siap dipakai untuk preview <img src>. */
  dataUrl: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  originalBytes: number;
  compressedBytes: number;
  wasCompressed: boolean;
  qualityUsed: number | null;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

/** Hitung dimensi target proporsional tanpa memperbesar gambar asli. */
export function calculateTargetDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Dimensi gambar tidak valid.');
  }
  if (!Number.isFinite(maxDimension) || maxDimension < 1) {
    throw new Error('Batas dimensi maksimum tidak valid.');
  }

  const longestSide = Math.max(width, height);
  if (longestSide <= maxDimension) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    };
  }

  const scale = maxDimension / longestSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Cek apakah file/blob merupakan gambar raster yang didukung untuk kompresi. */
export function isSupportedImageFile(input: Pick<Blob, 'type'> & { name?: string }): boolean {
  const mime = (input.type || '').toLowerCase();
  const name = input.name || '';

  if (mime === 'image/svg+xml' || SVG_EXTENSION_REGEX.test(name)) {
    return false;
  }
  if (mime.startsWith('image/')) {
    return true;
  }
  if (!mime && name) {
    return SUPPORTED_EXTENSIONS_REGEX.test(name);
  }
  return false;
}

const HEIC_EXTENSION_REGEX = /\.(heic|heif)$/i;
const HEIC_MIME_REGEX = /^image\/hei[cf](-sequence)?$/i;
const HEIC_BRANDS: ReadonlySet<string> = new Set([
  'heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1',
]);

export const HEIC_REJECTED_MESSAGE =
  'Format HEIC dari iPhone belum didukung. Ubah ke JPG atau ambil screenshot, lalu unggah lagi.';

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

/** Deteksi HEIC/HEIF dari nama, MIME, atau byte (kotak ftyp), supaya nama file palsu tetap tertangkap. */
export function isHeicFile(
  input: Pick<Blob, 'type'> & { name?: string },
  head?: Uint8Array,
): boolean {
  if (HEIC_MIME_REGEX.test(input.type || '')) {
    return true;
  }
  if (HEIC_EXTENSION_REGEX.test(input.name || '')) {
    return true;
  }
  if (head && head.length >= 12 && asciiAt(head, 4, 4) === 'ftyp') {
    return HEIC_BRANDS.has(asciiAt(head, 8, 4).toLowerCase());
  }
  return false;
}

/**
 * Cek apakah gambar membawa metadata tertanam (EXIF/GPS, XMP, IPTC) yang harus dibuang.
 * Dipakai untuk menolak jalur passthrough: file kecil tidak boleh diteruskan apa adanya
 * kalau masih membawa lokasi GPS atau tag orientasi.
 */
export function hasEmbeddedMetadata(bytes: Uint8Array): boolean {
  // JPEG: segmen APP1 (Exif/XMP) dan APP13 (IPTC) sebelum data gambar (SOS).
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) {
        return false;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xff) {
        offset += 1;
        continue;
      }
      if (marker === 0xda || marker === 0xd9) {
        return false;
      }
      const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (marker === 0xe1 || marker === 0xed) {
        const tag = asciiAt(bytes, offset + 4, 29);
        if (tag.startsWith('Exif') || tag.startsWith('http://ns.adobe.com/xap') || marker === 0xed) {
          return true;
        }
      }
      if (segmentLength < 2) {
        return false;
      }
      offset += 2 + segmentLength;
    }
    return false;
  }

  // PNG: chunk eXIf, iTXt, tEXt, atau zTXt di mana pun sebelum IEND (termasuk setelah IDAT).
  if (bytes.length > 8 && asciiAt(bytes, 1, 3) === 'PNG') {
    let offset = 8;
    while (offset + 8 <= bytes.length) {
      const length =
        ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
      const type = asciiAt(bytes, offset + 4, 4);
      if (type === 'eXIf' || type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
        return true;
      }
      if (type === 'IEND') {
        return false;
      }
      const nextOffset = offset + 12 + length;
      if (nextOffset <= offset || nextOffset > bytes.length) {
        return false;
      }
      offset = nextOffset;
    }
    return false;
  }

  // WebP: chunk EXIF atau XMP di dalam kontainer RIFF.
  if (bytes.length > 12 && asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') {
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const type = asciiAt(bytes, offset, 4);
      if (type === 'EXIF' || type === 'XMP ') {
        return true;
      }
      const length =
        (bytes[offset + 4] | (bytes[offset + 5] << 8) | (bytes[offset + 6] << 16) | (bytes[offset + 7] << 24)) >>> 0;
      offset += 8 + length + (length % 2);
    }
    return false;
  }

  return false;
}

/** Ganti ekstensi nama file agar sesuai dengan MIME type hasil kompresi. */
export function replaceFileExtension(filename: string, mimeType: OutputImageMimeType): string {
  const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
  const trimmed = filename.trim();
  if (!trimmed) {
    return `lampiran.${ext}`;
  }
  const base = trimmed.replace(/\.[^/.]+$/, '');
  return `${base || 'lampiran'}.${ext}`;
}

/** Ambil string base64 mentah dari Data URL. */
export function extractBase64FromDataUrl(dataUrl: string): string {
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) {
    return dataUrl;
  }
  return dataUrl.slice(commaIndex + 1);
}

/** Format ukuran byte ke teks ringkas bahasa Indonesia (mis. "142 KB", "1,4 MB"). */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  const mb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return `${String(mb).replace('.', ',')} MB`;
}

/** Konversi Blob menjadi Data URL secara native tanpa risiko stack overflow. */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca data gambar.'));
      }
    };
    reader.onerror = () => {
      reject(new Error('Gagal mengonversi gambar ke base64.'));
    };
    reader.readAsDataURL(blob);
  });
}

async function decodeImage(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback ke elemen <img> bila opsi imageOrientation atau codec ditolak.
    }
  }

  return decodeViaHtmlImage(blob);
}

function decodeViaHtmlImage(blob: Blob): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';

    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      URL.revokeObjectURL(objectUrl);

      if (width <= 0 || height <= 0) {
        reject(new Error('Gambar tidak memiliki dimensi yang valid.'));
        return;
      }

      resolve({
        source: img,
        width,
        height,
        cleanup: () => {},
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gagal membaca gambar. Pastikan format JPG, PNG, atau WebP.'));
    };

    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: CompressibleImageMimeType,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (!result) {
          reject(new Error('Browser gagal menghasilkan file gambar dari canvas.'));
          return;
        }
        resolve(result);
      },
      mimeType,
      quality,
    );
  });
}

async function encodeCanvasWithFallback(
  canvas: HTMLCanvasElement,
  preferredMimeType: CompressibleImageMimeType,
  quality: number,
): Promise<{ blob: Blob; mimeType: CompressibleImageMimeType }> {
  const firstAttempt = await canvasToBlob(canvas, preferredMimeType, quality);
  if (firstAttempt.type === preferredMimeType) {
    return { blob: firstAttempt, mimeType: preferredMimeType };
  }

  // Safari/WebKit kadang fallback ke image/png saat diminta image/webp.
  // Paksa image/jpeg agar parameter kualitas berfungsi dan ukuran turun.
  const jpegAttempt = await canvasToBlob(canvas, 'image/jpeg', quality);
  return { blob: jpegAttempt, mimeType: 'image/jpeg' };
}

function drawResizedFrame(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
): void {
  if (canvas.width !== width) {
    canvas.width = width;
  }
  if (canvas.height !== height) {
    canvas.height = height;
  }

  // Latar putih menjaga teks nota/chat tetap terbaca bila input PNG transparan.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
}

function normalizeMimeType(type: string): OutputImageMimeType {
  const lower = type.toLowerCase();
  if (lower === 'image/webp' || lower === 'image/png' || lower === 'image/jpeg') {
    return lower;
  }
  return 'image/jpeg';
}

function buildResultFile(
  blob: Blob,
  originalName: string,
  mimeType: OutputImageMimeType,
): File {
  const nextName = replaceFileExtension(originalName, mimeType);
  return new File([blob], nextName, {
    type: mimeType,
    lastModified: Date.now(),
  });
}

interface CompressionCandidate {
  blob: Blob;
  mimeType: CompressibleImageMimeType;
  width: number;
  height: number;
  quality: number;
}

function pickSmallerCandidate(
  current: CompressionCandidate | null,
  next: CompressionCandidate,
): CompressionCandidate {
  if (!current || next.blob.size < current.blob.size) {
    return next;
  }
  return current;
}

async function finalizeResult(params: {
  blob: Blob;
  existingFile?: File;
  originalName: string;
  mimeType: OutputImageMimeType;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  originalBytes: number;
  wasCompressed: boolean;
  qualityUsed: number | null;
}): Promise<CompressedImageResult> {
  const dataUrl = await blobToDataUrl(params.blob);
  const file =
    params.existingFile ??
    buildResultFile(params.blob, params.originalName, params.mimeType);

  return {
    file,
    blob: params.blob,
    mimeType: params.mimeType,
    base64: extractBase64FromDataUrl(dataUrl),
    dataUrl,
    width: params.width,
    height: params.height,
    originalWidth: params.originalWidth,
    originalHeight: params.originalHeight,
    originalBytes: params.originalBytes,
    compressedBytes: params.blob.size,
    wasCompressed: params.wasCompressed,
    qualityUsed: params.qualityUsed,
  };
}

async function searchBestQualityAtDimension(params: {
  canvas: HTMLCanvasElement;
  mimeType: CompressibleImageMimeType;
  maxBytes: number;
  minQuality: number;
  initialQuality: number;
  minQualityBlob: Blob;
}): Promise<{ blob: Blob; mimeType: CompressibleImageMimeType; quality: number }> {
  let lowQ = params.minQuality;
  let highQ = params.initialQuality;
  let activeMime = params.mimeType;
  let winningBlob = params.minQualityBlob;
  let winningQ = params.minQuality;

  for (let i = 0; i < QUALITY_BINARY_SEARCH_STEPS; i++) {
    const midQ = Math.round(((lowQ + highQ) / 2) * 100) / 100;
    if (midQ <= lowQ || midQ >= highQ) {
      break;
    }
    const midAttempt = await encodeCanvasWithFallback(params.canvas, activeMime, midQ);
    activeMime = midAttempt.mimeType;

    if (midAttempt.blob.size <= params.maxBytes) {
      winningBlob = midAttempt.blob;
      winningQ = midQ;
      lowQ = midQ;
    } else {
      highQ = midQ;
    }
  }

  return { blob: winningBlob, mimeType: activeMime, quality: winningQ };
}

function nextTargetDimension(currentMax: number): number | null {
  if (currentMax <= ABSOLUTE_MIN_DIMENSION) {
    return null;
  }
  const scaledMax = Math.round(currentMax * DIMENSION_STEP_SCALE);
  const nextMax =
    currentMax > MIN_DIMENSION_FLOOR
      ? Math.max(MIN_DIMENSION_FLOOR, scaledMax)
      : Math.max(ABSOLUTE_MIN_DIMENSION, scaledMax);

  return nextMax < currentMax ? nextMax : null;
}

/**
 * Mengompresi File/Blob gambar di browser menggunakan Canvas hingga ukurannya <= maxBytes (< 200 KB).
 *
 * Strategi:
 * 1. Jika file sudah <= maxBytes, berdimensi <= maxDimension, dan format aman, langsung diteruskan tanpa degradasi OCR.
 * 2. Jika lebih besar, perkecil ke batas maxDimension terlebih dahulu, lalu cari kualitas tertinggi via binary search.
 * 3. Jika masih melebihi maxBytes pada kualitas minimum, turunkan resolusi bertahap hingga ukuran target tercapai.
 */
export async function compressImageToUnder200KB(
  input: File | Blob,
  options: CompressImageOptions = {},
): Promise<CompressedImageResult> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Kompresi gambar hanya dapat dijalankan di browser.');
  }

  const maxBytes = options.maxBytes ?? DEFAULT_MAX_IMAGE_BYTES;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const preferredMimeType = options.preferredMimeType ?? 'image/webp';
  const initialQuality = options.initialQuality ?? DEFAULT_INITIAL_QUALITY;
  const minQuality = options.minQuality ?? DEFAULT_MIN_QUALITY;
  const forceReencode = options.forceReencode ?? false;

  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new Error('Batas ukuran kompresi tidak valid.');
  }
  if (
    !Number.isFinite(initialQuality) ||
    !Number.isFinite(minQuality) ||
    minQuality <= 0 ||
    minQuality > initialQuality ||
    initialQuality > 1
  ) {
    throw new Error('Rentang kualitas kompresi harus di antara 0 dan 1.');
  }

  const originalName = input instanceof File ? input.name : 'lampiran.jpg';
  if (!input || input.size === 0) {
    throw new Error('File gambar kosong atau tidak ditemukan.');
  }
  const headBytes = new Uint8Array(await input.slice(0, 32).arrayBuffer());
  if (isHeicFile({ type: input.type, name: originalName }, headBytes)) {
    throw new Error(HEIC_REJECTED_MESSAGE);
  }
  if (!isSupportedImageFile({ type: input.type, name: originalName })) {
    throw new Error('Format file belum didukung. Unggah gambar JPG, PNG, atau WebP.');
  }

  const decoded = await decodeImage(input);
  const canvas = document.createElement('canvas');

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D tidak tersedia di browser ini.');
    }

    const originalWidth = decoded.width;
    const originalHeight = decoded.height;

    const normalizedInputType = input.type.toLowerCase();
    const passthroughCandidate =
      !forceReencode &&
      input.size <= maxBytes &&
      originalWidth <= maxDimension &&
      originalHeight <= maxDimension &&
      PASSTHROUGH_MIME_TYPES.has(normalizedInputType);
    // File kecil yang masih membawa EXIF/GPS/XMP tidak boleh diteruskan apa adanya:
    // render ulang lewat canvas membuang metadata dan menerapkan orientasi foto.
    const canPassthrough =
      passthroughCandidate &&
      !hasEmbeddedMetadata(new Uint8Array(await input.arrayBuffer()));

    if (canPassthrough) {
      return finalizeResult({
        blob: input,
        existingFile: input instanceof File ? input : undefined,
        originalName,
        mimeType: normalizeMimeType(normalizedInputType),
        width: originalWidth,
        height: originalHeight,
        originalWidth,
        originalHeight,
        originalBytes: input.size,
        wasCompressed: false,
        qualityUsed: null,
      });
    }

    let activeMimeType: CompressibleImageMimeType = preferredMimeType;
    let target = calculateTargetDimensions(originalWidth, originalHeight, maxDimension);
    let bestCandidate: CompressionCandidate | null = null;

    for (let step = 0; step <= MAX_SCALE_STEPS; step++) {
      drawResizedFrame(canvas, ctx, decoded.source, target.width, target.height);

      const highAttempt = await encodeCanvasWithFallback(canvas, activeMimeType, initialQuality);
      activeMimeType = highAttempt.mimeType;
      bestCandidate = pickSmallerCandidate(bestCandidate, {
        ...highAttempt,
        width: target.width,
        height: target.height,
        quality: initialQuality,
      });

      if (highAttempt.blob.size <= maxBytes) {
        return finalizeResult({
          blob: highAttempt.blob,
          originalName,
          mimeType: highAttempt.mimeType,
          width: target.width,
          height: target.height,
          originalWidth,
          originalHeight,
          originalBytes: input.size,
          wasCompressed: true,
          qualityUsed: initialQuality,
        });
      }

      const lowAttempt = await encodeCanvasWithFallback(canvas, activeMimeType, minQuality);
      activeMimeType = lowAttempt.mimeType;
      bestCandidate = pickSmallerCandidate(bestCandidate, {
        ...lowAttempt,
        width: target.width,
        height: target.height,
        quality: minQuality,
      });

      if (lowAttempt.blob.size <= maxBytes) {
        const optimal = await searchBestQualityAtDimension({
          canvas,
          mimeType: activeMimeType,
          maxBytes,
          minQuality,
          initialQuality,
          minQualityBlob: lowAttempt.blob,
        });

        return finalizeResult({
          blob: optimal.blob,
          originalName,
          mimeType: optimal.mimeType,
          width: target.width,
          height: target.height,
          originalWidth,
          originalHeight,
          originalBytes: input.size,
          wasCompressed: true,
          qualityUsed: optimal.quality,
        });
      }

      const nextMaxDimension = nextTargetDimension(Math.max(target.width, target.height));
      if (nextMaxDimension === null) {
        break;
      }
      target = calculateTargetDimensions(originalWidth, originalHeight, nextMaxDimension);
    }

    // Upaya terakhir dengan JPEG kualitas rendah bila batas byte sangat ketat.
    drawResizedFrame(canvas, ctx, decoded.source, target.width, target.height);
    const emergencyQuality = Math.min(0.25, minQuality);
    const emergencyAttempt = await encodeCanvasWithFallback(canvas, 'image/jpeg', emergencyQuality);
    bestCandidate = pickSmallerCandidate(bestCandidate, {
      ...emergencyAttempt,
      width: target.width,
      height: target.height,
      quality: emergencyQuality,
    });

    if (bestCandidate.blob.size <= maxBytes) {
      return finalizeResult({
        blob: bestCandidate.blob,
        originalName,
        mimeType: bestCandidate.mimeType,
        width: bestCandidate.width,
        height: bestCandidate.height,
        originalWidth,
        originalHeight,
        originalBytes: input.size,
        wasCompressed: true,
        qualityUsed: bestCandidate.quality,
      });
    }

    throw new Error(
      `Ukuran gambar belum dapat ditekan di bawah ${formatFileSize(maxBytes)}. Coba potong bagian nota/chat yang diperlukan saja.`,
    );
  } finally {
    decoded.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
}
