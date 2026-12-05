// src/components/WorkspaceShell.tsx
"use client";

import { useMemo, useState } from "react";
import { RotateCcw, Check, AlertTriangle, FileText } from "lucide-react";
import {
  StepInput,
  type ExtractMeta,
  type StepInputSubmitPayload,
} from "@/components/StepInput";
import type { StoredAIExtraction } from "@/lib/storage";

type Step = 1 | 2 | 3;

const STEPS: ReadonlyArray<{ id: Step; label: string }> = [
  { id: 1, label: "1. Input" },
  { id: 2, label: "2. Periksa" },
  { id: 3, label: "3. Dokumen" },
];

function countNeedsReviewFields(extraction: StoredAIExtraction | null): number {
  if (!extraction) {
    return 0;
  }
  const fields = [
    extraction.customerName,
    extraction.menuName,
    extraction.quantity,
    extraction.deliveryDate,
    extraction.deliveryTime,
    extraction.packagingType,
    extraction.agreedUnitPrice,
  ];
  let count = fields.filter((f) => f.needsReview).length;
  if (extraction.matchedRecipeId === null) {
    count += 1;
  }
  count += extraction.ocrReceiptItems.filter(
    (item) => item.confidence === "LOW" || item.isBlurry,
  ).length;
  return count;
}

function sourceBadgeLabel(meta: ExtractMeta | null): string {
  if (!meta) return "Belum diproses";
  if (meta.source === "PRESET_CACHE") return `Contoh cepat (${meta.latencyMs} ms)`;
  if (meta.source === "CLIENT_CACHE") return `Cache lokal (${meta.latencyMs} ms)`;
  if (meta.source === "MANUAL_FALLBACK") return "Mode isi manual";
  return `Pembaca otomatis (${meta.latencyMs} ms)`;
}

