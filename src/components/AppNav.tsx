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
      <div className="border-b border-rule px-5 py-5">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap transition-opacity duration-150 hover:opacity-80"
        >
          <Image
            src="/logo-icon.png"
            alt=""
            width={28}
            height={28}
            className="h-7 w-7 shrink-0 rounded object-cover"
          />
          <span>NotaRasa</span>
        </Link>
      </div>

      {/* Menu Utama Vertikal */}
      <nav aria-label="Menu utama" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={[
                    "group flex min-h-[40px] items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150",
                    active
                      ? "bg-ink text-card font-semibold"
                      : "text-ink-2 font-medium hover:bg-paper-2/75 hover:text-ink",
                  ].join(" ")}
                >
                  <Icon
                    className={[
                      "h-4 w-4 shrink-0",
                      active ? "text-card" : "text-muted group-hover:text-ink",
                    ].join(" ")}
                    aria-hidden="true"
                  />
                  <span className="truncate whitespace-nowrap">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Konteks Acuan Pasar & Tautan Halaman Depan */}
      <div className="border-t border-rule px-5 py-4 space-y-3 text-xs">
        <div className="space-y-0.5 text-ink-2">
          <p className="font-semibold text-ink">Pasar Beringharjo &amp; PIHPS</p>
          <p className="font-mono text-[11px] text-muted tabular-nums">Acuan 2 Des 2026</p>
        </div>

        <Link
          href="/"
          className="inline-flex min-h-[32px] w-full items-center justify-between text-xs font-medium text-ink-2 transition-colors duration-150 hover:text-ink"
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
