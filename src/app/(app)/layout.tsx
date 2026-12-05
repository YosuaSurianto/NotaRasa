import Image from "next/image";
import Link from "next/link";
import { DesktopNav, MobileBottomNav } from "@/components/AppNav";

export default function AppWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh flex flex-col bg-paper text-ink pb-24 md:pb-10">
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
              <span className="sm:hidden">Beringharjo, 2 Des 2026</span>
              <span className="hidden sm:inline">Acuan Pasar Beringharjo, 2 Des 2026</span>
            </p>
          </div>

          <DesktopNav />
        </div>
      </header>

      <main className="mx-auto w-full max-w-md md:max-w-5xl flex-1 px-4 pt-4 pb-8">
        {children}
      </main>

      <MobileBottomNav />
    </div>
  );
}
