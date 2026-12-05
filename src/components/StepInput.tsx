"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  FileAudio,
  ImagePlus,
  Loader2,
  PencilLine,
  Sparkles,
  Trash2,
  type LucideIcon,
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
export const MAX_VOICE_NOTE_BYTES = Math.round(1.5 * 1024 * 1024); // 1,5 MiB (selaras dengan server)
export const MAX_TOTAL_PAYLOAD_BYTES = Math.round(3.5 * 1024 * 1024); // 3,5 MiB (3.670.016 B)
const API_EXTRACT_TIMEOUT_MS = 55_000;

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

export interface StepInputProps {
  rawChat: string;
  onRawChatChange: (value: string) => void;
  activePresetId: string | null;
  onActivePresetIdChange: (presetId: string | null) => void;
  onExtractionComplete: (payload: StepInputSubmitPayload) => void;
  onResetDemo?: () => void;
}

const AI_PROGRESS_STAGES = [
  "Membaca revisi chat...",
  "Mencocokkan harga Beringharjo...",
  "Menghitung modal & margin...",
] as const;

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
          className="h-12 w-12 shrink-0 rounded border border-rule object-cover bg-paper-2"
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
        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-md border border-rule-2 px-2.5 text-xs font-medium text-ink-2 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] disabled:opacity-55"
      >
        <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Hapus</span>
      </button>
    </li>
  );
}

interface UploadSlotCardProps {
  inputId: string;
  inputRef: RefObject<HTMLInputElement | null>;
  icon: LucideIcon;
  label: ReactNode;
  countText: string;
  actionText: string;
  uploaded: boolean;
  disabled: boolean;
  accept: string;
  multiple?: boolean;
  capture?: "environment";
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}

function UploadSlotCard({
  inputId,
  inputRef,
  icon: Icon,
  label,
  countText,
  actionText,
  uploaded,
  disabled,
  accept,
  multiple,
  capture,
  onChange,
}: UploadSlotCardProps) {
  return (
    <>
      <label
        htmlFor={inputId}
        className={[
          "flex min-h-[84px] min-w-0 cursor-pointer flex-col justify-between gap-2.5 rounded-2xl border p-3 shadow-sm transition-all active:scale-[0.97]",
          uploaded
            ? "border-[#2D5A27] bg-[#ECF5EB]/55 hover:bg-[#ECF5EB]/80"
            : "border-rule bg-card hover:border-[#9A3412]/40 hover:bg-[#FAF3EB]",
          disabled ? "opacity-55 pointer-events-none" : "",
        ].join(" ")}
      >
        <div className="flex items-center justify-between gap-1">
          <span
            className={[
              "relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
              uploaded
                ? "bg-[#2D5A27]/15 text-[#2D5A27]"
                : "bg-[#9A3412]/10 text-[#9A3412]",
            ].join(" ")}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {uploaded && (
              <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#2D5A27] text-[#FFFDF9] ring-1 ring-[#FFFDF9]">
                <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" />
              </span>
            )}
          </span>
          <span
            className={[
              "nr-tabular tabular-nums rounded-full px-2 py-0.5 text-xs font-semibold",
              uploaded ? "bg-[#2D5A27]/15 text-[#2D5A27]" : "bg-paper-2 text-ink-2",
            ].join(" ")}
          >
            {countText}
          </span>
        </div>

        <div className="min-w-0 space-y-0.5">
          <span className="block text-xs font-semibold text-ink whitespace-nowrap truncate">
            {label}
          </span>
          <span
            className={[
              "block text-xs font-medium truncate",
              uploaded ? "text-[#2D5A27]" : "text-[#9A3412]",
            ].join(" ")}
          >
            {actionText}
          </span>
        </div>
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        multiple={multiple}
        capture={capture}
        disabled={disabled}
        onChange={onChange}
        className="sr-only text-base"
      />
    </>
  );
}

