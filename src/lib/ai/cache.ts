/**
 * Cache klien SHA-256 (crypto.subtle.digest) + Preset Cache untuk /api/extract (SCRUM-28).
 *
 * Aturan & Audit fix (U-05):
 * - Hanya menyimpan JSON hash -> hasil ekstraksi di memori + sessionStorage (bukan localStorage,
 *   dan tidak pernah menyimpan file biner/base64).
 * - Maksimal 5 entri terbaru (LRU) di memori dan sessionStorage.
 * - Setiap file terkompresi di-hash dari `arrayBuffer()`, BUKAN dari file mentah pra-kompresi
 *   dan BUKAN dari nama file saja.
 */

import {
  STORAGE_KEYS,
  readSessionJson,
  removeSessionKey,
  writeSessionJson,
  type StorageLike,
  type StoredAIExtraction,
} from "../storage";

export const MAX_CLIENT_CACHE_ENTRIES = 5;

export interface DemoPresetEntry {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  chatText: string;
  extraction: StoredAIExtraction;
}

export const DEMO_INPUT_PRESETS: readonly DemoPresetEntry[] = [
  {
    id: "demo-ayam-bakar-50-box",
    label: "Contoh 1: Ayam Bakar 50 box",
    shortLabel: "Contoh 1: 50 Box Ayam Bakar",
    description: "Chat campur Jawa, revisi 30 -> 60 -> 50 box, box premium, tambah lalapan.",
    chatText: [
      "Bu Rina: Bu, saya mau pesan nasi ayam bakar sambal bawang 30 box ya, buat acara kantor Sabtu depan",
      "Penjual: Siap bu, 30 box ya. Dikirim jam berapa?",
      "Bu Rina: Jam 10 pagi bu. Eh nambah jadi 60 box wae ya",
      "Bu Rina: Waduh sidane 50 box mawon bu, 60 kebanyakan",
      "Penjual: Nggih bu, 50 box. Harga seperti biasa Rp18.000 per box ya",
      "Bu Rina: Boxnya sing apik ya bu, dus kraft. Terus tambah lalapan. Sambal dipisah",
      "Penjual: Siap bu, box premium + lalapan, sambal dipisah",
      "Bu Rina: Oke fix. Kirim jam 10.00 ya bu, ojo kesiangan",
    ].join("\n"),
    extraction: {
      customerName: { value: "Bu Rina", sourceQuote: "Bu Rina", needsReview: false },
      matchedRecipeId: "nasi-ayam-bakar-sambal-bawang",
      menuName: {
        value: "Nasi Ayam Bakar Sambal Bawang",
        sourceQuote: "nasi ayam bakar sambal bawang",
        needsReview: false,
      },
      quantity: { value: 50, sourceQuote: "sidane 50 box mawon", needsReview: false },
      deliveryDate: {
        value: "2026-12-12",
        sourceQuote: "Sabtu depan",
        needsReview: true,
        reviewReason: 'Tanggal dihitung dari "Sabtu depan". Cek ulang tanggal kirim.',
      },
      deliveryTime: {
        value: "10.00 WIB",
        sourceQuote: "Kirim jam 10.00 ya bu",
        needsReview: false,
      },
      packagingType: {
        value: "PREMIUM",
        sourceQuote: "Boxnya sing apik ya bu, dus kraft",
        needsReview: false,
      },
      packagingNote: { value: "Dus kraft", sourceQuote: "dus kraft", needsReview: false },
      agreedUnitPrice: { value: 18000, sourceQuote: "Rp18.000 per box", needsReview: false },
      addons: [
        {
          name: "Lalapan",
          costType: "PER_BOX",
          estimatedUnitCost: 0,
          sourceQuote: "tambah lalapan",
        },
      ],
      specialNotes: ["Sambal dipisah"],
      cancelledRevisions: [
        {
          field: "Jumlah",
          oldValue: "30 box",
          newValue: "60 box",
          sourceQuote: "nambah jadi 60 box wae",
        },
        {
          field: "Jumlah",
          oldValue: "60 box",
          newValue: "50 box",
          sourceQuote: "sidane 50 box mawon",
        },
      ],
      ocrReceiptItems: [],
      beforeRevisionBaseline: { quantity: 50, packagingType: "BIASA", hadAddons: false },
    },
  },
  {
    id: "demo-snack-box-75",
    label: "Contoh 2: Snack Box 75 box",
    shortLabel: "Contoh 2: 75 Snack Box",
    description: "Chat singkat Jawa, revisi 60 -> 75 box, jam antar dimajukan.",
    chatText: [
      "Pak Budi: Mbak, snack box tradisional 60 box ya buat pengajian Minggu depan",
      "Penjual: Siap pak. Jam berapa dikirim?",
      "Pak Budi: Jadi 75 box wae mbak, kirim maju jam 8 esuk, kuenya ojo terlalu manis",
      "Penjual: Nggih pak, 75 box jam 8 pagi",
    ].join("\n"),
    extraction: {
      customerName: { value: "Pak Budi", sourceQuote: "Pak Budi", needsReview: false },
      matchedRecipeId: "paket-snack-box-tradisional",
      menuName: {
        value: "Paket Snack Box Tradisional",
        sourceQuote: "snack box tradisional",
        needsReview: false,
      },
      quantity: { value: 75, sourceQuote: "Jadi 75 box wae", needsReview: false },
      deliveryDate: {
        value: "2026-12-13",
        sourceQuote: "Minggu depan",
        needsReview: true,
        reviewReason: 'Tanggal dihitung dari "Minggu depan". Cek ulang tanggal kirim.',
      },
      deliveryTime: {
        value: "08.00 WIB",
        sourceQuote: "kirim maju jam 8 esuk",
        needsReview: false,
      },
      packagingType: {
        value: "BIASA",
        sourceQuote: "",
        needsReview: true,
        reviewReason: "Kemasan tidak disebut di chat, dianggap biasa.",
      },
      packagingNote: { value: "", sourceQuote: "", needsReview: false },
      agreedUnitPrice: {
        value: null,
        sourceQuote: "",
        needsReview: true,
        reviewReason: "Harga tidak disebut, pakai harga jual default resep.",
      },
      addons: [],
      specialNotes: ["Kue jangan terlalu manis"],
      cancelledRevisions: [
        {
          field: "Jumlah",
          oldValue: "60 box",
          newValue: "75 box",
          sourceQuote: "Jadi 75 box wae",
        },
      ],
      ocrReceiptItems: [],
      beforeRevisionBaseline: { quantity: 60, packagingType: "BIASA", hadAddons: false },
    },
  },
];

