"use client";

import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileAudio,
  ImagePlus,
  Loader2,
  PencilLine,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  compressImageToUnder200KB,
  formatFileSize,
  type OutputImageMimeType,
} from "@/lib/imageCompressor";
import {
  STORAGE_KEYS,
  readStorageJson,
  writeStorageJson,
  type StoredAIExtraction,
} from "@/lib/storage";
import { extractDateTimeHintsFromChat } from "@/lib/dateTimeParser";

export const MAX_SCREENSHOT_COUNT = 3;
export const MAX_TOTAL_PAYLOAD_BYTES = Math.round(3.5 * 1024 * 1024); // 3,5 MiB (3.670.016 B)
const API_EXTRACT_TIMEOUT_MS = 25_000;

const SUPPORTED_AUDIO_EXTENSIONS = /\.(ogg|mp3|wav|m4a|aac|opus|webm)$/i;

export interface ExtractMeta {
  modelUsed: string | null;
  source: "PRESET_CACHE" | "CLIENT_CACHE" | "AI" | "MANUAL_FALLBACK";
  latencyMs: number;
  attempts: Array<{
    model: string;
    outcome: "OK" | "TIMEOUT" | "RATE_LIMIT" | "OVERLOADED" | "ERROR";
  }>;
}

export interface UploadedImageAttachment {
  id: string;
  name: string;
  mimeType: OutputImageMimeType;
  base64: string;
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  file: File;
}

export interface UploadedAudioAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  previewUrl: string;
  file: File;
}

export interface DemoPresetItem {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  chatText: string;
  extraction: StoredAIExtraction;
}

export interface StepInputSubmitPayload {
  rawChat: string;
  activePresetId: string | null;
  screenshots: UploadedImageAttachment[];
  receiptPhoto: UploadedImageAttachment | null;
  voiceNote: UploadedAudioAttachment | null;
  extraction: StoredAIExtraction;
  meta: ExtractMeta;
  /** Diisi jika API gagal/timeout lalu otomatis masuk mode isi manual. */
  fallbackNotice: string | null;
}

export interface StepInputProps {
  rawChat: string;
  onRawChatChange: (value: string) => void;
  activePresetId: string | null;
  onActivePresetIdChange: (presetId: string | null) => void;
  onExtractionComplete: (payload: StepInputSubmitPayload) => void;
  onResetDemo: () => void;
}

/**
 * 2 contoh preset dari data kontrak Dev 1 (demoPresets.ts).
 * Saat integrasi (SCRUM-30), dapat langsung diimpor dari `@/data/demoPresets`.
 */
export const INPUT_DEMO_PRESETS: readonly DemoPresetItem[] = [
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

const AI_PROGRESS_STAGES = [
  "Membaca chat WA & VN...",
  "Mencocokkan resep & harga Pasar Beringharjo...",
  "Menyiapkan dokumen & rincian modal bahan...",
] as const;

const memoryExtractCache = new Map<string, StoredAIExtraction>();

interface PersistedCacheMap {
  [key: string]: StoredAIExtraction;
}

function isPersistedCacheMap(raw: unknown): raw is PersistedCacheMap {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

function isSupportedAudioFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("audio/")) {
    return true;
  }
  return SUPPORTED_AUDIO_EXTENSIONS.test(file.name || "");
}

function getUtf8ByteLength(text: string): number {
  if (!text) {
    return 0;
  }
  return new TextEncoder().encode(text).length;
}

