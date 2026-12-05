// src/components/WorkspaceShell.tsx
"use client";

import { useState } from "react";
import { RotateCcw, Check, AlertTriangle, FileText } from "lucide-react";

type Step = 1 | 2 | 3;

const STEPS: ReadonlyArray<{ id: Step; label: string }> = [
  { id: 1, label: "1. Input" },
  { id: 2, label: "2. Periksa" },
  { id: 3, label: "3. Dokumen" },
];

export function WorkspaceShell() {
  const [step, setStep] = useState<Step>(1);
  const [pendingCheckCount, setPendingCheckCount] = useState<number>(1);
  const [rawChat, setRawChat] = useState<string>("");

  const canPublish = pendingCheckCount === 0;

  function loadExample(preset: "ayam-bakar" | "tumpeng") {
    if (preset === "ayam-bakar") {
      setRawChat(
        "Mbak sidane pesan 50 box Ayam Bakar Sambal Bawang buat tanggal 6 Des jam 10.00 WIB. Kemasan ganti dus sing apik wae, tambah lalapan, ojo pedes ya.",
      );
      setPendingCheckCount(1);
    } else {
      setRawChat(
        "Bu pesan Tumpeng Mini 30 paket buat besok jam 08.30 isuk, tulisan ucapan menyusul.",
      );
      setPendingCheckCount(1);
    }
    setStep(1);
  }

  function resetDemo() {
    setRawChat("");
    setPendingCheckCount(1);
    setStep(1);
  }

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)] lg:items-start">
      {/* Kolom Kiri: Alur Kerja Utama */}
      <section
        aria-label="Alur pencatatan pesanan"
        className="min-w-0 space-y-6"
      >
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
            const locked = item.id === 3 && !canPublish;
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

        {/* Bar Preset Demo (Tanpa Login) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadExample("ayam-bakar")}
            className="min-h-[44px] rounded-md border border-rule-2 bg-paper-2 px-3 text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-3 active:translate-y-px"
          >
            Contoh 1: 50 Box Ayam Bakar
          </button>
          <button
            type="button"
            onClick={() => loadExample("tumpeng")}
            className="min-h-[44px] rounded-md border border-rule-2 bg-paper-2 px-3 text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-3 active:translate-y-px"
          >
            Contoh 2: 30 Tumpeng Mini
          </button>
        </div>

        {/* Slot Komponen Langkah 1 / 2 / 3 */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="wa-chat-input"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                Tempel teks chat atau revisi WA
              </label>
              <textarea
                id="wa-chat-input"
                rows={5}
                value={rawChat}
                onChange={(e) => setRawChat(e.target.value)}
                placeholder="Contoh: Mbak jadinya 50 box ayam bakar, dus sing apik, kirim jam 10.00 WIB"
                className="nr-input resize-y min-h-[7.5rem]"
              />
              <p className="nr-helper mt-1 text-ink-2">
                Revisi terbaru di bagian bawah obrolan akan dipakai sebagai
                rincian aktif.
              </p>
            </div>

            {/* Tempat slot upload screenshot WA, VN, dan foto nota (SCRUM-23) */}
            <div className="border-t border-rule pt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-ink-2">
                Siap menyambungkan upload gambar (&lt;200 KB) &amp; audio VN
              </span>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="min-h-[48px] rounded-md bg-accent px-5 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)] active:translate-y-px"
              >
                Periksa pesanan
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4 border-t border-rule pt-4">
            <div className="flex items-start gap-3 rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] p-3 text-[var(--color-warn-ink)]">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <div className="space-y-2 text-sm">
                <p className="font-semibold">
                  Konfirmasi pemilik sebelum dokumen terbit
                </p>
                <p>
                  Pastikan semua item bertanda perlu dicek sudah dikonfirmasi
                  sebelum 3 dokumen diterbitkan.
                </p>
                <label className="inline-flex min-h-[44px] items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={canPublish}
                    onChange={(e) =>
                      setPendingCheckCount(e.target.checked ? 0 : 1)
                    }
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
            <dt className="text-ink-2">Modal bahan (HPP)</dt>
            <dd className="nr-tabular font-semibold text-ink">
              Menunggu pemeriksaan
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Uang belanja pasar</dt>
            <dd className="nr-tabular font-semibold text-ink">—</dd>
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
