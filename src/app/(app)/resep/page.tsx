import { Suspense } from "react";
import { ResepWorkspace } from "@/components/ResepWorkspace";

export default function ResepPage() {
  return (
    <Suspense
      fallback={
        <div className="py-8 text-sm text-ink-2">Memuat daftar resep katering…</div>
      }
    >
      <ResepWorkspace />
    </Suspense>
  );
}
