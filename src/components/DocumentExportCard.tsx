"use client";

import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { getFontEmbedCSS, toBlob } from "html-to-image";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Printer,
} from "lucide-react";
import { isWaLinkSafe } from "@/lib/reviewCalculator";

export const EXPORT_CARD_WIDTH = 400;
export const EXPORT_PIXEL_RATIO = 2;
const IOS_MAX_CANVAS_PIXELS = 16_000_000;

/**
 * Palet HEX/RGB eksplisit (tanpa token Tailwind v4 oklch) agar Safari
 * SVG foreignObject dapat merender kartu ekspor dengan warna akurat.
 */
export const EXPORT_COLORS = {
  paper: "#FFFDF9",
  paper2: "#F5EFE6",
  paper3: "#EDE4D7",
  ink: "#2B1E17",
  ink2: "#6E5F55",
  muted: "#76665C",
  rule: "#E4D7C5",
  rule2: "#D4C3AE",
  accent: "#9A3412",
  accentInk: "#FFFDF9",
  okBg: "#ECF5EB",
  okInk: "#2D5A27",
  okRule: "#B9D6B5",
  warnBg: "#FEF3C7",
  warnInk: "#92400E",
  warnRule: "#FDE68A",
  dangerBg: "#FEF2F2",
  dangerInk: "#991B1B",
  dangerRule: "#FECACA",
} as const;

let cachedFontEmbedCss: string | null = null;
let fontEmbedPromise: Promise<string | undefined> | null = null;

async function getReusableFontEmbedCss(node: HTMLElement): Promise<string | undefined> {
  if (cachedFontEmbedCss !== null) {
    return cachedFontEmbedCss;
  }
  if (!fontEmbedPromise) {
    fontEmbedPromise = (async () => {
      try {
        if (typeof document !== "undefined" && document.fonts?.ready) {
          await document.fonts.ready;
        }
        const css = await getFontEmbedCSS(node);
        cachedFontEmbedCss = css;
        return css;
      } catch {
        // Jika CSS font eksternal gagal dimuat (misal offline), lanjutkan dengan font sistem.
        fontEmbedPromise = null;
        return undefined;
      }
    })();
  }
  return fontEmbedPromise;
}

function shouldIncludeInExport(domNode: HTMLElement): boolean {
  if (domNode instanceof HTMLElement && domNode.classList.contains("no-export")) {
    return false;
  }
  return true;
}

function syncClonedFormControls(source: HTMLElement, clone: HTMLElement): void {
  const sourceInputs = source.querySelectorAll("input");
  const cloneInputs = clone.querySelectorAll("input");
  sourceInputs.forEach((orig, idx) => {
    const target = cloneInputs[idx];
    if (!target) return;
    target.checked = orig.checked;
    if (orig.checked) {
      target.setAttribute("checked", "checked");
    } else {
      target.removeAttribute("checked");
    }
  });
}

function flattenScrollContainers(root: HTMLElement): void {
  root.classList.remove("animate-step-enter", "animate-shimmer", "animate-num-flash");
  root.style.width = `${EXPORT_CARD_WIDTH}px`;
  root.style.maxWidth = `${EXPORT_CARD_WIDTH}px`;
  root.style.maxHeight = "none";
  root.style.height = "auto";
  root.style.overflow = "visible";
  root.style.overflowX = "visible";
  root.style.overflowY = "visible";
  root.style.boxShadow = "none";
  root.style.backdropFilter = "none";
  root.style.animation = "none";
  root.style.transition = "none";
  root.style.opacity = "1";
  root.style.transform = "none";
  root.style.margin = "0";

  const descendants = root.querySelectorAll<HTMLElement>("*");
  descendants.forEach((el) => {
    // Hentikan animasi masuk (.animate-step-enter dimulai dari opacity: 0 saat clone masuk DOM)
    // agar toBlob tidak menyalin computed opacity: 0 dan menghasilkan PNG kosong.
    const hadAnimationClass =
      el.classList.contains("animate-step-enter") ||
      el.classList.contains("animate-shimmer") ||
      el.classList.contains("animate-num-flash");
    if (hadAnimationClass) {
      el.classList.remove("animate-step-enter", "animate-shimmer", "animate-num-flash");
      el.style.opacity = "1";
      el.style.transform = "none";
    }
    el.style.maxHeight = "none";
    el.style.overflow = "visible";
    el.style.overflowX = "visible";
    el.style.overflowY = "visible";
    el.style.boxShadow = "none";
    el.style.backdropFilter = "none";
    el.style.animation = "none";
    el.style.transition = "none";
  });
}

