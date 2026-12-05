import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { DesktopNav, MobileBottomNav } from "@/components/AppNav";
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

            <DesktopNav />
          </div>
        </header>

        <main className="mx-auto w-full max-w-md md:max-w-5xl flex-1 px-4 pt-5 pb-8">
          {children}
        </main>

        <MobileBottomNav />
      </body>
    </html>
  );
}