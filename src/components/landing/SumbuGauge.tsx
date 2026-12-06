"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";

export const SECTION_STOPS = [
  { id: "beranda", progress: 0.0, label: "Beranda" },
  { id: "tentang", progress: 0.31, label: "Mengenal NotaRasa" },
  { id: "kenapa", progress: 0.47, label: "Kenapa NotaRasa?" },
  { id: "cara-kerja", progress: 0.64, label: "Cara Kerja" },
  { id: "fitur", progress: 0.84, label: "Fitur Utama" },
  { id: "mulai", progress: 1.0, label: "Mulai" },
] as const;

interface SumbuGaugeProps {
  onSelectStop: (progress: number) => void;
}

/**
 * Product-Focused Landing Navigation Chrome (0 React re-renders during scroll):
 * - Desktop (>= 1024px): Quiet 2px top progress hairline (`data-nr-progress`), top-left wordmark,
 *   and bottom-right floating "Coba sekarang" pill toggled directly via `data-nr-floating-cta`.
 * - Mobile (< 1024px): Clean bottom dock (`data-nr-section-label`), slide-up "Navigasi" drawer
 *   updating active item via `data-nr-nav-item`, and auto-hiding `Coba sekarang` pill.
 */
export function SumbuGauge({ onSelectStop }: SumbuGaugeProps) {
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <>
      {/* Desktop-only quiet 2px top scroll hairline */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-50 hidden h-[2px] bg-[#FFFDF9]/12 lg:block"
      >
        <div
          data-nr-progress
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

      {/* Desktop bottom-right floating CTA pill (cleanly clears top architecture, hides on Hero/Closing) */}
      <div
        data-nr-floating-cta
        className="nr-floating-cta fixed bottom-8 right-10 z-40 hidden lg:block"
      >
        <Link
          href="/pesan"
          className="inline-flex min-h-[44px] items-center rounded-full border border-[#F5B84C]/65 bg-[#18110E] px-5 text-[13px] font-semibold tracking-[-0.01em] text-[#FFFDF9] whitespace-nowrap transition-colors duration-200 hover:border-[#F5B84C] hover:bg-[#F5B84C] hover:text-[#18110E] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F5B84C] active:scale-[0.98]"
        >
          Coba sekarang
        </Link>
      </div>

      {/* Mobile & Portrait Tablet Bottom Dock (< 1024px) */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#FFFDF9]/16 bg-[#140E0B] px-3 py-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSheetOpen((v) => !v)}
            aria-expanded={sheetOpen}
            aria-controls="notarasa-mobile-nav"
            className="inline-flex min-h-[44px] min-w-0 flex-1 items-center gap-2 px-1 text-left text-xs text-[#F5EFE6] active:opacity-80 cursor-pointer"
          >
            {sheetOpen ? (
              <X className="h-4 w-4 shrink-0 text-[#F5B84C]" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4 shrink-0 text-[#F5B84C]" aria-hidden="true" />
            )}
            <span data-nr-section-label className="truncate font-medium text-[#FFFDF9]">
              Beranda
            </span>
          </button>

          <Link
            href="/pesan"
            data-nr-floating-cta
            className="nr-floating-cta inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-[#F5B84C] px-4 text-xs font-bold text-[#18110E] whitespace-nowrap active:scale-[0.98] active:bg-[#FFFDF9]"
          >
            Coba sekarang
          </Link>
        </div>
      </div>

      {/* Mobile Section Navigation Sheet (kept mounted hidden so active highlight stays in sync) */}
      <div
        id="notarasa-mobile-nav"
        hidden={!sheetOpen}
        className="fixed inset-x-0 bottom-[56px] z-40 border-t border-[#FFFDF9]/20 bg-[#140E0B] px-4 py-3.5 lg:hidden"
      >
        <p className="text-xs font-medium text-[#C8B7A6]">Navigasi</p>
        <ol className="mt-2 divide-y divide-[#FFFDF9]/12">
          {SECTION_STOPS.map((stop, idx) => (
            <li key={stop.id}>
              <button
                type="button"
                data-nr-nav-item={stop.id}
                data-current={idx === 0 ? "" : undefined}
                onClick={() => {
                  setSheetOpen(false);
                  onSelectStop(stop.progress);
                }}
                className="flex min-h-[44px] w-full items-center text-left text-sm font-medium text-[#F5EFE6] whitespace-nowrap cursor-pointer data-[current]:font-bold data-[current]:text-[#F5B84C]"
              >
                <span>{stop.label}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