/**
 * Ekspor elemen dokumen ke PNG Blob menggunakan html-to-image `toBlob`:
 * - Menunggu `document.fonts.ready` & memakai ulang `getFontEmbedCSS`
 * - Menyembunyikan elemen berkelas `.no-export`
 * - Meratakan scroll container pada lebar eksplisit 400px dan `pixelRatio: 2`
 */
export async function exportCardToPngBlob(sourceNode: HTMLElement): Promise<Blob> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Ekspor PNG hanya tersedia di browser.");
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const fontEmbedCSS = await getReusableFontEmbedCss(sourceNode);

  const offscreenHost = document.createElement("div");
  offscreenHost.setAttribute("aria-hidden", "true");
  offscreenHost.style.position = "fixed";
  offscreenHost.style.left = "-99999px";
  offscreenHost.style.top = "0";
  offscreenHost.style.width = `${EXPORT_CARD_WIDTH}px`;
  offscreenHost.style.pointerEvents = "none";
  offscreenHost.style.zIndex = "-1";
  offscreenHost.style.backgroundColor = EXPORT_COLORS.paper;

  const clone = sourceNode.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".no-export").forEach((el) => el.remove());
  syncClonedFormControls(sourceNode, clone);
  flattenScrollContainers(clone);

  offscreenHost.appendChild(clone);
  document.body.appendChild(offscreenHost);

  try {
    const measuredHeight = Math.max(1, Math.ceil(clone.scrollHeight));
    let pixelRatio = EXPORT_PIXEL_RATIO;
    if (EXPORT_CARD_WIDTH * pixelRatio * measuredHeight * pixelRatio > IOS_MAX_CANVAS_PIXELS) {
      pixelRatio = Math.max(
        1,
        Math.floor(Math.sqrt(IOS_MAX_CANVAS_PIXELS / (EXPORT_CARD_WIDTH * measuredHeight)) * 10) /
          10,
      );
    }

    const renderOptions = {
      width: EXPORT_CARD_WIDTH,
      height: measuredHeight,
      pixelRatio,
      backgroundColor: EXPORT_COLORS.paper,
      fontEmbedCSS,
      filter: shouldIncludeInExport,
      style: {
        width: `${EXPORT_CARD_WIDTH}px`,
        maxWidth: `${EXPORT_CARD_WIDTH}px`,
        maxHeight: "none",
        overflow: "visible",
        margin: "0",
        boxShadow: "none",
      },
    };

    const isSafariLike =
      typeof navigator !== "undefined" &&
      /Safari/i.test(navigator.userAgent) &&
      !/Chrome|CriOS|FxiOS|Edg|Android/i.test(navigator.userAgent);

    let blob: Blob | null = null;
    try {
      // Safari/WebKit kadang menghasilkan blob kosong pada panggilan pertama foreignObject.
      if (isSafariLike) {
        await toBlob(clone, renderOptions).catch(() => null);
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }
      blob = await toBlob(clone, renderOptions);
      if (!blob || blob.size < 1024) {
        await new Promise((resolve) => window.setTimeout(resolve, 120));
        blob = await toBlob(clone, renderOptions);
      }
    } catch {
      // Fallback bila fontEmbedCSS ditolak CORS/WebKit: coba ulang tanpa embed font eksternal.
      blob = await toBlob(clone, {
        ...renderOptions,
        fontEmbedCSS: undefined,
        skipFonts: true,
      });
    }

    if (!blob || blob.size < 512) {
      throw new Error("Browser gagal menghasilkan gambar PNG.");
    }
    return blob;
  } finally {
    offscreenHost.remove();
  }
}

export interface DocumentExportCardProps {
  /** Nama file unduhan tanpa ekstensi atau lengkap dengan .png */
  fileName: string;
  /** Label tab aktif untuk aria-label dan pesan aksesibilitas */
  panelLabel: string;
  /** Teks WhatsApp siap kirim untuk tombol Salin WA, Buka WhatsApp, dan fallback error PNG */
  waText: string;
  /** Tautan https://wa.me/?text=... */
  waHref: string;
  /** Konten kartu dokumen. Semua warna di dalamnya harus memakai HEX/RGB eksplisit (EXPORT_COLORS). */
  children: ReactNode;
}

const emptySubscribe = () => () => {};

