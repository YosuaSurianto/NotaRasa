"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";

export const SUMBU_STOPS = [
  { id: "tugu", km: "0.0 km", progress: 0.0, label: "Tugu Pal Putih" },
  { id: "pasar", km: "0.9 km", progress: 0.30, label: "Pasar Jogja" },
  { id: "dapur", km: "1.9 km", progress: 0.61, label: "Kotak Nasi & HPP" },
  { id: "dokumen", km: "2.6 km", progress: 0.84, label: "Tiga Dokumen" },
  { id: "mulai", km: "3.0 km", progress: 1.0, label: "Mulai Pakai" },
] as const;

const RULER_TICKS = Array.from({ length: 21 }, (_, i) => i);

interface SumbuGaugeProps {
  activeStop: number;
  markerRef: React.RefObject<HTMLDivElement | null>;
  readoutRef: React.RefObject<HTMLSpanElement | null>;
  mobileReadoutRef: React.RefObject<HTMLSpanElement | null>;
  onSelectStop: (progress: number) => void;
}

/**
 * Yogyakarta Sumbu Filosofi distance rail navigation.
 * Clean separated tracks so the live km badge NEVER collides with landmark labels.
 * Mobile dock safely truncates on 320px screens while keeping >=44px touch targets.
 */
export function SumbuGauge({
  activeStop,
  markerRef,
  readoutRef,
  mobileReadoutRef,
  onSelectStop,
}: SumbuGaugeProps) {
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <>
      {/* Top-left clean wordmark */}
      <button
        type="button"
        onClick={() => onSelectStop(0)}
        className="fixed left-3 top-2.5 z-40 inline-flex min-h-[44px] items-center gap-2 text-[#FFFDF9] whitespace-nowrap transition-opacity hover:opacity-85 lg:left-8 lg:top-6 cursor-pointer"
      >
        <Image
          src="/logo-icon.png"
          alt=""
          width={28}
          height={28}
          preload
          className="h-6 w-6 shrink-0 border border-[#F5EFE6]/35 object-cover lg:h-7 lg:w-7"
        />
        <span className="font-display text-base font-bold tracking-tight [text-shadow:0_1px_10px_rgba(14,9,7,0.95)] lg:text-lg">
          NotaRasa
        </span>
      </button>

      {/* Top-right direct app entry on desktop (>= 1024px) */}
      <div className="fixed right-8 top-6 z-40 hidden lg:block">
        <Link
          href="/pesan"
          className="inline-flex min-h-[44px] items-center gap-1.5 border border-[#F5B84C]/40 bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors hover:bg-[var(--color-accent-hover)] active:scale-[0.98]"
        >
          <span>Buka Aplikasi</span>
          <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </Link>
      </div>

      {/* Desktop Right-Edge Sumbu Filosofi Distance Rail (>= 1024px) */}
      <nav
        aria-label="Navigasi sepanjang Sumbu Filosofi"
        className="fixed bottom-12 right-7 top-24 z-30 hidden w-56 select-none lg:flex lg:flex-col lg:justify-between"
      >
        <div className="relative h-full w-full">
          <svg
            className="absolute bottom-0 right-0 top-0 h-full w-3"
            viewBox="0 0 12 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            <line
              x1="11"
              y1="0"
              x2="11"
              y2="100"
              stroke="rgba(245, 239, 230, 0.28)"
              strokeWidth="0.7"
              vectorEffect="non-scaling-stroke"
            />
            {RULER_TICKS.map((i) => (
              <line
                key={i}
                x1={i % 5 === 0 ? 1 : 6}
                x2="11"
                y1={i * 5}
                y2={i * 5}
                stroke={
                  i % 5 === 0
                    ? "rgba(245, 239, 230, 0.58)"
                    : "rgba(245, 239, 230, 0.22)"
                }
                strokeWidth={i % 5 === 0 ? "1.2" : "0.8"}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>

          <ol className="relative h-full w-full">
            {SUMBU_STOPS.map((stop, idx) => {
              const isCurrent = activeStop === idx;
              return (
                <li
                  key={stop.id}
                  style={{ top: `${stop.progress * 100}%` }}
                  className="absolute right-[5.5rem] -translate-y-1/2 text-right"
                >
                  <button
                    type="button"
                    onClick={() => onSelectStop(stop.progress)}
                    aria-current={isCurrent ? "location" : undefined}
                    className={[
                      "inline-block py-1 text-xs whitespace-nowrap transition-colors cursor-pointer [text-shadow:0_1px_10px_rgba(14,9,7,0.95)]",
                      isCurrent
                        ? "font-bold text-[#F5B84C]"
                        : "font-medium text-[#E2D6C8]/80 hover:text-[#FFFDF9]",
                    ].join(" ")}
                  >
                    {stop.label}
                  </button>
                </li>
              );
            })}
          </ol>

          <div
            ref={markerRef}
            aria-hidden="true"
            style={{ top: "0%" }}
            className="pointer-events-none absolute right-0 flex -translate-y-1/2 items-center gap-1.5"
          >
            <span
              ref={readoutRef}
              className="nr-tabular w-[3.6rem] bg-accent py-0.5 text-center font-mono text-[11px] font-semibold text-accent-ink whitespace-nowrap"
            >
              0.0 km
            </span>
            <span className="h-[2px] w-3 bg-[#F5B84C]" />
          </div>
        </div>
      </nav>

      {/* Mobile & Portrait Tablet Bottom Dock (< 1024px) */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#F5EFE6]/16 bg-[#17110E] px-2.5 py-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSheetOpen((v) => !v)}
            aria-expanded={sheetOpen}
            aria-controls="sumbu-mobile-sheet"
            className="inline-flex min-h-[44px] min-w-0 flex-1 items-center gap-2 px-1.5 text-left text-xs text-[#F5EFE6] active:opacity-80"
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
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 bg-accent px-3 text-xs font-semibold text-accent-ink whitespace-nowrap active:scale-[0.98]"
          >
            <span>Buka Aplikasi</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Mobile Sumbu Navigation Sheet */}
      {sheetOpen && (
        <div
          id="sumbu-mobile-sheet"
          className="fixed inset-x-0 bottom-[56px] z-40 border-t border-[#F5EFE6]/20 bg-[#17110E] px-4 py-3.5 lg:hidden"
        >
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#C8B7A6]">
            Sumbu Filosofi Yogyakarta
          </p>
          <ol className="mt-2 divide-y divide-[#F5EFE6]/12">
            {SUMBU_STOPS.map((stop, idx) => (
              <li key={stop.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen(false);
                    onSelectStop(stop.progress);
                  }}
                  className={[
                    "flex min-h-[44px] w-full items-center justify-between text-sm whitespace-nowrap",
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
