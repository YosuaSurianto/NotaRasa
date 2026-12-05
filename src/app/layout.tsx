import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { ClipboardList, ChefHat, ShoppingBasket, Tag } from "lucide-react";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  display: "swap",
});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "NotaRasa — Catat Pesanan & Hitung HPP Katering",
  description:
    "Asisten administrasi pesanan kustom dan hitung modal bahan harian untuk UMKM katering Yogyakarta.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const NAV_ITEMS = [
  { href: "/", label: "Pesanan", icon: ClipboardList },
  { href: "/resep", label: "Resep", icon: ChefHat },
  { href: "/belanja", label: "Belanja", icon: ShoppingBasket },
  { href: "/harga-pasar", label: "Harga Pasar", icon: Tag },
] as const;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      className={`${bricolage.variable} ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-dvh flex flex-col bg-paper text-ink pb-20 md:pb-10">
        <header className="no-print border-b border-rule bg-paper-2">
          <div className="mx-auto flex w-full max-w-md md:max-w-5xl items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <Link
                href="/"
                className="font-display text-xl font-bold tracking-tight text-ink whitespace-nowrap"
              >
                NotaRasa
              </Link>
              <p className="text-sm text-ink-2 truncate">
                Acuan Pasar Beringharjo, 2 Des 2026
              </p>
            </div>

            <nav aria-label="Menu utama" className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-2 whitespace-nowrap transition-[background-color,color] duration-150 hover:bg-paper-3 hover:text-ink"
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              ))}
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-md md:max-w-5xl flex-1 px-4 pt-5 pb-8">
          {children}
        </main>

        <nav
          aria-label="Navigasi bawah"
          className="no-print fixed inset-x-0 bottom-0 z-[var(--z-nav)] border-t border-rule bg-paper-2/95 backdrop-blur-sm md:hidden pb-[env(safe-area-inset-bottom)]"
        >
          <ul className="mx-auto grid max-w-md grid-cols-4">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="flex min-h-[52px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-ink-2 whitespace-nowrap active:bg-paper-3"
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </body>
    </html>
  );
}