export interface CachedExtractEntry {
  hash: string;
  extraction: StoredAIExtraction;
  cachedAt: string;
}

export interface CanonicalHashInput {
  rawChat: string;
  /** Wajib file/blob hasil kompresi (<200 KB), BUKAN file mentah sebelum kompresi. */
  screenshots: readonly Blob[];
  /** Wajib foto nota hasil kompresi (<200 KB) atau null. */
  receiptPhoto: Blob | null;
  voiceNote: Blob | null;
}

const memoryCache = new Map<string, CachedExtractEntry>();

function isCachedEntryList(raw: unknown): raw is CachedExtractEntry[] {
  if (!Array.isArray(raw)) {
    return false;
  }
  return raw.every(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as CachedExtractEntry).hash === "string" &&
      typeof (item as CachedExtractEntry).extraction === "object" &&
      (item as CachedExtractEntry).extraction !== null &&
      typeof (item as CachedExtractEntry).cachedAt === "string",
  );
}

function getSubtleCrypto(): SubtleCrypto | null {
  if (typeof globalThis === "undefined") {
    return null;
  }
  return globalThis.crypto?.subtle ?? null;
}

function bytesToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

async function sha256Buffer(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string | null> {
  const subtle = getSubtleCrypto();
  if (!subtle) {
    return null;
  }
  try {
    const digest = await subtle.digest("SHA-256", data);
    return bytesToHex(digest);
  } catch {
    return null;
  }
}

async function sha256Text(text: string): Promise<string | null> {
  return sha256Buffer(new TextEncoder().encode(text));
}

/** Normalisasi teks chat: trim tiap baris lalu gabungkan dengan newline. */
export function normalizeChatText(rawChat: string): string {
  return rawChat
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim();
}

/**
 * Bangun hash SHA-256 kanonik untuk teks + seluruh lampiran terkompresi:
 * 1. Normalisasi teks chat (`trim` tiap baris + `join`)
 * 2. Hash tiap file terkompresi via `arrayBuffer()` dengan SHA-256
 * 3. Gabungkan menjadi satu string kanonik, lalu hash lagi dengan SHA-256
 *
 * Mengembalikan null bila `crypto.subtle` tidak tersedia (mis. HTTP non-localhost).
 */
export async function computeCanonicalInputHash(
  input: CanonicalHashInput,
): Promise<string | null> {
  if (!getSubtleCrypto()) {
    return null;
  }

  const normalizedChat = normalizeChatText(input.rawChat);

  const screenshotHashes: string[] = [];
  for (const file of input.screenshots) {
    const buf = await file.arrayBuffer();
    const h = await sha256Buffer(buf);
    if (!h) return null;
    screenshotHashes.push(h);
  }

  let receiptHash = "none";
  if (input.receiptPhoto) {
    const buf = await input.receiptPhoto.arrayBuffer();
    const h = await sha256Buffer(buf);
    if (!h) return null;
    receiptHash = h;
  }

  let voiceHash = "none";
  if (input.voiceNote) {
    const buf = await input.voiceNote.arrayBuffer();
    const h = await sha256Buffer(buf);
    if (!h) return null;
    voiceHash = h;
  }

  const canonicalPayload = [
    "notarasa:extract:v1",
    `chat=${normalizedChat}`,
    `screenshots=${screenshotHashes.join(",")}`,
    `receipt=${receiptHash}`,
    `voice=${voiceHash}`,
  ].join("\n");

  return sha256Text(canonicalPayload);
}

/** Cari preset demo statis (0 kuota API, < 1 ms) bila teks cocok dan tanpa lampiran. */
export function lookupPresetCache(params: {
  rawChat: string;
  hasAttachments: boolean;
}): DemoPresetEntry | null {
  if (params.hasAttachments) {
    return null;
  }
  const normalized = normalizeChatText(params.rawChat);
  if (!normalized) {
    return null;
  }
  return (
    DEMO_INPUT_PRESETS.find((preset) => normalizeChatText(preset.chatText) === normalized) ??
    null
  );
}

function readPersistedCache(customSessionStorage?: StorageLike | null): CachedExtractEntry[] {
  return readSessionJson<CachedExtractEntry[]>(
    STORAGE_KEYS.extractCache,
    isCachedEntryList,
    [],
    customSessionStorage,
  );
}

function syncMemoryFromList(entries: readonly CachedExtractEntry[]): void {
  memoryCache.clear();
  for (const entry of entries.slice(-MAX_CLIENT_CACHE_ENTRIES)) {
    memoryCache.set(entry.hash, entry);
  }
}

/** Ambil hasil ekstraksi JSON dari memori atau sessionStorage berdasarkan hash SHA-256. */
export function getCachedExtraction(
  hash: string | null,
  customSessionStorage?: StorageLike | null,
): StoredAIExtraction | null {
  if (!hash) {
    return null;
  }

  const inMem = memoryCache.get(hash);
  if (inMem) {
    // Segarkan posisi terbaru (LRU) di memori.
    memoryCache.delete(hash);
    memoryCache.set(hash, inMem);
    return structuredCloneSafe(inMem.extraction);
  }

  const persisted = readPersistedCache(customSessionStorage);
  if (persisted.length === 0) {
    return null;
  }
  syncMemoryFromList(persisted);

  const hit = memoryCache.get(hash);
  if (!hit) {
    return null;
  }
  memoryCache.delete(hash);
  memoryCache.set(hash, hit);
  return structuredCloneSafe(hit.extraction);
}

/** Simpan hasil ekstraksi JSON (maks. 5 entri terbaru) ke memori + sessionStorage. */
export function setCachedExtraction(
  hash: string | null,
  extraction: StoredAIExtraction,
  customSessionStorage?: StorageLike | null,
): void {
  if (!hash) {
    return;
  }

  const cleanEntry: CachedExtractEntry = {
    hash,
    extraction: structuredCloneSafe(extraction),
    cachedAt: new Date().toISOString(),
  };

  // Sinkronkan terlebih dahulu dengan entri sessionStorage bila memori baru terinisialisasi.
  if (memoryCache.size === 0) {
    const persisted = readPersistedCache(customSessionStorage);
    if (persisted.length > 0) {
      syncMemoryFromList(persisted);
    }
  }

  memoryCache.delete(hash);
  memoryCache.set(hash, cleanEntry);

  while (memoryCache.size > MAX_CLIENT_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }

  const boundedEntries = Array.from(memoryCache.values()).slice(-MAX_CLIENT_CACHE_ENTRIES);
  writeSessionJson(STORAGE_KEYS.extractCache, boundedEntries, customSessionStorage);
}

/** Bersihkan cache ekstraksi di memori dan sessionStorage (dipanggil saat Reset Demo). */
export function clearClientExtractCache(customSessionStorage?: StorageLike | null): void {
  memoryCache.clear();
  removeSessionKey(STORAGE_KEYS.extractCache, customSessionStorage);
}

/** Untuk diagnosa/pengujian: daftar entri cache aktif saat ini di memori. */
export function getMemoryCacheSize(): number {
  return memoryCache.size;
}

function structuredCloneSafe<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}
