// src/app/page.tsx
import { Suspense } from "react";
import { WorkspaceShell } from "@/components/WorkspaceShell";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="py-8 text-sm text-ink-2">
          Menyiapkan ruang kerja NotaRasa…
        </div>
      }
    >
      <WorkspaceShell />
    </Suspense>
  );
}