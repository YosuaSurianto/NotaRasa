"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight,
  ChefHat,
  ClipboardList,
  ShoppingBasket,
  Tag,
} from "lucide-react";

const NAV_ITEMS = [
  {
    href: "/pesan",
    label: "Pesanan",
    hint: "Chat WA ke 3 dokumen",
    icon: ClipboardList,
  },
  {
    href: "/resep",
    label: "Resep",
    hint: "Takaran & pindai buku",
    icon: ChefHat,
  },
  {
    href: "/belanja",
    label: "Belanja",
    hint: "Gabung pesanan se-tanggal",
    icon: ShoppingBasket,
  },
  {
    href: "/harga-pasar",
    label: "Harga Pasar",
    hint: "Acuan Beringharjo",
    icon: Tag,
  },
] as const;

export function DesktopSidebar() {
  const pathname = usePathname();
  return (
    <aside
      aria-label="Navigasi ruang kerja"
      className="no-print hidden md:flex md:w-[232px] lg:w-[248px] shrink-0 flex-col border-r border-rule bg-card md:sticky md:top-0 md:h-dvh"
    >
      {/* Merek tepat di pojok kiri atas */}
      <div className="border-b border-rule px-5 py-4">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap transition-opacity duration-150 hover:opacity-80"
        >
          <Image
            src="/logo-icon.png"
            alt=""
            width={28}
            height={28}
            className="h-7 w-7 shrink-0 rounded-md border border-rule object-cover"
          />
          <span>NotaRasa</span>
        </Link>
        <p className="mt-1 text-xs text-ink-2">Buku kerja katering UMKM</p>
      </div>

      {/* Menu Utama Vertikal */}
      <nav aria-label="Menu utama" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ href, label, hint, icon: Icon }) => {
            const active = pathname === href;
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={[
                    "group relative flex min-h-[46px] items-center gap-3 rounded-lg px-3 py-2 transition-colors duration-150",
                    active
                      ? "bg-paper text-ink font-semibold border border-rule"
                      : "text-ink-2 hover:bg-paper/70 hover:text-ink border border-transparent",
                  ].join(" ")}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-accent"
                    />
                  )}
                  <Icon
                    className={[
                      "h-4 w-4 shrink-0",
                      active ? "text-accent" : "text-muted group-hover:text-ink",
                    ].join(" ")}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm leading-tight whitespace-nowrap">
                      {label}
                    </span>
                    <span className="block text-[11px] font-normal text-ink-2 truncate mt-0.5">
                      {hint}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Konteks Acuan Pasar & Tautan Halaman Depan */}
      <div className="border-t border-rule px-4 py-3.5 space-y-2.5 text-xs">
        <div className="rounded-lg border border-rule bg-paper px-3 py-2.5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-ink">Acuan Harga Pasar</span>
            <span
              className="h-1.5 w-1.5 rounded-full bg-[var(--color-ok)] shrink-0"
              aria-hidden="true"
            />
          </div>
          <p className="text-ink-2 leading-snug">
            Pasar Beringharjo, Prawirotaman, PIHPS BI
          </p>
          <p className="font-mono text-[11px] text-muted">Snapshot 2 Des 2026</p>
        </div>

        <Link
          href="/"
          className="inline-flex min-h-[36px] w-full items-center justify-between rounded-lg px-2 text-xs font-medium text-ink-2 transition-colors duration-150 hover:bg-paper hover:text-ink"
        >
          <span>Halaman pengenalan</span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Link>
      </div>
    </aside>
  );
}

export function MobileBottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Navigasi bawah"
      className="no-print fixed inset-x-0 bottom-0 z-[var(--z-nav)] border-t border-rule bg-card/95 backdrop-blur-sm md:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid max-w-md grid-cols-4 px-1">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={[
                  "flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium whitespace-nowrap transition-colors duration-150",
                  active ? "text-accent font-semibold" : "text-ink-2",
                ].join(" ")}
              >
                <span
                  className={[
                    "inline-flex items-center justify-center rounded-md px-2.5 py-0.5 transition-colors duration-150",
                    active ? "bg-[var(--color-accent-soft)]" : "",
                  ].join(" ")}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                </span>
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
