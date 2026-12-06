"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileAudio,
  ImagePlus,
  Loader2,
  PencilLine,
  Trash2,
} from "lucide-react";
import {
  compressImageToUnder200KB,
  formatFileSize,
  type OutputImageMimeType,
} from "@/lib/imageCompressor";
import { loadRecipes, type StoredAIExtraction } from "@/lib/storage";
import { DEFAULT_RECIPES } from "@/lib/reviewCalculator";
import {
  DEMO_INPUT_PRESETS,
  computeCanonicalInputHash,
  getCachedExtraction,
  lookupPresetCache,
  setCachedExtraction,
  type DemoPresetEntry,
} from "@/lib/ai/cache";
import { extractDateTimeHintsFromChat } from "@/lib/dateTimeParser";

export const MAX_SCREENSHOT_COUNT = 3;
export const MAX_VOICE_NOTE_BYTES = 4 * 1024 * 1024; // 4 MiB (selaras dengan server, aman di bawah 4,5 MB Vercel)
export const MAX_TOTAL_PAYLOAD_BYTES = 4 * 1024 * 1024; // 4 MiB (4.194.304 B < 4,5 MB Vercel)
const API_EXTRACT_TIMEOUT_MS = 55_000;

const SUPPORTED_AUDIO_EXTENSIONS = /\.(ogg|mp3|wav|m4a|mp4|aac|opus)$/i;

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

export type DemoPresetItem = DemoPresetEntry;

export const INPUT_DEMO_PRESETS: readonly DemoPresetItem[] = DEMO_INPUT_PRESETS;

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

export interface StepInputAttachmentSummary {
  screenshotCount: number;
  hasReceipt: boolean;
  hasVoiceNote: boolean;
}

export interface StepInputProps {
  rawChat: string;
  onRawChatChange: (value: string) => void;
  activePresetId: string | null;
  onActivePresetIdChange: (presetId: string | null) => void;
  onExtractionComplete: (payload: StepInputSubmitPayload) => void;
  onResetDemo?: () => void;
  onAttachmentsSummaryChange?: (summary: StepInputAttachmentSummary) => void;
}

const AI_PROGRESS_STAGES = [
  "Membaca revisi chat...",
  "Mencocokkan harga Beringharjo...",
  "Menghitung modal & margin...",
] as const;

function isSupportedAudioFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("audio/") || mime === "video/mp4") {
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

function isValidExtractFailure(
  raw: unknown,
): raw is {
  ok: false;
  fallback?: string;
  reason?: string;
  meta?: ExtractMeta & { errorCode?: string };
} {
  if (typeof raw !== "object" || raw === null) {
    return false;
  }
  const obj = raw as { ok?: unknown };
  return obj.ok === false;
}

const BLOCKING_INPUT_ERROR_CODES = new Set([
  "INVALID_INPUT",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA",
  "FORBIDDEN_ORIGIN",
]);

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
          className="h-11 w-11 shrink-0 rounded-md border border-rule object-cover bg-paper-2"
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{attachment.name}</p>
          <p className="nr-tabular tabular-nums text-xs text-ink-2">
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
        className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] shrink-0 items-center justify-center gap-1 rounded-md border border-rule px-2.5 text-xs font-medium text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] disabled:opacity-55"
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
  onAttachmentsSummaryChange,
}: StepInputProps) {
  const textareaId = useId();
  const screenshotInputId = useId();
  const receiptInputId = useId();
  const receiptCameraInputId = useId();
  const voiceInputId = useId();

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);
  const receiptCameraInputRef = useRef<HTMLInputElement | null>(null);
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

  useEffect(() => {
    onAttachmentsSummaryChange?.({
      screenshotCount: screenshots.length,
      hasReceipt: receiptPhoto !== null,
      hasVoiceNote: voiceNote !== null,
    });
  }, [screenshots.length, receiptPhoto, voiceNote, onAttachmentsSummaryChange]);

  function clearAttachments() {
    setScreenshots([]);
    setReceiptPhoto(null);
    setVoiceNote(null);
    if (screenshotInputRef.current) screenshotInputRef.current.value = "";
    if (receiptInputRef.current) receiptInputRef.current.value = "";
    if (receiptCameraInputRef.current) receiptCameraInputRef.current.value = "";
    if (voiceInputRef.current) voiceInputRef.current.value = "";
  }

  // Hitung ukuran payload total secara real-time (maksimal 4 MB).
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
            `Total ukuran lampiran melebihi batas 4 MB. Kurangi ukuran atau hapus file lain terlebih dahulu.`,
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
          "Total ukuran file melebihi batas 4 MB. Hapus lampiran lain sebelum mengunggah foto nota.",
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
      setErrorMessage("Format audio VN belum didukung. Gunakan file .ogg, .opus, .mp3, .wav, .m4a, atau .mp4.");
      return;
    }
    if (file.size === 0) {
      setErrorMessage("File rekaman suara kosong.");
      return;
    }
    if (file.size > MAX_VOICE_NOTE_BYTES) {
      setErrorMessage(
        `Ukuran VN (${formatFileSize(file.size)}) melebihi batas maksimal 4 MB (batas upload server Vercel 4,5 MB). Gunakan format .ogg/.mp3 atau potong rekaman.`,
      );
      return;
    }

    const baseWithoutOldVoice = sizeSummary.totalBytes - (voiceNote?.sizeBytes ?? 0);
    if (baseWithoutOldVoice + file.size > MAX_TOTAL_PAYLOAD_BYTES) {
      setErrorMessage(
        `Ukuran VN (${formatFileSize(file.size)}) membuat total lampiran melebihi batas 4 MB. Kurangi lampiran foto atau gunakan audio yang lebih singkat.`,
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

      if (
        receiptPhoto !== null &&
        rawChat.trim().length === 0 &&
        screenshots.length === 0 &&
        voiceNote === null
      ) {
        setErrorMessage(
          "Foto nota sudah terlampir, tetapi perlu dilengkapi chat WA, screenshot chat, atau voice note pesanan (atau pilih Contoh 1/2 di atas) agar AI bisa membaca menu dan jumlah box.",
        );
        textareaRef.current?.focus();
        return;
      }

      if (sizeSummary.isOverLimit) {
        setErrorMessage(
          `Total ukuran lampiran (${formatFileSize(sizeSummary.totalBytes)}) melebihi batas 4 MB. Hapus sebagian lampiran sebelum melanjutkan.`,
        );
        return;
      }

      const startTime = performance.now();
      const hasAttachments =
        screenshots.length > 0 || receiptPhoto !== null || voiceNote !== null;

      // 1. Cek Preset Cache statis (< 200ms, 0 kuota API) bila teks contoh belum diubah juri.
      const matchedPreset = lookupPresetCache({ rawChat, hasAttachments });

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

      // 2. Cek Client Cache SHA-256 kanonik di memori + sessionStorage (< 200ms).
      // Memakai file terkompresi via arrayBuffer(), bukan file mentah sebelum kompresi.
      const cacheHash = await computeCanonicalInputHash({
        rawChat,
        screenshots: screenshots.map((s) => s.file),
        receiptPhoto: receiptPhoto?.file ?? null,
        voiceNote: voiceNote?.file ?? null,
      });
      const cachedExtraction = getCachedExtraction(cacheHash);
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
        formData.append("chat", rawChat);
        for (const ss of screenshots) {
          formData.append("screenshots", ss.file, ss.name);
        }
        if (receiptPhoto) {
          formData.append("receipt", receiptPhoto.file, receiptPhoto.name);
        }
        if (voiceNote) {
          formData.append("voiceNote", voiceNote.file, voiceNote.name);
        }
        const activeRecipes = loadRecipes(DEFAULT_RECIPES)
          .filter((r) => /^[A-Za-z0-9_-]{1,80}$/.test(r.id) && r.name.trim().length > 0)
          .slice(0, 30)
          .map((r) => ({ id: r.id, name: r.name.trim().slice(0, 80) }));
        if (activeRecipes.length > 0) {
          formData.append("recipes", JSON.stringify(activeRecipes));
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
          setCachedExtraction(cacheHash, parsedBody.data);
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

        if (isValidExtractFailure(parsedBody)) {
          const errorCode = parsedBody.meta?.errorCode;
          const isClientInputError =
            (errorCode !== undefined && BLOCKING_INPUT_ERROR_CODES.has(errorCode)) ||
            (response.status >= 400 && response.status < 500 && response.status !== 429);
          if (isClientInputError) {
            setErrorMessage(
              parsedBody.reason ||
                "Input atau lampiran tidak valid. Periksa kembali chat atau file Anda.",
            );
            return;
          }
        }

        const latencyMs = Math.max(1, Math.round(performance.now() - startTime));
        const serverMeta = isValidExtractFailure(parsedBody) ? parsedBody.meta : undefined;
        const serverReason = isValidExtractFailure(parsedBody) ? parsedBody.reason : undefined;
        onExtractionComplete({
          rawChat,
          activePresetId,
          screenshots,
          receiptPhoto,
          voiceNote,
          extraction: buildManualFallbackExtraction(rawChat),
          meta: serverMeta ?? {
            modelUsed: null,
            source: "MANUAL_FALLBACK",
            latencyMs,
            attempts: [],
          },
          fallbackNotice:
            serverReason ||
            "Pembaca otomatis sedang sibuk atau belum terhubung. Silakan isi & cek rincian pesanan secara manual, perhitungan modal bahan tetap berjalan otomatis.",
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

  const nonEmptyLines = useMemo(() => {
    if (!rawChat.trim()) return 0;
    return rawChat
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0).length;
  }, [rawChat]);

  return (
    <div className="space-y-5">
      {/* Lembar Input Chat WA + Bar Contoh Cepat menyatu rapi */}
      <div className="rounded-lg border border-rule bg-card overflow-hidden focus-within:border-accent">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-paper-2/55 px-3.5 py-2.5">
          <label
            htmlFor={textareaId}
            className="text-xs font-semibold uppercase tracking-wide text-ink-2"
          >
            Chat WhatsApp / Revisi Pesanan
          </label>

          <div
            role="group"
            aria-label="Contoh cepat"
            className="flex flex-wrap items-center gap-1.5"
          >
            {INPUT_DEMO_PRESETS.map((preset) => {
              const isSelected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSelectPreset(preset)}
                  className={[
                    "inline-flex min-h-[44px] sm:min-h-[34px] shrink-0 items-center rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 disabled:opacity-55",
                    isSelected
                      ? "border-accent bg-accent text-accent-ink font-semibold"
                      : "border-rule bg-card text-ink hover:bg-paper-2",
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
                "inline-flex min-h-[44px] sm:min-h-[34px] shrink-0 items-center gap-1 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 disabled:opacity-55",
                activePresetId === null
                  ? "border-ink/40 bg-paper-2 text-ink font-semibold"
                  : "border-rule bg-card text-ink-2 hover:bg-paper-2 hover:text-ink",
              ].join(" ")}
            >
              <PencilLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Input Bebas</span>
            </button>
          </div>
        </div>

        <textarea
          ref={textareaRef}
          id={textareaId}
          rows={9}
          maxLength={20000}
          value={rawChat}
          disabled={isSubmitting}
          onChange={(e) => {
            const nextValue = e.target.value;
            onRawChatChange(nextValue);
            if (activePresetId !== null) {
              const currentPreset = INPUT_DEMO_PRESETS.find((p) => p.id === activePresetId);
              if (!currentPreset || currentPreset.chatText.trim() !== nextValue.trim()) {
                onActivePresetIdChange(null);
              }
            }
          }}
          placeholder="Contoh: Bu pesan 50 box ayam bakar sambal bawang buat Sabtu jam 10.00 WIB, dus sing apik, tambah lalapan..."
          className="block w-full min-h-[14.5rem] resize-y bg-card px-4 py-3 text-base sm:text-[15px] leading-relaxed text-ink placeholder:text-muted focus:outline-none disabled:opacity-55"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule bg-paper/50 px-4 py-2 text-xs text-ink-2">
          <span>
            Revisi terbaru di bawah obrolan otomatis dipakai; perubahan lama ditandai{" "}
            <strong className="font-semibold text-ink">Revisi Batal</strong>.
          </span>
          <span className="nr-tabular tabular-nums font-mono text-[11px] text-muted whitespace-nowrap">
            {nonEmptyLines > 0 ? `${nonEmptyLines} baris` : "Belum ada teks"}
          </span>
        </div>
      </div>

      {/* Tray Lampiran Multimodal Terpadu (tanpa kartu-kartu kecil terpisah & tanpa tombol kamera yatim) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-2">
            Lampiran Opsional
          </h2>
          <span className="text-xs text-muted">
            Foto dikompres otomatis &lt;200 KB · Batas total 4 MB
          </span>
        </div>

        <div className="rounded-lg border border-rule bg-card divide-y divide-rule">
          {/* Baris 1: Screenshot Chat WA */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <ImagePlus
                className={[
                  "h-4 w-4 shrink-0",
                  screenshots.length > 0 ? "text-[var(--color-ok-ink)]" : "text-ink-2",
                ].join(" ")}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  Screenshot Chat WA{" "}
                  <span className="nr-tabular tabular-nums font-mono text-xs text-ink-2 ml-1">
                    ({screenshots.length}/{MAX_SCREENSHOT_COUNT})
                  </span>
                </p>
                <p className="text-xs text-ink-2">
                  Unggah hingga 3 tangkapan layar obrolan bila malas menyalin teks
                </p>
              </div>
            </div>
            <label
              htmlFor={screenshotInputId}
              className={[
                "inline-flex min-h-[44px] sm:min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-semibold whitespace-nowrap transition-colors duration-150",
                screenshots.length > 0
                  ? "border-[var(--color-ok-ink)] bg-[var(--color-ok-ink)] text-card"
                  : "border-rule bg-paper text-ink hover:bg-paper-2",
                screenshots.length >= MAX_SCREENSHOT_COUNT || isSubmitting || isCompressing
                  ? "opacity-50 pointer-events-none"
                  : "",
              ].join(" ")}
            >
              <span>{screenshots.length > 0 ? "+ Tambah foto" : "Pilih foto"}</span>
            </label>
            <input
              ref={screenshotInputRef}
              id={screenshotInputId}
              type="file"
              accept="image/*"
              multiple
              disabled={
                screenshots.length >= MAX_SCREENSHOT_COUNT || isSubmitting || isCompressing
              }
              onChange={handleScreenshotsChange}
              className="sr-only text-base"
            />
          </div>

          {/* Baris 2: Foto Nota Pasar (2 opsi eksplisit Galeri + Kamera sejajar dalam satu baris) */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <Camera
                className={[
                  "h-4 w-4 shrink-0",
                  receiptPhoto !== null ? "text-[var(--color-ok-ink)]" : "text-ink-2",
                ].join(" ")}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  Foto Nota Pasar{" "}
                  <span className="nr-tabular tabular-nums font-mono text-xs text-ink-2 ml-1">
                    ({receiptPhoto ? "1/1" : "0/1"})
                  </span>
                </p>
                <p className="text-xs text-ink-2">
                  Harga nota supplier dipakai sebagai acuan Lapis 2 setelah dikonfirmasi
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor={receiptInputId}
                className={[
                  "inline-flex min-h-[44px] sm:min-h-[38px] cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-semibold whitespace-nowrap transition-colors duration-150",
                  receiptPhoto !== null
                    ? "border-[var(--color-ok-ink)] bg-[var(--color-ok-ink)] text-card"
                    : "border-rule bg-paper text-ink hover:bg-paper-2",
                  isSubmitting || isCompressing ? "opacity-50 pointer-events-none" : "",
                ].join(" ")}
              >
                <ImagePlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Dari galeri</span>
              </label>
              <input
                ref={receiptInputRef}
                id={receiptInputId}
                type="file"
                accept="image/*"
                disabled={isSubmitting || isCompressing}
                onChange={handleReceiptChange}
                className="sr-only text-base"
              />

              <label
                htmlFor={receiptCameraInputId}
                className={[
                  "inline-flex min-h-[44px] sm:min-h-[38px] cursor-pointer items-center gap-1.5 rounded-md border border-rule bg-paper px-3 text-xs font-semibold text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2",
                  isSubmitting || isCompressing ? "opacity-50 pointer-events-none" : "",
                ].join(" ")}
              >
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Kamera</span>
              </label>
              <input
                ref={receiptCameraInputRef}
                id={receiptCameraInputId}
                type="file"
                accept="image/*"
                capture="environment"
                disabled={isSubmitting || isCompressing}
                onChange={handleReceiptChange}
                className="sr-only text-base"
              />
            </div>
          </div>

          {/* Baris 3: Voice Note */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <FileAudio
                className={[
                  "h-4 w-4 shrink-0",
                  voiceNote !== null ? "text-[var(--color-ok-ink)]" : "text-ink-2",
                ].join(" ")}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  Voice Note WA{" "}
                  <span className="nr-tabular tabular-nums font-mono text-xs text-ink-2 ml-1">
                    ({voiceNote ? "1/1" : "0/1"})
                  </span>
                </p>
                <p className="text-xs text-ink-2">
                  Format .ogg, .mp3, .wav, .m4a, atau .mp4 (maksimal 4 MB)
                </p>
              </div>
            </div>
            <label
              htmlFor={voiceInputId}
              className={[
                "inline-flex min-h-[44px] sm:min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-semibold whitespace-nowrap transition-colors duration-150",
                voiceNote !== null
                  ? "border-[var(--color-ok-ink)] bg-[var(--color-ok-ink)] text-card"
                  : "border-rule bg-paper text-ink hover:bg-paper-2",
                isSubmitting || isCompressing ? "opacity-50 pointer-events-none" : "",
              ].join(" ")}
            >
              <span>{voiceNote ? "Ganti audio" : "Pilih audio"}</span>
            </label>
            <input
              ref={voiceInputRef}
              id={voiceInputId}
              type="file"
              accept="audio/*,video/mp4,.ogg,.opus,.mp3,.wav,.m4a,.mp4,.aac"
              disabled={isSubmitting || isCompressing}
              onChange={handleVoiceChange}
              className="sr-only text-base"
            />
          </div>
        </div>
      </div>

      {/* Daftar Thumbnail + Nama + Ukuran + Hapus per File */}
      {(screenshots.length > 0 || receiptPhoto !== null || voiceNote !== null || isCompressing) && (
        <div className="space-y-2 rounded-lg border border-rule bg-card px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-2">
              Lampiran siap diproses
            </span>
            {isCompressing && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Memperkecil foto &lt;200 KB…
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
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-rule bg-paper-2 text-ink-2">
                    <FileAudio className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="truncate text-sm font-medium text-ink">{voiceNote.name}</p>
                    <p className="nr-tabular tabular-nums text-xs text-ink-2">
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
                  className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] shrink-0 items-center justify-center gap-1 rounded-md border border-rule bg-card px-2.5 text-xs font-medium text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] disabled:opacity-55"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Hapus</span>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Live Size Meter Total 4 MB (tampil saat ada lampiran atau mendekati batas) */}
      {(screenshots.length > 0 || receiptPhoto !== null || voiceNote !== null || sizeSummary.pct > 0) && (
        <div className="rounded-lg border border-rule bg-card px-4 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-ink-2">Total ukuran data (maks. 4 MB)</span>
            <span
              className={[
                "nr-tabular tabular-nums font-semibold",
                sizeSummary.isOverLimit
                  ? "text-[var(--color-danger-ink)]"
                  : sizeSummary.isNearLimit
                    ? "text-[var(--color-warn-ink)]"
                    : "text-ink",
              ].join(" ")}
            >
              {formatFileSize(sizeSummary.totalBytes)} / 4 MB ({sizeSummary.pct}%)
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Total ukuran lampiran terhadap batas 4 MB"
            aria-valuemin={0}
            aria-valuemax={MAX_TOTAL_PAYLOAD_BYTES}
            aria-valuenow={Math.min(sizeSummary.totalBytes, MAX_TOTAL_PAYLOAD_BYTES)}
            className="h-1.5 w-full overflow-hidden rounded-full bg-paper-2"
          >
            <div
              className={[
                "h-full transition-[width] duration-150",
                sizeSummary.isOverLimit
                  ? "bg-[var(--color-danger-ink)]"
                  : sizeSummary.isNearLimit
                    ? "bg-[var(--color-warn)]"
                    : "bg-accent",
              ].join(" ")}
              style={{ width: `${sizeSummary.pct}%` }}
            />
          </div>
        </div>
      )}

      {/* Pesan Validasi Lokal (sebelum kirim) */}
      {errorMessage && (
        <div
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--color-danger-rule)] bg-[var(--color-danger-bg)] p-3.5 text-sm text-[var(--color-danger-ink)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Progress Shimmer 3 Tahap Saat AI Memproses */}
      {isSubmitting && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-rule bg-card p-4 space-y-3 animate-step-enter"
        >
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-ink-2">
              Sedang memproses pesanan…
            </p>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper-2">
              <div className="h-full w-full animate-shimmer rounded-full" />
            </div>
          </div>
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

      {/* Bar Aksi Utama */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-rule pt-4">
        <p className="text-xs text-ink-2 max-w-[46ch]">
          Semua angka <strong className="font-semibold text-ink">Modal Bahan</strong> &amp;{" "}
          <strong className="font-semibold text-ink">Uang Belanja Pasar</strong> dihitung otomatis
          oleh kode memakai acuan Pasar Beringharjo, bukan ditebak AI.
        </p>

        <button
          type="button"
          disabled={isSubmitting || isCompressing || sizeSummary.isOverLimit}
          onClick={handleSubmit}
          className="inline-flex min-h-[46px] w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-6 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)] disabled:opacity-55 disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>Memproses…</span>
            </>
          ) : (
            <>
              <span>Hitung Modal Bahan</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