function getIsIosSnapshot(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function DocumentExportCard({
  fileName,
  panelLabel,
  waText,
  waHref,
  children,
}: DocumentExportCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const isIos = useSyncExternalStore(emptySubscribe, getIsIosSnapshot, () => false);
  const waLinkSafe = isWaLinkSafe(waText);

  async function handleCopyWa() {
    setCopyError(null);
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      setCopyError("Clipboard tidak tersedia. Gunakan tombol Buka WhatsApp.");
      return;
    }
    try {
      await navigator.clipboard.writeText(waText);
      setCopiedWa(true);
      window.setTimeout(() => setCopiedWa(false), 2200);
    } catch {
      setCopyError("Gagal menyalin teks ke clipboard. Gunakan tombol Buka WhatsApp.");
    }
  }

  async function handleDownloadPng() {
    if (!cardRef.current) {
      return;
    }
    setExportError(null);
    setIsExportingPng(true);

    try {
      const blob = await exportCardToPngBlob(cardRef.current);
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      anchor.download = fileName.endsWith(".png") ? fileName : `${fileName}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1500);
    } catch {
      setExportError(
        "Ekspor gambar PNG gagal di browser ini. Gunakan tombol Salin Teks WA atau Cetak / Simpan PDF.",
      );
    } finally {
      setIsExportingPng(false);
    }
  }

  function handlePrintPdf() {
    setExportError(null);
    if (typeof window !== "undefined") {
      window.print();
    }
  }

  return (
    <div className="space-y-3">
      {/* Bar Aksi: Grid 2x2 di HP, 4 kolom sejajar di Desktop/Tablet (tanpa orphan button) */}
      <div className="no-print no-export space-y-2">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            disabled={isExportingPng}
            onClick={handleDownloadPng}
            className="inline-flex min-h-[44px] sm:min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs sm:text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)] disabled:opacity-55"
          >
            {isExportingPng ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                <span>Membuat…</span>
              </>
            ) : (
              <>
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Unduh PNG</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCopyWa}
            className="inline-flex min-h-[44px] sm:min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-rule bg-card px-3 text-xs sm:text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
          >
            {copiedWa ? (
              <>
                <Check className="h-4 w-4 shrink-0 text-[var(--color-ok-ink)]" aria-hidden="true" />
                <span>Tersalin!</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Salin WA</span>
              </>
            )}
          </button>

          {waLinkSafe ? (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] sm:min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-rule bg-card px-3 text-xs sm:text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
            >
              <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={handleCopyWa}
              title="Teks panjang (>1.000 karakter): salin teks lalu tempel di WhatsApp agar tidak terpotong."
              className="inline-flex min-h-[44px] sm:min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-rule bg-card px-3 text-xs sm:text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
            >
              <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Salin untuk WA</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrintPdf}
            aria-label="Cetak atau simpan PDF"
            className="inline-flex min-h-[44px] sm:min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-rule bg-card px-3 text-xs sm:text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
          >
            <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Cetak / PDF</span>
          </button>
        </div>

        {isIos && (
          <p className="text-xs text-ink-2">
            Simpan PDF di iPhone/iPad: tekan <strong>Bagikan (Share)</strong> →{" "}
            <strong>Cetak (Print)</strong> → cubit pratinjau A4 untuk menyimpan PDF.
          </p>
        )}
      </div>

      {/* Fallback otomatis bila toBlob gagal */}
      {exportError && (
        <div
          role="alert"
          className="no-print no-export flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-danger-rule)] bg-[var(--color-danger-bg)] p-3 text-sm text-[var(--color-danger-ink)]"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{exportError}</span>
          </div>
          <button
            type="button"
            onClick={handleCopyWa}
            className="inline-flex min-h-[44px] sm:min-h-[40px] shrink-0 items-center gap-1.5 rounded-md border border-[var(--color-danger-rule)] bg-card px-3 text-xs font-semibold text-ink transition-colors duration-150 hover:bg-paper-2"
          >
            <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{copiedWa ? "Teks WA Tersalin!" : "Salin Teks WA"}</span>
          </button>
        </div>
      )}

      {copyError && (
        <p role="alert" className="no-print no-export text-xs font-medium text-[var(--color-danger-ink)]">
          {copyError}
        </p>
      )}

      {/* Kartu Dokumen Ekspor (HEX/RGB eksplisit, tanpa oklch/backdrop-filter/shadow besar) */}
      <div
        ref={cardRef}
        role="tabpanel"
        aria-label={panelLabel}
        className="print-card rounded-lg border p-5 space-y-4"
        style={{
          backgroundColor: EXPORT_COLORS.paper,
          color: EXPORT_COLORS.ink,
          borderColor: EXPORT_COLORS.rule,
        }}
      >
        {children}
      </div>
    </div>
  );
}
