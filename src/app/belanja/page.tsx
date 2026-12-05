import { Suspense } from "react";
import { BelanjaWorkspace } from "@/components/BelanjaWorkspace";

export default function BelanjaPage() {
  return (
    <Suspense
      fallback={
        <div className="py-8 text-sm text-ink-2">Memuat rekap belanja gabungan…</div>
      }
    >
      <BelanjaWorkspace />
    </Suspense>
  );
}
