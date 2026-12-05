// src/app/page.tsx
import { Suspense } from "react";
import { WorkspaceShell } from "@/components/WorkspaceShell";

function WorkspaceFallback() {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat ruang kerja NotaRasa"
      className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]"
    >
      <div className="space-y-4">
        <div className="h-8 w-64 rounded bg-paper-2" />
        <div className="h-4 w-full max-w-md rounded bg-paper-2" />
        <div className="grid grid-cols-3 gap-2 pt-2">
          <div className="h-11 rounded bg-paper-2" />
          <div className="h-11 rounded bg-paper-2" />
          <div className="h-11 rounded bg-paper-2" />
        </div>
        <div className="h-36 rounded bg-paper-2" />
      </div>
      <div className="space-y-3 border-t border-rule pt-5 lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0">
        <div className="h-6 w-48 rounded bg-paper-2" />
        <div className="h-48 rounded bg-paper-2" />
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<WorkspaceFallback />}>
      <WorkspaceShell />
    </Suspense>
  );
}
