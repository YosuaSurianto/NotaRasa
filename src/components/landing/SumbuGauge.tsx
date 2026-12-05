"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";

export const SUMBU_STOPS = [
  { id: "tugu", km: "0.0 km", progress: 0.0, label: "Tugu Pal Putih" },
  { id: "tentang", km: "0.9 km", progress: 0.31, label: "Mengenal NotaRasa" },
  { id: "kenapa", km: "1.4 km", progress: 0.47, label: "Kenapa NotaRasa?" },
  { id: "cara-kerja", km: "1.9 km", progress: 0.64, label: "Cara Kerja" },
  { id: "fitur", km: "2.5 km", progress: 0.84, label: "Fitur Utama" },
  { id: "mulai", km: "3.0 km", progress: 1.0, label: "Mulai Pakai" },
] as const;

interface SumbuGaugeProps {
  activeStop: number;
  progressBarRef: React.RefObject<HTMLDivElement | null>;
  mobileReadoutRef: React.RefObject<HTMLSpanElement | null>;
  onSelectStop: (progress: number) => void;
}

/**
 * Editorial Navigation Chrome:
 * - Desktop (>= 1024px): NO right-edge sidebar/ruler! Only a quiet 2px top progress hairline,
 *   clean top-left wordmark, and tactile warm-paper "Buka Aplikasi" button at top-right.
 * - Mobile & Portrait Tablet (< 1024px): Keeps the Sumbu Filosofi bottom dock + slide-up
 *   chapter sheet intact with >=44px touch targets and aligned warm-paper CTA button.
 */
export function SumbuGauge({
  activeStop,
  progressBarRef,
  mobileReadoutRef,
  onSelectStop,
}: SumbuGaugeProps) {
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <>
      {/* Desktop-only quiet 2px top scroll hairline (replaces desktop vertical sidebar) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-50 hidden h-[2px] bg-[#FFFDF9]/12 lg:block"
      >
        <div
          ref={progressBarRef}
          style={{ transform: "scaleX(0)" }}
          className="h-full w-full origin-left bg-[#F5B84C] will-change-transform"
        />
      </div>

      {/* Top-left clean wordmark */}
      <button
        type="button"
        onClick={() => onSelectStop(0)}
        className="fixed left-4 top-3 z-40 inline-flex min-h-[44px] items-center gap-2.5 text-[#FFFDF9] whitespace-nowrap transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F5B84C] lg:left-10 lg:top-7 cursor-pointer"
      >
        <Image
          src="/logo-icon.png"
          alt=""
          width={28}
          height={28}
          preload
          className="h-6 w-6 shrink-0 object-cover lg:h-7 lg:w-7"
        />
        <span className="font-display text-base font-bold tracking-[-0.02em] [text-shadow:0_1px_12px_rgba(14,9,7,0.95)] lg:text-[18px]">
          NotaRasa
        </span>
      </button>

      {/* Desktop top-right tactile warm-paper action button (replaces bulky terracotta rectangle) */}
      <div className="fixed right-10 top-7 z-40 hidden lg:block">
        <Link
          href="/pesan"
          className="group inline-flex min-h-[44px] items-center gap-2.5 bg-[#FFFDF9] px-5 text-[13px] font-bold tracking-[-0.01em] text-[#1C120E] whitespace-nowrap transition-colors duration-200 hover:bg-[#F5B84C] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F5B84C] active:scale-[0.98]"
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 bg-accent transition-transform duration-200 group-hover:scale-110"
          />
          <span>Buka Aplikasi</span>
        </Link>
      </div>

      {/* Mobile & Portrait Tablet Bottom Dock (< 1024px) - preserved as requested */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#FFFDF9]/16 bg-[#140E0B] px-2.5 py-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSheetOpen((v) => !v)}
            aria-expanded={sheetOpen}
            aria-controls="sumbu-mobile-sheet"
            className="inline-flex min-h-[44px] min-w-0 flex-1 items-center gap-2 px-1.5 text-left text-xs text-[#F5EFE6] active:opacity-80 cursor-pointer"
          >
            {sheetOpen ? (
              <X className="h-4 w-4 shrink-0 text-[#F5B84C]" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4 shrink-0 text-[#F5B84C]" aria-hidden="true" />
            )}
            <span
              ref={mobileReadoutRef}
              className="nr-tabular shrink-0 font-mono text-[11px] font-semibold text-[#F5B84C]"
            >
              0.0 km
            </span>
            <span className="shrink-0 text-[#F5EFE6]/35">/</span>
            <span className="truncate font-medium text-[#FFFDF9]">
              {SUMBU_STOPS[activeStop].label}
            </span>
          </button>

          <Link
            href="/pesan"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 bg-[#FFFDF9] px-3.5 text-xs font-bold text-[#1C120E] whitespace-nowrap transition-colors active:scale-[0.98] active:bg-[#F5B84C]"
          >
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 bg-accent" />
            <span>Buka Aplikasi</span>
          </Link>
        </div>
      </div>

      {/* Mobile Sumbu Navigation Sheet */}
      {sheetOpen && (
        <div
          id="sumbu-mobile-sheet"
          className="fixed inset-x-0 bottom-[56px] z-40 border-t border-[#FFFDF9]/20 bg-[#140E0B] px-4 py-3.5 lg:hidden"
        >
          <p className="text-xs font-medium text-[#C8B7A6]">
            Loncat ke bab
          </p>
          <ol className="mt-2 divide-y divide-[#FFFDF9]/12">
            {SUMBU_STOPS.map((stop, idx) => (
              <li key={stop.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen(false);
                    onSelectStop(stop.progress);
                  }}
                  className={[
                    "flex min-h-[44px] w-full items-center justify-between text-sm whitespace-nowrap cursor-pointer",
                    activeStop === idx
                      ? "font-bold text-[#F5B84C]"
                      : "font-medium text-[#F5EFE6]",
                  ].join(" ")}
                >
                  <span>{stop.label}</span>
                  <span className="nr-tabular font-mono text-xs text-[#C8B7A6]">
                    {stop.km}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}
