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
  activeStop: number;
  progressBarRef: React.RefObject<HTMLDivElement | null>;
  onSelectStop: (progress: number) => void;
}

/**
 * Product-Focused Landing Navigation Chrome:
 * - Desktop (>= 1024px): Quiet 2px top progress hairline, clean top-left brand mark,
 *   and a refined bottom-right floating "Coba sekarang" pill that auto-hides on Hero
 *   and Closing acts so there are never duplicate CTAs on screen.
 * - Mobile & Portrait Tablet (< 1024px): Clean bottom dock with section counter (1/6..6/6),
 *   slide-up "Navigasi" drawer, and warm amber "Coba sekarang" pill button.
 */
export function SumbuGauge({
  activeStop,
  progressBarRef,
  onSelectStop,
}: SumbuGaugeProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const showDesktopFloatingCta = activeStop > 0 && activeStop < SECTION_STOPS.length - 1;

  return (
    <>
      {/* Desktop-only quiet 2px top scroll hairline */}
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

      {/* Desktop bottom-right floating CTA pill (cleanly clears top architecture, hides on Hero/Closing) */}
      <div
        className={[
          "fixed bottom-8 right-10 z-40 hidden transition-opacity duration-300 lg:block",
          showDesktopFloatingCta ? "opacity-100" : "pointer-events-none opacity-0",
        ].join(" ")}
      >
        <Link
          href="/pesan"
          tabIndex={showDesktopFloatingCta ? 0 : -1}
          className="inline-flex min-h-[44px] items-center rounded-full border border-[#F5B84C]/65 bg-[#18110E]/90 px-5 text-[13px] font-semibold tracking-[-0.01em] text-[#FFFDF9] whitespace-nowrap transition-colors duration-200 hover:border-[#F5B84C] hover:bg-[#F5B84C] hover:text-[#18110E] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F5B84C] active:scale-[0.98]"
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
            <span className="truncate font-medium text-[#FFFDF9]">
              {SECTION_STOPS[activeStop].label}
            </span>
          </button>

          {showDesktopFloatingCta && (
            <Link
              href="/pesan"
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-[#F5B84C] px-4 text-xs font-bold text-[#18110E] whitespace-nowrap transition-colors active:scale-[0.98] active:bg-[#FFFDF9]"
            >
              Coba sekarang
            </Link>
          )}
        </div>
      </div>

      {/* Mobile Section Navigation Sheet */}
      {sheetOpen && (
        <div
          id="notarasa-mobile-nav"
          className="fixed inset-x-0 bottom-[56px] z-40 border-t border-[#FFFDF9]/20 bg-[#140E0B] px-4 py-3.5 lg:hidden"
        >
          <p className="text-xs font-medium text-[#C8B7A6]">Navigasi</p>
          <ol className="mt-2 divide-y divide-[#FFFDF9]/12">
            {SECTION_STOPS.map((stop, idx) => (
              <li key={stop.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen(false);
                    onSelectStop(stop.progress);
                  }}
                  className={[
                    "flex min-h-[44px] w-full items-center text-left text-sm whitespace-nowrap cursor-pointer",
                    activeStop === idx
                      ? "font-bold text-[#F5B84C]"
                      : "font-medium text-[#F5EFE6]",
                  ].join(" ")}
                >
                  <span>{stop.label}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}
