import { Suspense } from "react";
import { HargaPasarWorkspace } from "@/components/HargaPasarWorkspace";

export default function HargaPasarPage() {
  return (
    <Suspense
      fallback={
        <div className="py-8 text-sm text-ink-2">Memuat daftar harga pasar Jogja…</div>
      }
    >
      <HargaPasarWorkspace />
    </Suspense>
  );
}
