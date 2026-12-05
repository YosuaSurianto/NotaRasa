import type { Metadata, Viewport } from "next";
import { Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import Image from "next/image";
import Link from "next/link";
import { DesktopNav, MobileBottomNav } from "@/components/AppNav";
import "./globals.css";

const satoshi = localFont({
  src: [
    { path: "./fonts/Satoshi-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Satoshi-Medium.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Satoshi-Bold.woff2", weight: "700", style: "normal" },
    { path: "./fonts/Satoshi-Black.woff2", weight: "900", style: "normal" },
  ],
  variable: "--font-satoshi",
  display: "swap",
});

const plusJakartaSans = localFont({
  src: "./fonts/PlusJakartaSans-Latin.woff2",
  variable: "--font-plus-jakarta",
  weight: "400 800",
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "NotaRasa - Catat Pesanan & Hitung HPP Katering",
  description:
    "Asisten administrasi pesanan kustom dan hitung modal bahan harian untuk UMKM katering Yogyakarta.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      className={`${satoshi.variable} ${plusJakartaSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-dvh flex flex-col bg-paper text-ink pb-24 md:pb-10">
        <header className="no-print border-b border-rule bg-card">
          <div className="mx-auto flex w-full max-w-md md:max-w-5xl items-center justify-between gap-3 px-4 py-2">
            <div className="min-w-0 flex items-center gap-3">
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 font-display text-xl font-bold tracking-tight text-ink whitespace-nowrap rounded-lg px-1 -ml-1 active:scale-[0.97] transition-transform"
              >
                <Image
                  src="/logo-icon.png"
                  alt=""
                  width={28}
                  height={28}
                  preload
                  className="h-7 w-7 shrink-0 rounded-lg border border-rule/80 object-cover"
                />
                <span>NotaRasa</span>
              </Link>
              <span className="hidden sm:inline-block h-4 w-px bg-rule" aria-hidden="true" />
              <p className="text-xs sm:text-sm text-ink-2 truncate">
                Acuan Pasar Beringharjo, 2 Des 2026
              </p>
            </div>

            <DesktopNav />
          </div>
        </header>

        <main className="mx-auto w-full max-w-md md:max-w-5xl flex-1 px-4 pt-4 pb-8">
          {children}
        </main>

        <MobileBottomNav />
      </body>
    </html>
  );
}
