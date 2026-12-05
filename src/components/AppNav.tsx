"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChefHat, ClipboardList, ShoppingBasket, Tag } from "lucide-react";

const NAV_ITEMS = [
  { href: "/pesan", label: "Pesanan", icon: ClipboardList },
  { href: "/resep", label: "Resep", icon: ChefHat },
  { href: "/belanja", label: "Belanja", icon: ShoppingBasket },
  { href: "/harga-pasar", label: "Harga Pasar", icon: Tag },
] as const;

export function DesktopNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Menu utama" className="hidden md:flex items-center gap-1.5">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={[
              "inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap transition-all duration-150 active:scale-[0.97]",
              active
                ? "bg-[var(--color-accent-soft)] text-accent font-semibold border border-accent/25"
                : "text-ink-2 hover:bg-paper-2 hover:text-ink border border-transparent",
            ].join(" ")}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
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
                  "flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-medium whitespace-nowrap transition-all active:scale-[0.97] active:bg-paper-2",
                  active ? "text-accent font-semibold" : "text-ink-2",
                ].join(" ")}
              >
                <span
                  className={[
                    "inline-flex items-center justify-center rounded-full px-3 py-0.5 transition-colors",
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