/** Hitung sidik jari stabil untuk input teks + lampiran (sinkron cepat jika subtle tidak tersedia). */
async function computeInputCacheKey(params: {
  rawChat: string;
  screenshots: UploadedImageAttachment[];
  receiptPhoto: UploadedImageAttachment | null;
  voiceNote: UploadedAudioAttachment | null;
}): Promise<string> {
  const parts = [
    params.rawChat.trim(),
    ...params.screenshots.map((s) => `ss:${s.name}:${s.compressedBytes}:${s.base64.slice(0, 48)}`),
    params.receiptPhoto
      ? `rc:${params.receiptPhoto.name}:${params.receiptPhoto.compressedBytes}:${params.receiptPhoto.base64.slice(0, 48)}`
      : "rc:none",
    params.voiceNote ? `vn:${params.voiceNote.name}:${params.voiceNote.sizeBytes}` : "vn:none",
  ].join("|");

  if (typeof crypto !== "undefined" && crypto.subtle) {
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts));
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      return `sha256:${hex}`;
    } catch {
      // Fallback ke hash deterministik ringan bila context non-HTTPS memblokir crypto.subtle.
    }
  }

  let hash = 2166136261;
  for (let i = 0; i < parts.length; i++) {
    hash ^= parts.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a:${(hash >>> 0).toString(16)}:${parts.length}`;
}

function readClientExtractionCache(cacheKey: string): StoredAIExtraction | null {
  const inMemory = memoryExtractCache.get(cacheKey);
  if (inMemory) {
    return inMemory;
  }
  const persisted = readStorageJson<PersistedCacheMap>(
    STORAGE_KEYS.extractCache,
    isPersistedCacheMap,
    {},
  );
  const hit = persisted[cacheKey];
  if (hit) {
    memoryExtractCache.set(cacheKey, hit);
    return hit;
  }
  return null;
}

function writeClientExtractionCache(cacheKey: string, extraction: StoredAIExtraction): void {
  memoryExtractCache.set(cacheKey, extraction);
  const existing = readStorageJson<PersistedCacheMap>(
    STORAGE_KEYS.extractCache,
    isPersistedCacheMap,
    {},
  );
  // Batasi 20 entri terbaru agar localStorage tetap ringan.
  const entries = Object.entries(existing).filter(([k]) => k !== cacheKey);
  const trimmed = entries.slice(-19);
  const nextMap: PersistedCacheMap = Object.fromEntries([...trimmed, [cacheKey, extraction]]);
  writeStorageJson(STORAGE_KEYS.extractCache, nextMap);
}

/** Susun draf manual aman saat AI gagal/timeout agar pemilik bisa mengisi langsung di Langkah 2. */
export function buildManualFallbackExtraction(rawChat: string): StoredAIExtraction {
  const firstSnippet = rawChat.trim().split(/\r?\n/)[0]?.slice(0, 80) ?? "";
  const hints = extractDateTimeHintsFromChat(rawChat);
  return {
    customerName: {
      value: "",
      sourceQuote: firstSnippet,
      needsReview: true,
      reviewReason: "Isi nama pemesan secara manual.",
    },
    matchedRecipeId: null,
    menuName: {
      value: "",
      sourceQuote: "",
      needsReview: true,
      reviewReason: "Pilih menu resep atau ketik nama menu secara manual.",
    },
    quantity: {
      value: 50,
      sourceQuote: "",
      needsReview: true,
      reviewReason: "Pastikan jumlah box pesanan sesuai chat/nota.",
    },
    deliveryDate: {
      value: hints.deliveryDate,
      sourceQuote: hints.deliveryDate ? "Terbaca dari chat" : "",
      needsReview: true,
      reviewReason: hints.deliveryDate
        ? "Periksa ulang tanggal kirim hasil pembacaan otomatis."
        : "Isi tanggal kirim pesanan (mis. besok, Sabtu, atau tgl 6).",
    },
    deliveryTime: {
      value: hints.deliveryTime,
      sourceQuote: hints.deliveryTime ? "Terbaca dari chat" : "",
      needsReview: true,
      reviewReason: hints.deliveryTime
        ? "Periksa ulang jam kirim hasil pembacaan otomatis."
        : "Isi jam kirim pesanan (mis. jam 9 isuk atau 09.00 WIB).",
    },
    packagingType: {
      value: "BIASA",
      sourceQuote: "",
      needsReview: true,
      reviewReason: "Pilih kemasan biasa atau premium.",
    },
    packagingNote: {
      value: "",
      sourceQuote: "",
      needsReview: false,
    },
    agreedUnitPrice: {
      value: null,
      sourceQuote: "",
      needsReview: true,
      reviewReason: "Isi harga jual per box bila sudah disepakati.",
    },
    addons: [],
    specialNotes: firstSnippet ? [`Catatan awal: ${firstSnippet}`] : [],
    cancelledRevisions: [],
    ocrReceiptItems: [],
  };
}

function isValidExtractSuccess(
  raw: unknown,
): raw is { ok: true; data: StoredAIExtraction; meta?: ExtractMeta } {
  if (typeof raw !== "object" || raw === null) {
    return false;
  }
  const obj = raw as { ok?: unknown; data?: unknown };
  return obj.ok === true && typeof obj.data === "object" && obj.data !== null;
}

function ImageAttachmentRow({
  badge,
  attachment,
  disabled,
  onRemove,
}: {
  badge: string;
  attachment: UploadedImageAttachment;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <div className="flex min-w-0 items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- Thumbnail lokal data URL hasil kompresi canvas */}
        <img
          src={attachment.dataUrl}
          alt={`${badge}: ${attachment.name}`}
          className="h-12 w-12 shrink-0 rounded border border-rule object-cover bg-paper-2"
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{attachment.name}</p>
          <p className="nr-tabular text-xs text-ink-2">
            {badge} · {formatFileSize(attachment.compressedBytes)}
            {attachment.originalBytes > attachment.compressedBytes
              ? ` (dari ${formatFileSize(attachment.originalBytes)})`
              : ""}{" "}
            · {attachment.width}×{attachment.height}px
          </p>
        </div>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        aria-label={`Hapus ${badge} ${attachment.name}`}
        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-md border border-rule-2 px-2.5 text-xs font-medium text-ink-2 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] disabled:opacity-55"
      >
        <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Hapus</span>
      </button>
    </li>
  );
}

export function StepInput({
  rawChat,
  onRawChatChange,
  activePresetId,
  onActivePresetIdChange,
  onExtractionComplete,
  onResetDemo,
}: StepInputProps) {
  const textareaId = useId();
  const screenshotInputId = useId();
  const receiptInputId = useId();
  const voiceInputId = useId();

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);
  const voiceInputRef = useRef<HTMLInputElement | null>(null);

  const [screenshots, setScreenshots] = useState<UploadedImageAttachment[]>([]);
  const [receiptPhoto, setReceiptPhoto] = useState<UploadedImageAttachment | null>(null);
  const [voiceNote, setVoiceNote] = useState<UploadedAudioAttachment | null>(null);

  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [progressStageIndex, setProgressStageIndex] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const submitInFlightRef = useRef<boolean>(false);
  const voicePreviewUrlRef = useRef<string | null>(null);

  // Bersihkan object URL audio saat berganti file atau unmount.
  useEffect(() => {
    const prevUrl = voicePreviewUrlRef.current;
    const nextUrl = voiceNote?.previewUrl ?? null;
    if (prevUrl && prevUrl !== nextUrl) {
      URL.revokeObjectURL(prevUrl);
    }
    voicePreviewUrlRef.current = nextUrl;
  }, [voiceNote]);

  useEffect(() => {
    return () => {
      if (voicePreviewUrlRef.current) {
        URL.revokeObjectURL(voicePreviewUrlRef.current);
      }
    };
  }, []);

  function clearAttachments() {
    setScreenshots([]);
    setReceiptPhoto(null);
    setVoiceNote(null);
    if (screenshotInputRef.current) screenshotInputRef.current.value = "";
    if (receiptInputRef.current) receiptInputRef.current.value = "";
    if (voiceInputRef.current) voiceInputRef.current.value = "";
  }

  // Hitung ukuran payload total secara real-time (maksimal 3,5 MB).
  const sizeSummary = useMemo(() => {
    const textBytes = getUtf8ByteLength(rawChat);
    const screenshotBytes = screenshots.reduce((sum, item) => sum + item.compressedBytes, 0);
    const receiptBytes = receiptPhoto?.compressedBytes ?? 0;
    const voiceBytes = voiceNote?.sizeBytes ?? 0;
    const totalBytes = textBytes + screenshotBytes + receiptBytes + voiceBytes;
    const pct = Math.min(100, Math.round((totalBytes / MAX_TOTAL_PAYLOAD_BYTES) * 100));
    const isOverLimit = totalBytes > MAX_TOTAL_PAYLOAD_BYTES;
    const isNearLimit = !isOverLimit && pct >= 80;
    return {
      textBytes,
      screenshotBytes,
      receiptBytes,
      voiceBytes,
      totalBytes,
      pct,
      isOverLimit,
      isNearLimit,
    };
  }, [rawChat, screenshots, receiptPhoto, voiceNote]);

  function handleSelectPreset(preset: DemoPresetItem) {
    setErrorMessage(null);
    clearAttachments();
    onActivePresetIdChange(preset.id);
    onRawChatChange(preset.chatText);
  }

  function handleFreeInput() {
    setErrorMessage(null);
    const matchingPreset = INPUT_DEMO_PRESETS.find((p) => p.id === activePresetId);
    if (matchingPreset && rawChat.trim() === matchingPreset.chatText.trim()) {
      onRawChatChange("");
    }
    onActivePresetIdChange(null);
    textareaRef.current?.focus();
  }

  function handleResetAll() {
    clearAttachments();
    setErrorMessage(null);
    onResetDemo();
  }

  async function handleScreenshotsChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selected.length === 0) {
      return;
    }

    setErrorMessage(null);
    const remainingSlots = MAX_SCREENSHOT_COUNT - screenshots.length;
    if (remainingSlots <= 0) {
      setErrorMessage(
        `Maksimal ${MAX_SCREENSHOT_COUNT} screenshot chat WA. Hapus salah satu untuk mengganti.`,
      );
      return;
    }

    const filesToProcess = selected.slice(0, remainingSlots);
    const skippedCount = selected.length - filesToProcess.length;

    setIsCompressing(true);
    try {
      const nextItems: UploadedImageAttachment[] = [];
      let runningBytes = sizeSummary.totalBytes;

      for (const file of filesToProcess) {
        const compressed = await compressImageToUnder200KB(file);
        if (runningBytes + compressed.compressedBytes > MAX_TOTAL_PAYLOAD_BYTES) {
          setErrorMessage(
            `Total ukuran lampiran melebihi batas 3,5 MB. Kurangi ukuran atau hapus file lain terlebih dahulu.`,
          );
          break;
        }
        runningBytes += compressed.compressedBytes;
        nextItems.push({
          id: `ss-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: compressed.file.name,
          mimeType: compressed.mimeType,
          base64: compressed.base64,
          dataUrl: compressed.dataUrl,
          originalBytes: compressed.originalBytes,
          compressedBytes: compressed.compressedBytes,
          width: compressed.width,
          height: compressed.height,
          file: compressed.file,
        });
      }

      if (nextItems.length > 0) {
        setScreenshots((prev) => [...prev, ...nextItems]);
      }
      if (skippedCount > 0) {
        setErrorMessage(
          `Hanya ${MAX_SCREENSHOT_COUNT} screenshot yang dapat dilampirkan. ${skippedCount} foto berlebih dilewati.`,
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Gagal memproses screenshot. Gunakan format JPG, PNG, atau WebP.",
      );
    } finally {
      setIsCompressing(false);
    }
  }

  async function handleReceiptChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setErrorMessage(null);
    setIsCompressing(true);
    try {
      const compressed = await compressImageToUnder200KB(file);
      const baseWithoutOldReceipt =
        sizeSummary.totalBytes - (receiptPhoto?.compressedBytes ?? 0);
      if (baseWithoutOldReceipt + compressed.compressedBytes > MAX_TOTAL_PAYLOAD_BYTES) {
        setErrorMessage(
          "Total ukuran file melebihi batas 3,5 MB. Hapus lampiran lain sebelum mengunggah foto nota.",
        );
        return;
      }

      setReceiptPhoto({
        id: `rc-${Date.now()}`,
        name: compressed.file.name,
        mimeType: compressed.mimeType,
        base64: compressed.base64,
        dataUrl: compressed.dataUrl,
        originalBytes: compressed.originalBytes,
        compressedBytes: compressed.compressedBytes,
        width: compressed.width,
        height: compressed.height,
        file: compressed.file,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Gagal memproses foto nota. Gunakan format JPG, PNG, atau WebP.",
      );
    } finally {
      setIsCompressing(false);
    }
  }

  function handleVoiceChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setErrorMessage(null);
    if (!isSupportedAudioFile(file)) {
      setErrorMessage("Format audio VN belum didukung. Gunakan file .ogg, .mp3, atau .wav.");
      return;
    }
    if (file.size === 0) {
      setErrorMessage("File rekaman suara kosong.");
      return;
    }

    const baseWithoutOldVoice = sizeSummary.totalBytes - (voiceNote?.sizeBytes ?? 0);
    if (baseWithoutOldVoice + file.size > MAX_TOTAL_PAYLOAD_BYTES) {
      setErrorMessage(
        `Ukuran VN (${formatFileSize(file.size)}) membuat total lampiran melebihi batas 3,5 MB. Gunakan rekaman yang lebih singkat.`,
      );
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setVoiceNote({
      id: `vn-${Date.now()}`,
      name: file.name,
      mimeType: file.type || "audio/ogg",
      sizeBytes: file.size,
      previewUrl,
      file,
    });
  }

  async function handleSubmit() {
    if (submitInFlightRef.current) {
      return;
    }
    submitInFlightRef.current = true;
    setErrorMessage(null);

    try {
      const hasAnyInput =
        rawChat.trim().length > 0 ||
        screenshots.length > 0 ||
        receiptPhoto !== null ||
        voiceNote !== null;

      if (!hasAnyInput) {
        setErrorMessage(
          "Tempel chat WA, unggah screenshot/foto nota, atau lampirkan VN terlebih dahulu.",
        );
        textareaRef.current?.focus();
        return;
      }

      if (sizeSummary.isOverLimit) {
        setErrorMessage(
          `Total ukuran lampiran (${formatFileSize(sizeSummary.totalBytes)}) melebihi batas 3,5 MB. Hapus sebagian lampiran sebelum melanjutkan.`,
        );
        return;
      }

      const startTime = performance.now();
      const hasAttachments =
        screenshots.length > 0 || receiptPhoto !== null || voiceNote !== null;

      // 1. Cek Preset Cache statis (< 200ms, 0 kuota API) bila teks contoh belum diubah juri.
      const matchedPreset = !hasAttachments
        ? INPUT_DEMO_PRESETS.find((p) => p.chatText.trim() === rawChat.trim())
        : undefined;

      if (matchedPreset) {
        const latencyMs = Math.max(1, Math.round(performance.now() - startTime));
        onActivePresetIdChange(matchedPreset.id);
        onExtractionComplete({
          rawChat,
          activePresetId: matchedPreset.id,
          screenshots,
          receiptPhoto,
          voiceNote,
          extraction: matchedPreset.extraction,
          meta: {
            modelUsed: null,
            source: "PRESET_CACHE",
            latencyMs,
            attempts: [],
          },
          fallbackNotice: null,
        });
        return;
      }

      // 2. Cek Client Cache lokal berdasarkan hash konten input (< 200ms).
      const cacheKey = await computeInputCacheKey({
        rawChat,
        screenshots,
        receiptPhoto,
        voiceNote,
      });
      const cachedExtraction = readClientExtractionCache(cacheKey);
      if (cachedExtraction) {
        const latencyMs = Math.max(1, Math.round(performance.now() - startTime));
        onExtractionComplete({
          rawChat,
          activePresetId,
          screenshots,
          receiptPhoto,
          voiceNote,
          extraction: cachedExtraction,
          meta: {
            modelUsed: null,
            source: "CLIENT_CACHE",
            latencyMs,
            attempts: [],
          },
          fallbackNotice: null,
        });
        return;
      }

      // 3. Jalankan ekstraksi API dengan progress 3 tahap dan fallback manual aman bila gagal/timeout.
      setIsSubmitting(true);
      setProgressStageIndex(0);

      const stageTimer1 = window.setTimeout(() => setProgressStageIndex(1), 700);
      const stageTimer2 = window.setTimeout(() => setProgressStageIndex(2), 1600);
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), API_EXTRACT_TIMEOUT_MS);

      try {
        const formData = new FormData();
        formData.append("chatText", rawChat);
        for (const ss of screenshots) {
          formData.append("screenshots", ss.file, ss.name);
        }
        if (receiptPhoto) {
          formData.append("receiptPhoto", receiptPhoto.file, receiptPhoto.name);
        }
        if (voiceNote) {
          formData.append("voiceNote", voiceNote.file, voiceNote.name);
        }

        const response = await fetch("/api/extract", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        let parsedBody: unknown = null;
        try {
          parsedBody = await response.json();
        } catch {
          parsedBody = null;
        }

        if (response.ok && isValidExtractSuccess(parsedBody)) {
          const latencyMs = Math.max(1, Math.round(performance.now() - startTime));
          writeClientExtractionCache(cacheKey, parsedBody.data);
          onExtractionComplete({
            rawChat,
            activePresetId,
            screenshots,
            receiptPhoto,
            voiceNote,
            extraction: parsedBody.data,
            meta: parsedBody.meta ?? {
              modelUsed: "gemini",
              source: "AI",
              latencyMs,
              attempts: [{ model: "gemini", outcome: "OK" }],
            },
            fallbackNotice: null,
          });
          return;
        }

        const latencyMs = Math.max(1, Math.round(performance.now() - startTime));
        onExtractionComplete({
          rawChat,
          activePresetId,
          screenshots,
          receiptPhoto,
          voiceNote,
          extraction: buildManualFallbackExtraction(rawChat),
          meta: {
            modelUsed: null,
            source: "MANUAL_FALLBACK",
            latencyMs,
            attempts: [],
          },
          fallbackNotice:
            "Pembaca otomatis sedang sibuk atau belum terhubung. Silakan isi & cek rincian pesanan secara manual — perhitungan modal bahan tetap berjalan otomatis.",
        });
      } catch {
        const latencyMs = Math.max(1, Math.round(performance.now() - startTime));
        onExtractionComplete({
          rawChat,
          activePresetId,
          screenshots,
          receiptPhoto,
          voiceNote,
          extraction: buildManualFallbackExtraction(rawChat),
          meta: {
            modelUsed: null,
            source: "MANUAL_FALLBACK",
            latencyMs,
            attempts: [],
          },
          fallbackNotice:
            "Koneksi ke pembaca otomatis terputus atau melewati batas waktu. Pesanan dibuka dalam mode isi manual tanpa kehilangan data Anda.",
        });
      } finally {
        window.clearTimeout(stageTimer1);
        window.clearTimeout(stageTimer2);
        window.clearTimeout(timeoutId);
        setIsSubmitting(false);
      }
    } finally {
      submitInFlightRef.current = false;
    }
  }

  return (
    <div className="space-y-5">
      {/* Bar Preset Demo (Editable oleh juri) + Input Bebas + Reset Demo */}
      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">
          Contoh cepat (teks bisa langsung diedit)
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {INPUT_DEMO_PRESETS.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSelectPreset(preset)}
                className={[
                  "min-h-[44px] rounded-md border px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150 active:translate-y-px disabled:opacity-55",
                  isSelected
                    ? "border-accent bg-[var(--color-ok-bg)] text-[var(--color-ok-ink)]"
                    : "border-rule-2 bg-paper-2 text-ink hover:bg-paper-3",
                ].join(" ")}
              >
                {preset.label}
              </button>
            );
          })}

          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleFreeInput}
            className={[
              "inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150 active:translate-y-px disabled:opacity-55",
              activePresetId === null
                ? "border-ink-2 bg-paper-3 text-ink"
                : "border-rule-2 bg-paper text-ink-2 hover:bg-paper-2",
            ].join(" ")}
          >
            <PencilLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Input Bebas</span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleResetAll}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-rule-2 bg-paper px-3 text-sm font-medium text-ink-2 whitespace-nowrap transition-colors duration-150 hover:bg-paper-2 hover:text-ink active:translate-y-px disabled:opacity-55"
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Reset Demo</span>
          </button>
        </div>
      </div>

      {/* Input Teks Chat WA (font minimum 16px agar iOS tidak auto-zoom) */}
      <div>
        <label htmlFor={textareaId} className="mb-1.5 block text-sm font-semibold text-ink">
          Tempel chat WhatsApp atau revisi pesanan
        </label>
        <textarea
          ref={textareaRef}
          id={textareaId}
          rows={5}
          value={rawChat}
          disabled={isSubmitting}
          onChange={(e) => onRawChatChange(e.target.value)}
          placeholder="Contoh: Bu pesan 50 box ayam bakar sambal bawang buat Sabtu jam 10.00 WIB, dus sing apik, tambah lalapan..."
          className="nr-input text-base resize-y min-h-[8rem]"
        />
        <p className="nr-helper mt-1 text-ink-2">
          Revisi terbaru di bagian bawah obrolan akan dipakai; perubahan lama ditandai sebagai{" "}
          <span className="font-medium text-ink">Revisi Batal</span>.
        </p>
      </div>

      {/* Grid Upload Multimodal: Screenshot WA (1-3), Foto Nota (1 kamera), Voice Note (1) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {/* 1. Screenshot Chat WA (1-3) */}
        <div className="rounded-md border border-rule bg-paper-2 p-3 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Screenshot WA</span>
              <span className="nr-tabular text-xs font-medium text-muted">
                {screenshots.length}/{MAX_SCREENSHOT_COUNT}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-2">
              Maks. 3 gambar, otomatis diperkecil &lt;200 KB.
            </p>
          </div>

          <label
            htmlFor={screenshotInputId}
            className={[
              "inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-rule-2 bg-paper px-3 text-sm font-medium text-ink transition-colors hover:bg-paper-3",
              screenshots.length >= MAX_SCREENSHOT_COUNT || isSubmitting || isCompressing
                ? "opacity-55 pointer-events-none"
                : "",
            ].join(" ")}
          >
            <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Pilih Screenshot</span>
          </label>
          <input
            ref={screenshotInputRef}
            id={screenshotInputId}
            type="file"
            accept="image/*"
            multiple
            disabled={screenshots.length >= MAX_SCREENSHOT_COUNT || isSubmitting || isCompressing}
            onChange={handleScreenshotsChange}
            className="sr-only text-base"
          />
        </div>

        {/* 2. Foto Nota Belanja (1, capture environment) */}
        <div className="rounded-md border border-rule bg-paper-2 p-3 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Foto Nota Pasar</span>
              <span className="nr-tabular text-xs font-medium text-muted">
                {receiptPhoto ? "1/1" : "0/1"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-2">
              Buka kamera belakang untuk foto struk supplier.
            </p>
          </div>

          <label
            htmlFor={receiptInputId}
            className={[
              "inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-rule-2 bg-paper px-3 text-sm font-medium text-ink transition-colors hover:bg-paper-3",
              isSubmitting || isCompressing ? "opacity-55 pointer-events-none" : "",
            ].join(" ")}
          >
            <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{receiptPhoto ? "Ganti Foto Nota" : "Foto / Unggah Nota"}</span>
          </label>
          <input
            ref={receiptInputRef}
            id={receiptInputId}
            type="file"
            accept="image/*"
            capture="environment"
            disabled={isSubmitting || isCompressing}
            onChange={handleReceiptChange}
            className="sr-only text-base"
          />
        </div>

        {/* 3. Voice Note WA (opsional) */}
        <div className="rounded-md border border-rule bg-paper-2 p-3 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Voice Note (VN)</span>
              <span className="nr-tabular text-xs font-medium text-muted">
                {voiceNote ? "1/1" : "Opsional"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-2">
              Rekaman .ogg, .mp3, atau .wav dari WA pelanggan.
            </p>
          </div>

          <label
            htmlFor={voiceInputId}
            className={[
              "inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-rule-2 bg-paper px-3 text-sm font-medium text-ink transition-colors hover:bg-paper-3",
              isSubmitting || isCompressing ? "opacity-55 pointer-events-none" : "",
            ].join(" ")}
          >
            <FileAudio className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{voiceNote ? "Ganti File VN" : "Unggah Audio VN"}</span>
          </label>
          <input
            ref={voiceInputRef}
            id={voiceInputId}
            type="file"
            accept="audio/*,.ogg,.mp3,.wav"
            disabled={isSubmitting || isCompressing}
            onChange={handleVoiceChange}
            className="sr-only text-base"
          />
        </div>
      </div>

      {/* Daftar Thumbnail + Nama + Ukuran + Hapus per File */}
      {(screenshots.length > 0 || receiptPhoto !== null || voiceNote !== null || isCompressing) && (
        <div className="space-y-2 rounded-md border border-rule bg-paper p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">
              Lampiran siap diproses
            </span>
            {isCompressing && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Memperkecil foto di bawah 200 KB…
              </span>
            )}
          </div>

          <ul className="divide-y divide-rule">
            {screenshots.map((item, idx) => (
              <ImageAttachmentRow
                key={item.id}
                badge={`Screenshot #${idx + 1}`}
                attachment={item}
                disabled={isSubmitting}
                onRemove={() =>
                  setScreenshots((prev) => prev.filter((ss) => ss.id !== item.id))
                }
              />
            ))}

            {receiptPhoto && (
              <ImageAttachmentRow
                badge="Foto nota pasar"
                attachment={receiptPhoto}
                disabled={isSubmitting}
                onRemove={() => setReceiptPhoto(null)}
              />
            )}

            {voiceNote && (
              <li className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-rule bg-paper-2 text-ink-2">
                    <FileAudio className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="truncate text-sm font-medium text-ink">{voiceNote.name}</p>
                    <p className="nr-tabular text-xs text-ink-2">
                      Audio VN · {formatFileSize(voiceNote.sizeBytes)}
                    </p>
                    <audio controls src={voiceNote.previewUrl} className="h-8 w-full max-w-xs" />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setVoiceNote(null)}
                  aria-label={`Hapus audio VN ${voiceNote.name}`}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-md border border-rule-2 px-2.5 text-xs font-medium text-ink-2 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] disabled:opacity-55"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Hapus</span>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Live Size Meter Total 3,5 MB */}
      <div className="rounded-md border border-rule bg-paper-2 px-3 py-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-ink-2">Total ukuran data (maks. 3,5 MB)</span>
          <span
            className={[
              "nr-tabular font-semibold",
              sizeSummary.isOverLimit
                ? "text-[var(--color-danger-ink)]"
                : sizeSummary.isNearLimit
                  ? "text-[var(--color-warn-ink)]"
                  : "text-ink",
            ].join(" ")}
          >
            {formatFileSize(sizeSummary.totalBytes)} / 3,5 MB ({sizeSummary.pct}%)
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Total ukuran lampiran terhadap batas 3,5 MB"
          aria-valuemin={0}
          aria-valuemax={MAX_TOTAL_PAYLOAD_BYTES}
          aria-valuenow={Math.min(sizeSummary.totalBytes, MAX_TOTAL_PAYLOAD_BYTES)}
          className="h-2 w-full overflow-hidden rounded-full bg-paper-3"
        >
          <div
            className={[
              "h-full transition-[width] duration-150",
              sizeSummary.isOverLimit
                ? "bg-[var(--color-danger-ink)]"
                : sizeSummary.isNearLimit
                  ? "bg-[var(--color-warn-ink)]"
                  : "bg-accent",
            ].join(" ")}
            style={{ width: `${sizeSummary.pct}%` }}
          />
        </div>
      </div>

      {/* Pesan Validasi Lokal (sebelum kirim) */}
      {errorMessage && (
        <div
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-md border border-[var(--color-danger-rule)] bg-[var(--color-danger-bg)] p-3 text-sm text-[var(--color-danger-ink)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Progress 3 Tahap Saat AI Memproses */}
      {isSubmitting && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border border-rule-2 bg-paper-2 p-3.5 space-y-2.5"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-2">
            Sedang memproses pesanan…
          </p>
          <ol className="space-y-2">
            {AI_PROGRESS_STAGES.map((label, index) => {
              const isDone = index < progressStageIndex;
              const isCurrent = index === progressStageIndex;
              return (
                <li
                  key={label}
                  className={[
                    "flex items-center gap-2.5 text-sm",
                    isCurrent
                      ? "font-semibold text-ink"
                      : isDone
                        ? "text-[var(--color-ok-ink)]"
                        : "text-muted",
                  ].join(" ")}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : isCurrent ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden="true" />
                  ) : (
                    <span
                      className="inline-block h-4 w-4 shrink-0 rounded-full border border-rule-2"
                      aria-hidden="true"
                    />
                  )}
                  <span>{label}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {/* Tombol Aksi Utama */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
        <p className="text-xs text-ink-2 max-w-[44ch]">
          Semua angka <span className="font-medium text-ink">Modal Bahan</span> &amp;{" "}
          <span className="font-medium text-ink">Uang Belanja Pasar</span> dihitung di kode
          memakai acuan Pasar Beringharjo, bukan ditebak AI.
        </p>

        <button
          type="button"
          disabled={isSubmitting || isCompressing || sizeSummary.isOverLimit}
          onClick={handleSubmit}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-accent px-5 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)] active:translate-y-px disabled:opacity-55 disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>Memproses…</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Hitung Modal Bahan</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