export function WorkspaceShell() {
  const [step, setStep] = useState<Step>(1);
  const [rawChat, setRawChat] = useState<string>("");
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<StoredAIExtraction | null>(null);
  const [extractMeta, setExtractMeta] = useState<ExtractMeta | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [ownerConfirmed, setOwnerConfirmed] = useState<boolean>(false);
  const [resetSignal, setResetSignal] = useState<number>(0);

  const reviewCount = useMemo(() => countNeedsReviewFields(extraction), [extraction]);
  const cancelledRevisionCount = extraction?.cancelledRevisions.length ?? 0;
  const canPublish = extraction !== null && ownerConfirmed;

  function handleExtractionComplete(payload: StepInputSubmitPayload) {
    setRawChat(payload.rawChat);
    setActivePresetId(payload.activePresetId);
    setExtraction(payload.extraction);
    setExtractMeta(payload.meta);
    setFallbackNotice(payload.fallbackNotice);
    setOwnerConfirmed(false);
    setStep(2);
  }

  function resetDemo() {
    setRawChat("");
    setActivePresetId(null);
    setExtraction(null);
    setExtractMeta(null);
    setFallbackNotice(null);
    setOwnerConfirmed(false);
    setResetSignal((prev) => prev + 1);
    setStep(1);
  }

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)] lg:items-start">
      {/* Kolom Kiri: Alur Kerja Utama */}
      <section aria-label="Alur pencatatan pesanan" className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-ink">
              Catat pesanan dari chat WA
            </h1>
            <p className="mt-1 text-base text-ink-2 max-w-[60ch]">
              Tempel obrolan revisi atau foto nota, periksa angka modal bahan,
              lalu terbitkan faktur, SPK dapur, dan daftar belanja sekaligus.
            </p>
          </div>
          <button
            type="button"
            onClick={resetDemo}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-rule-2 bg-paper px-3 text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2 active:translate-y-px"
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Reset demo</span>
          </button>
        </div>

        {/* Stepper 3 Langkah (berurutan nyata, satu baris per tab) */}
        <ol
          aria-label="Tahapan pengerjaan"
          className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 border-b border-rule pb-3"
        >
          {STEPS.map((item) => {
            const active = step === item.id;
            const locked =
              (item.id === 2 && extraction === null) ||
              (item.id === 3 && !canPublish);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => setStep(item.id)}
                  aria-current={active ? "step" : undefined}
                  className={[
                    "flex min-h-[44px] w-full items-center justify-center rounded-md border px-2 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors duration-150",
                    active
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-rule bg-paper-2 text-ink-2 hover:bg-paper-3",
                    locked ? "opacity-55 cursor-not-allowed" : "",
                  ].join(" ")}
                >
                  {item.label}
                </button>
              </li>
            );
          })}
        </ol>

        {/* Langkah 1: Input Multimodal + Preset (SCRUM-23) */}
        {step === 1 && (
          <StepInput
            key={resetSignal}
            rawChat={rawChat}
            onRawChatChange={setRawChat}
            activePresetId={activePresetId}
            onActivePresetIdChange={setActivePresetId}
            onExtractionComplete={handleExtractionComplete}
            onResetDemo={resetDemo}
          />
        )}

        {/* Langkah 2: Slot StepReviewMargin.tsx (SCRUM-24) */}
        {step === 2 && extraction && (
          <div className="space-y-4 border-t border-rule pt-4">
            {fallbackNotice && (
              <div
                role="status"
                className="flex items-start gap-3 rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] p-3 text-sm text-[var(--color-warn-ink)]"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Mode isi manual aktif</p>
                  <p>{fallbackNotice}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-md border border-rule bg-paper-2 p-3.5 text-sm">
              <div>
                <label className="block text-xs font-medium text-ink-2 mb-1">
                  Nama pemesan
                </label>
                <input
                  type="text"
                  value={extraction.customerName.value}
                  onChange={(e) =>
                    setExtraction((prev) =>
                      prev
                        ? {
                            ...prev,
                            customerName: {
                              ...prev.customerName,
                              value: e.target.value,
                              needsReview: false,
                            },
                          }
                        : prev,
                    )
                  }
                  placeholder="Contoh: Bu Rina"
                  className="nr-input text-base"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-2 mb-1">
                  Menu pesanan
                </label>
                <input
                  type="text"
                  value={extraction.menuName.value}
                  onChange={(e) =>
                    setExtraction((prev) =>
                      prev
                        ? {
                            ...prev,
                            menuName: {
                              ...prev.menuName,
                              value: e.target.value,
                              needsReview: false,
                            },
                          }
                        : prev,
                    )
                  }
                  placeholder="Contoh: Nasi Ayam Bakar Sambal Bawang"
                  className="nr-input text-base"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-2 mb-1">
                  Jumlah (box)
                </label>
                <input
                  type="number"
                  min={1}
                  value={extraction.quantity.value}
                  onChange={(e) => {
                    const nextQty = Number.parseInt(e.target.value, 10);
                    setExtraction((prev) =>
                      prev
                        ? {
                            ...prev,
                            quantity: {
                              ...prev.quantity,
                              value: Number.isFinite(nextQty) && nextQty > 0 ? nextQty : 1,
                              needsReview: false,
                            },
                          }
                        : prev,
                    );
                  }}
                  className="nr-input nr-tabular text-base"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-2 mb-1">
                  Tanggal kirim
                </label>
                <input
                  type="text"
                  value={extraction.deliveryDate.value}
                  onChange={(e) =>
                    setExtraction((prev) =>
                      prev
                        ? {
                            ...prev,
                            deliveryDate: {
                              ...prev.deliveryDate,
                              value: e.target.value,
                              needsReview: false,
                            },
                          }
                        : prev,
                    )
                  }
                  placeholder="Contoh: 2026-12-12"
                  className="nr-input text-base"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-2 mb-1">
                  Jam kirim
                </label>
                <input
                  type="text"
                  value={extraction.deliveryTime.value}
                  onChange={(e) =>
                    setExtraction((prev) =>
                      prev
                        ? {
                            ...prev,
                            deliveryTime: {
                              ...prev.deliveryTime,
                              value: e.target.value,
                              needsReview: false,
                            },
                          }
                        : prev,
                    )
                  }
                  placeholder="Contoh: 10.00 WIB"
                  className="nr-input text-base"
                />
              </div>
            </div>

            {cancelledRevisionCount > 0 && (
              <div className="rounded-md border border-rule bg-paper p-3 text-sm space-y-1.5">
                <p className="font-semibold text-ink">
                  Revisi Batal ({cancelledRevisionCount})
                </p>
                <ul className="space-y-1 text-ink-2">
                  {extraction.cancelledRevisions.map((rev, i) => (
                    <li key={`${rev.field}-${i}`}>
                      {rev.field}: <span className="line-through">{rev.oldValue}</span> →{" "}
                      <span className="font-medium text-ink">{rev.newValue}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex items-start gap-3 rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] p-3 text-[var(--color-warn-ink)]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-2 text-sm">
                <p className="font-semibold">
                  Konfirmasi pemilik sebelum dokumen terbit ({reviewCount} Perlu Dicek)
                </p>
                <p>
                  Pastikan rincian pesanan dan harga Modal Bahan sudah sesuai sebelum 3
                  dokumen diterbitkan (slot lengkap di StepReviewMargin.tsx, SCRUM-24).
                </p>
                <label className="inline-flex min-h-[44px] items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ownerConfirmed}
                    onChange={(e) => setOwnerConfirmed(e.target.checked)}
                    className="h-5 w-5 accent-[var(--color-accent)]"
                  />
                  <span>Saya sudah cek rincian &amp; harga bahan</span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="min-h-[48px] rounded-md border border-rule-2 bg-paper px-4 text-sm font-medium text-ink whitespace-nowrap hover:bg-paper-2"
              >
                Kembali ke input
              </button>
              <button
                type="button"
                disabled={!canPublish}
                onClick={() => setStep(3)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-accent px-5 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)] disabled:opacity-55 disabled:cursor-not-allowed"
              >
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Setuju &amp; Terbitkan 3 Dokumen</span>
              </button>
            </div>
          </div>
        )}

        {/* Langkah 3: Slot StepDocuments.tsx (SCRUM-25) & DocumentExportCard.tsx (SCRUM-26) */}
        {step === 3 && (
          <div className="space-y-3 border-t border-rule pt-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ok-ink)]">
              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                3 dokumen siap: Faktur DP, SPK Dapur, dan Daftar Belanja
              </span>
            </div>
            <p className="text-sm text-ink-2">
              Slot komponen StepDocuments.tsx (SCRUM-25) &amp;
              DocumentExportCard.tsx (SCRUM-26).
            </p>
          </div>
        )}
      </section>

      {/* Kolom Kanan (Desktop) / Panel Bawah (HP): Ringkasan Angka Real-Time */}
      <aside
        aria-label="Ringkasan modal bahan"
        className="min-w-0 border-t border-rule pt-5 lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0 space-y-4"
      >
        <h2 className="text-lg font-bold text-ink">Ringkasan angka pesanan</h2>
        <dl className="divide-y divide-rule border-y border-rule text-sm">
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Nomor nota</dt>
            <dd className="font-mono font-medium text-ink">NR-261205-01</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Modal Bahan</dt>
            <dd className="nr-tabular font-semibold text-ink">
              {extraction ? "Siap dihitung di SCRUM-24" : "Menunggu input"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Uang Belanja Pasar</dt>
            <dd className="nr-tabular font-semibold text-ink">—</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Perlu Dicek</dt>
            <dd className="nr-tabular font-medium text-ink">
              {extraction ? `${reviewCount} item` : "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Revisi Batal</dt>
            <dd className="nr-tabular font-medium text-ink">
              {extraction ? `${cancelledRevisionCount} revisi` : "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Sumber baca</dt>
            <dd className="nr-tabular text-xs font-medium text-ink-2">
              {sourceBadgeLabel(extractMeta)}
            </dd>
          </div>
        </dl>
        <p className="text-sm text-ink-2">
          Perhitungan harga, konversi gram/ml, dan margin kotor dijalankan
          otomatis di browser tanpa memanggil AI.
        </p>
      </aside>
    </div>
  );
}