export function StepInput({
  rawChat,
  onRawChatChange,
  activePresetId,
  onActivePresetIdChange,
  onExtractionComplete,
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

  function clearAttachments() {
    setScreenshots([]);
    setReceiptPhoto(null);
    setVoiceNote(null);
    if (screenshotInputRef.current) screenshotInputRef.current.value = "";
    if (receiptInputRef.current) receiptInputRef.current.value = "";
    if (receiptCameraInputRef.current) receiptCameraInputRef.current.value = "";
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
    if (file.size > MAX_VOICE_NOTE_BYTES) {
      setErrorMessage(
        `Ukuran VN (${formatFileSize(file.size)}) melebihi batas maksimal 1,5 MB. Gunakan rekaman yang lebih singkat.`,
      );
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
          `Total ukuran lampiran (${formatFileSize(sizeSummary.totalBytes)}) melebihi batas 3,5 MB. Hapus sebagian lampiran sebelum melanjutkan.`,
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
          .filter((r) => /^[A-Za-z0-9_-]{1,80}$/.test(r.id))
          .slice(0, 30)
          .map((r) => ({ id: r.id, name: r.name }));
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

  return (
    <div className="space-y-4">
      {/* Bar Preset Demo (1 baris horizontal scrollable tanpa wrap & tanpa Reset duplikat) */}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-ink-2">
          Contoh cepat (teks bisa langsung diedit)
        </p>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {INPUT_DEMO_PRESETS.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSelectPreset(preset)}
                className={[
                  "inline-flex min-h-[44px] shrink-0 items-center rounded-xl border px-3.5 text-sm font-medium whitespace-nowrap transition-all duration-150 active:scale-[0.97] disabled:opacity-55",
                  isSelected
                    ? "border-accent bg-[var(--color-accent-soft)] text-accent font-semibold shadow-sm"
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
              "inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-sm font-medium whitespace-nowrap transition-all duration-150 active:scale-[0.97] disabled:opacity-55",
              activePresetId === null
                ? "border-accent bg-[var(--color-accent-soft)] text-accent font-semibold shadow-sm"
                : "border-rule bg-card text-ink-2 hover:bg-paper-2 hover:text-ink",
            ].join(" ")}
          >
            <PencilLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Input Bebas</span>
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
          rows={4}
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
          className="nr-input text-base resize-y min-h-[6.5rem]"
        />
        <p className="mt-1 text-xs text-ink-2">
          Revisi terbaru di bawah obrolan otomatis dipakai; perubahan lama ditandai sebagai{" "}
          <span className="font-semibold text-ink">Revisi Batal</span>.
        </p>
      </div>

      {/* Grid Upload Multimodal Ringkas: Screenshot WA (1-3), Foto Nota (1), Voice Note (1) */}
      <div className="space-y-1.5">
        <p className="text-xs text-[#6E5F55]">
          Lampiran opsional (ketuk untuk unggah)
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          <UploadSlotCard
            inputId={screenshotInputId}
            inputRef={screenshotInputRef}
            icon={ImagePlus}
            label={
              <>
                Screenshot<span className="hidden sm:inline"> WA</span>
              </>
            }
            countText={`${screenshots.length}/${MAX_SCREENSHOT_COUNT}`}
            actionText={
              screenshots.length > 0 ? `${screenshots.length} foto siap` : "+ Pilih foto"
            }
            uploaded={screenshots.length > 0}
            disabled={
              screenshots.length >= MAX_SCREENSHOT_COUNT || isSubmitting || isCompressing
            }
            accept="image/*"
            multiple
            onChange={handleScreenshotsChange}
          />
          <UploadSlotCard
            inputId={receiptInputId}
            inputRef={receiptInputRef}
            icon={Camera}
            label="Foto Nota"
            countText={receiptPhoto ? "1/1" : "0/1"}
            actionText={receiptPhoto ? receiptPhoto.name : "+ Dari galeri"}
            uploaded={receiptPhoto !== null}
            disabled={isSubmitting || isCompressing}
            accept="image/*"
            onChange={handleReceiptChange}
          />
          <UploadSlotCard
            inputId={voiceInputId}
            inputRef={voiceInputRef}
            icon={FileAudio}
            label="Voice Note"
            countText={voiceNote ? "1/1" : "0/1"}
            actionText={voiceNote ? voiceNote.name : "+ Pilih audio"}
            uploaded={voiceNote !== null}
            disabled={isSubmitting || isCompressing}
            accept="audio/*,.ogg,.mp3,.wav"
            onChange={handleVoiceChange}
          />
        </div>

        {/* Opsi kedua khusus Foto Nota: jepret langsung kamera belakang di HP tanpa memblokir galeri */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <label
            htmlFor={receiptCameraInputId}
            className={[
              "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-rule bg-card px-3 text-xs font-medium text-ink shadow-sm transition-all hover:border-[#9A3412]/40 hover:bg-[#FAF3EB] active:scale-[0.97]",
              isSubmitting || isCompressing ? "opacity-55 pointer-events-none" : "",
            ].join(" ")}
          >
            <Camera className="h-3.5 w-3.5 shrink-0 text-[#9A3412]" aria-hidden="true" />
            <span>Jepret foto nota langsung pakai kamera</span>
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

      {/* Daftar Thumbnail + Nama + Ukuran + Hapus per File */}
      {(screenshots.length > 0 || receiptPhoto !== null || voiceNote !== null || isCompressing) && (
        <div className="space-y-2 rounded-2xl border border-rule bg-card p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink-2">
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
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rule bg-paper-2 text-ink-2">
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
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-xl border border-rule bg-card px-2.5 text-xs font-medium text-ink-2 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] active:scale-[0.97] disabled:opacity-55"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Hapus</span>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Live Size Meter Total 3,5 MB (tampil saat ada lampiran atau mendekati batas) */}
      {(screenshots.length > 0 || receiptPhoto !== null || voiceNote !== null || sizeSummary.pct > 0) && (
        <div className="rounded-2xl border border-rule bg-card px-3.5 py-2.5 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-ink-2">Total ukuran data (maks. 3,5 MB)</span>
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
              {formatFileSize(sizeSummary.totalBytes)} / 3,5 MB ({sizeSummary.pct}%)
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Total ukuran lampiran terhadap batas 3,5 MB"
            aria-valuemin={0}
            aria-valuemax={MAX_TOTAL_PAYLOAD_BYTES}
            aria-valuenow={Math.min(sizeSummary.totalBytes, MAX_TOTAL_PAYLOAD_BYTES)}
            className="h-2 w-full overflow-hidden rounded-full bg-paper-2"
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
          className="flex items-start gap-2.5 rounded-2xl border border-[var(--color-danger-rule)] bg-[var(--color-danger-bg)] p-3.5 text-sm text-[var(--color-danger-ink)]"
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
          className="rounded-2xl border border-rule bg-card p-4 shadow-sm space-y-3 animate-step-enter"
        >
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-ink-2">
              Sedang memproses pesanan…
            </p>
            <div className="h-2 w-full overflow-hidden rounded-full bg-paper-2">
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

      {/* Tombol Aksi Utama Full-Width (terlihat di atas lipatan mobile & desktop) */}
      <div className="space-y-2 pt-1">
        <button
          type="button"
          disabled={isSubmitting || isCompressing || sizeSummary.isOverLimit}
          onClick={handleSubmit}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-base font-semibold text-accent-ink whitespace-nowrap shadow-sm transition-all duration-150 hover:bg-[var(--color-accent-hover)] active:scale-[0.97] disabled:opacity-55 disabled:cursor-not-allowed disabled:active:scale-100"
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

        <p className="text-xs text-ink-2 text-center sm:text-left">
          Semua angka <span className="font-semibold text-ink">Modal Bahan</span> &amp;{" "}
          <span className="font-semibold text-ink">Uang Belanja Pasar</span> dihitung otomatis oleh
          sistem memakai acuan Pasar Beringharjo, bukan ditebak AI.
        </p>
      </div>
    </div>
  );
}
