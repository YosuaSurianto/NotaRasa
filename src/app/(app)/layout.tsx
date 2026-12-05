import Image from "next/image";
import Link from "next/link";
import { DesktopSidebar, MobileBottomNav } from "@/components/AppNav";

export default function AppWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh w-full bg-paper text-ink md:flex">
      {/* Rail Kiri Tetap di Desktop (logo menempel di pojok kiri atas) */}
      <DesktopSidebar />

      <div className="flex min-w-0 flex-1 flex-col pb-24 md:pb-0">
        {/* Top Bar Ringkas khusus Mobile */}
        <header className="no-print sticky top-0 z-[var(--z-sticky)] border-b border-rule bg-card/95 backdrop-blur-sm md:hidden">
          <div className="flex w-full items-center justify-between gap-3 px-4 py-2">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap"
            >
              <Image
                src="/logo-icon.png"
                alt=""
                width={26}
                height={26}
                className="h-[26px] w-[26px] shrink-0 rounded-md border border-rule object-cover"
              />
              <span>NotaRasa</span>
            </Link>
            <p className="text-xs text-ink-2 truncate">Beringharjo, 2 Des 2026</p>
          </div>
        </header>

        {/* Kanvas Meja Kerja Full-Width tanpa kotak sempit di tengah */}
        <main className="w-full flex-1 px-4 py-4 md:px-7 md:py-6 lg:px-8">
          {children}
        </main>
      </div>

      <MobileBottomNav />
    </div>
  );
}
