"use client";

import { useMemo, useRef, useState } from "react";
import { toPng } from "html-to-image";
import {
  AlertTriangle,
  Check,
  ChefHat,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  Lock,
  Printer,
  ShoppingBasket,
} from "lucide-react";
import {
  buildFaktur,
  buildShoppingList,
  buildSpk,
  fakturToWhatsApp,
  formatDateId,
  formatRupiah,
  shoppingToWhatsApp,
  spkToWhatsApp,
  waLink,
} from "@/lib/reviewCalculator";
import type { StoredApprovedOrder, StoredRecipe } from "@/lib/storage";

export type DocumentTab = "faktur" | "spk" | "belanja";

export interface StepDocumentsProps {
  order: StoredApprovedOrder;
  recipe?: StoredRecipe;
  onToggleInStock: (ingredientId: string, alreadyInStock: boolean) => void;
  onStartNewOrder: () => void;
}

const DOC_TABS: ReadonlyArray<{
  id: DocumentTab;
  label: string;
  subtitle: string;
  icon: typeof FileText;
}> = [
  { id: "faktur", label: "Faktur DP", subtitle: "Untuk pelanggan", icon: FileText },
  { id: "spk", label: "SPK Dapur", subtitle: "Tanpa harga", icon: ChefHat },
  { id: "belanja", label: "Daftar Belanja", subtitle: "Per lapak pasar", icon: ShoppingBasket },
];

export function StepDocuments({
  order,
  recipe,
  onToggleInStock,
  onStartNewOrder,
}: StepDocumentsProps) {
  const [activeTab, setActiveTab] = useState<DocumentTab>("faktur");
  const [checkedCookSteps, setCheckedCookSteps] = useState<number[]>([]);
  const [copiedTab, setCopiedTab] = useState<DocumentTab | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const exportCardRef = useRef<HTMLDivElement | null>(null);

  const faktur = useMemo(() => buildFaktur(order), [order]);
  const spk = useMemo(() => buildSpk(order, recipe), [order, recipe]);
  const shoppingDoc = useMemo(
    () => buildShoppingList(order.shoppingItems),
    [order.shoppingItems],
  );

  const activeWaText = useMemo(() => {
    if (activeTab === "faktur") return fakturToWhatsApp(faktur);
    if (activeTab === "spk") return spkToWhatsApp(spk);
    return shoppingToWhatsApp(shoppingDoc);
  }, [activeTab, faktur, spk, shoppingDoc]);

  const activeWaHref = useMemo(() => waLink(activeWaText), [activeWaText]);

  function toggleCookStep(index: number) {
    setCheckedCookSteps((prev) =>
      prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index],
    );
  }

  async function handleCopyWa() {
    setActionNotice(null);
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      setActionNotice("Browser tidak mendukung salin otomatis. Gunakan tombol Buka WhatsApp.");
      return;
    }
    try {
      await navigator.clipboard.writeText(activeWaText);
      setCopiedTab(activeTab);
      window.setTimeout(() => {
        setCopiedTab((prev) => (prev === activeTab ? null : prev));
      }, 2200);
    } catch {
      setActionNotice("Gagal menyalin ke clipboard. Coba tombol Buka WhatsApp.");
    }
  }

  async function handleDownloadPng() {
    if (!exportCardRef.current) {
      return;
    }
    setActionNotice(null);
    setExportingPng(true);
    try {
      const dataUrl = await toPng(exportCardRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: "#f7f5ef",
      });
      const link = document.createElement("a");
      link.download = `${order.orderId}-${activeTab}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      setActionNotice("Gagal membuat gambar PNG. Gunakan tombol Cetak / Simpan PDF sebagai alternatif.");
    } finally {
      setExportingPng(false);
    }
  }

  function handlePrintPdf() {
    setActionNotice(null);
    if (typeof window !== "undefined") {
      window.print();
    }
  }

  return (
    <div className="space-y-5 pt-2">
      {/* Aturan PRD: Dokumen terbit tidak dapat diedit setelah DP */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-md border border-rule-2 bg-paper-2 p-3 text-sm">
        <div className="flex items-start gap-2.5 min-w-0">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-ink-2" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold text-ink">
              Dokumen {order.orderId} sudah diterbitkan (tidak dapat diedit setelah DP)
            </p>
            <p className="text-xs text-ink-2">
              Jika ada perubahan pesanan setelah DP masuk, buat pesanan baru agar catatan
              dapur dan keuangan tetap sinkron.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onStartNewOrder}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md border border-rule-2 bg-paper px-3 text-xs font-semibold text-ink whitespace-nowrap hover:bg-paper-3"
        >
          <FilePlus2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Catat Pesanan Baru</span>
        </button>
      </div>

      {/* Navigasi 3 Tab Dokumen Sinkron */}
      <div
        role="tablist"
        aria-label="Pilih dokumen terbit"
        className="no-print grid grid-cols-3 gap-2"
      >
        {DOC_TABS.map(({ id, label, subtitle, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setActiveTab(id);
                setActionNotice(null);
              }}
              className={[
                "flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-md border px-1.5 py-2 text-center transition-colors",
                isActive
                  ? "border-accent bg-accent text-accent-ink"
                  : "border-rule bg-paper-2 text-ink hover:bg-paper-3",
              ].join(" ")}
            >
              <span className="inline-flex flex-col sm:flex-row items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-semibold leading-tight">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </span>
              <span
                className={[
                  "text-[11px] leading-tight hidden sm:inline",
                  isActive ? "text-accent-ink/90" : "text-ink-2",
                ].join(" ")}
              >
                {subtitle}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bar Aksi: Salin WA, Buka WhatsApp, Unduh PNG, Cetak / PDF */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopyWa}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors hover:bg-[var(--color-accent-hover)]"
        >
          {copiedTab === activeTab ? (
            <>
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Tersalin ke Clipboard!</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Salin WA</span>
            </>
          )}
        </button>

        <a
          href={activeWaHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-rule-2 bg-paper px-3.5 text-sm font-medium text-ink whitespace-nowrap hover:bg-paper-2"
        >
          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Buka WhatsApp</span>
        </a>

        <button
          type="button"
          disabled={exportingPng}
          onClick={handleDownloadPng}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-rule-2 bg-paper px-3.5 text-sm font-medium text-ink whitespace-nowrap hover:bg-paper-2 disabled:opacity-55"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{exportingPng ? "Menyiapkan PNG…" : "Unduh PNG"}</span>
        </button>

        <button
          type="button"
          onClick={handlePrintPdf}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-rule-2 bg-paper px-3.5 text-sm font-medium text-ink whitespace-nowrap hover:bg-paper-2"
        >
          <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Cetak / PDF</span>
        </button>
      </div>

      {actionNotice && (
        <p role="alert" className="no-print text-xs font-medium text-[var(--color-danger-ink)]">
          {actionNotice}
        </p>
      )}

      {/* ===================================================================== */}
      {/* AREA KARTU DOKUMEN AKTIF (dapat diekspor ke PNG & PDF)                 */}
      {/* ===================================================================== */}
      <div
        ref={exportCardRef}
        role="tabpanel"
        aria-label={DOC_TABS.find((t) => t.id === activeTab)?.label}
        className="rounded-lg border border-rule-2 bg-paper p-5 sm:p-6 space-y-5 shadow-xs"
      >
        {/* ------------------------------------------------------------------- */}
        {/* TAB 1: FAKTUR DP (tidak membocorkan HPP atau margin)                */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === "faktur" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Faktur DP Pesanan Katering
                </p>
                <h2 className="font-display text-2xl font-bold text-ink">NotaRasa</h2>
              </div>
              <div className="sm:text-right">
                <p className="text-xs text-ink-2">Nomor Pesanan</p>
                <p className="font-mono text-base font-bold text-ink">{faktur.orderId}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm">
              <div>
                <p className="text-xs text-ink-2">Kepada</p>
                <p className="font-semibold text-ink">
                  {faktur.customerName || "Pelanggan"}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs text-ink-2">Jadwal Antar</p>
                <p className="font-semibold text-ink">
                  {formatDateId(faktur.deliveryDate) || "—"}
                  {faktur.deliveryTime ? `, ${faktur.deliveryTime}` : ""}
                </p>
              </div>
            </div>

            <div className="rounded-md border border-rule bg-paper-2 p-4 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-base font-bold text-ink">{faktur.menuName}</p>
                  <p className="nr-tabular text-sm text-ink-2">
                    {faktur.quantity} box × {formatRupiah(faktur.pricePerBox)}
                  </p>
                </div>
                <p className="nr-tabular text-lg font-bold text-ink">
                  {formatRupiah(faktur.total)}
                </p>
              </div>

              <ul className="border-t border-rule pt-2.5 space-y-1 text-sm text-ink-2">
                {faktur.details.map((detail) => (
                  <li key={detail}>• {detail}</li>
                ))}
              </ul>
            </div>

            <dl className="divide-y divide-rule border-y border-rule text-sm">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-ink-2">Total Tagihan</dt>
                <dd className="nr-tabular font-semibold text-ink">
                  {formatRupiah(faktur.total)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5 bg-[var(--color-ok-bg)]/55 px-2 -mx-2 rounded">
                <dt className="font-semibold text-[var(--color-ok-ink)]">
                  DP {faktur.dpPct}% (Dibayar di muka)
                </dt>
                <dd className="nr-tabular text-base font-bold text-[var(--color-ok-ink)]">
                  {formatRupiah(faktur.dp)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-ink-2">Sisa Pelunasan</dt>
                <dd className="nr-tabular font-semibold text-ink">
                  {formatRupiah(faktur.remaining)}
                </dd>
              </div>
            </dl>

            <div className="rounded-md border border-rule bg-paper-2 p-3 text-sm space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                Rekening Pembayaran
              </p>
              <p className="font-medium text-ink">{faktur.bankAccount}</p>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 2: SPK DAPUR (font besar, TANPA harga/profit sama sekali!)       */}
        {/* ------------------------------------------------------------------- */}
        {activeTab === "spk" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted">
                  Surat Perintah Kerja Dapur
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-ink">
                  {spk.menuName}
                </h2>
                <p className="mt-1 text-lg sm:text-xl font-bold text-accent nr-tabular">
                  {spk.quantity} box
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs text-ink-2">Nomor SPK</p>
                <p className="font-mono text-base font-bold text-ink">{spk.orderId}</p>
              </div>
            </div>

            {/* Kotak Merah REVISI PENTING & JAM ANTAR */}
            <div className="rounded-md border-2 border-[var(--color-danger-rule)] bg-[var(--color-danger-bg)] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-[var(--color-danger-ink)]">
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h3 className="text-base sm:text-lg font-extrabold tracking-tight uppercase">
                  REVISI PENTING &amp; JAM ANTAR
                </h3>
              </div>
              <ul className="space-y-1.5 text-base font-semibold text-ink">
                {spk.highlights.map((line, idx) => (
                  <li key={`${line}-${idx}`} className="flex items-start gap-2">
                    <span className="text-[var(--color-danger-ink)] font-bold">!</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Bahan & Takaran Dapur (NOL harga) */}
            <div className="space-y-2.5">
              <h3 className="text-base sm:text-lg font-bold text-ink">
                Takaran Bahan Dapur
              </h3>
              <ul className="divide-y divide-rule border-y border-rule text-base">
                {spk.ingredients.map((ing) => (
                  <li
                    key={ing.name}
                    className="flex items-center justify-between gap-4 py-2.5"
                  >
                    <span className="font-medium text-ink">{ing.name}</span>
                    <span className="nr-tabular font-bold text-ink whitespace-nowrap">
                      {ing.displayQty}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Checklist Proses Masak */}
            <div className="space-y-2.5">
              <h3 className="text-base sm:text-lg font-bold text-ink">
                Checklist Proses Masak
              </h3>
              <ul className="space-y-2">
                {spk.checklist.map((stepText, idx) => {
                  const checked = checkedCookSteps.includes(idx);
                  return (
                    <li key={stepText}>
                      <label className="flex min-h-[44px] items-center gap-3 rounded-md border border-rule bg-paper-2 px-3 py-2 text-base cursor-pointer hover:bg-paper-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCookStep(idx)}
                          className="h-5 w-5 shrink-0 accent-[var(--color-accent)]"
                        />
                        <span className={checked ? "line-through text-muted" : "text-ink font-medium"}>
                          {stepText}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* TAB 3: DAFTAR BELANJA PASAR (per lapak + checkbox Sudah Ada di Rumah)*/}
        {/* ------------------------------------------------------------------- */}
        {activeTab === "belanja" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Daftar Belanja Pasar
                </p>
                <h2 className="font-display text-2xl font-bold text-ink">
                  {order.extraction.menuName.value} ({order.extraction.quantity.value} box)
                </h2>
                <p className="text-xs text-ink-2">
                  Antar {formatDateId(order.extraction.deliveryDate.value)} ·{" "}
                  {order.extraction.deliveryTime.value}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs text-ink-2">Nomor Pesanan</p>
                <p className="font-mono text-base font-bold text-ink">{order.orderId}</p>
              </div>
            </div>

            {/* Kelompok per Lapak Pasar */}
            <div className="space-y-4">
              {shoppingDoc.groups.map((group) => (
                <div
                  key={group.stall}
                  className="rounded-md border border-rule bg-paper-2 overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-paper-3/60 px-3.5 py-2.5">
                    <h3 className="text-sm font-bold text-ink">{group.label}</h3>
                    <span className="nr-tabular text-xs font-semibold text-ink-2">
                      Belanja lapak:{" "}
                      <strong className="text-ink">{formatRupiah(group.cashSubtotal)}</strong>
                      {group.cashSubtotal !== group.subtotal
                        ? ` (Modal: ${formatRupiah(group.subtotal)})`
                        : ""}
                    </span>
                  </div>

                  <ul className="divide-y divide-rule bg-paper">
                    {group.items.map((item) => (
                      <li key={item.ingredientId} className="px-3.5 py-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="min-w-0">
                            <span
                              className={[
                                "text-sm font-semibold",
                                item.alreadyInStock
                                  ? "line-through text-muted"
                                  : "text-ink",
                              ].join(" ")}
                            >
                              {item.name}
                            </span>{" "}
                            <span className="nr-tabular text-sm font-medium text-ink-2">
                              ({item.displayQty})
                            </span>
                          </div>
                          <span
                            className={[
                              "nr-tabular text-sm font-bold",
                              item.alreadyInStock ? "line-through text-muted" : "text-ink",
                            ].join(" ")}
                          >
                            {formatRupiah(item.subtotal)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-ink-2">{item.sourceLabel}</span>
                          <label className="inline-flex min-h-[36px] items-center gap-2 font-medium text-ink cursor-pointer">
                            <input
                              type="checkbox"
                              checked={item.alreadyInStock}
                              onChange={(e) =>
                                onToggleInStock(item.ingredientId, e.target.checked)
                              }
                              className="h-4 w-4 accent-[var(--color-accent)]"
                            />
                            <span>Sudah Ada di Rumah</span>
                          </label>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            {/* Ringkasan Uang Belanja vs Modal Bahan */}
            <div className="grid grid-cols-1 gap-3 rounded-md border border-rule-2 bg-paper-2 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-ink-2">Uang Belanja Pasar (dibawa ke pasar)</p>
                <p className="nr-tabular text-xl font-bold text-accent">
                  {formatRupiah(shoppingDoc.totalMarketCashNeeded)}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs text-ink-2">
                  Modal Bahan (HPP — tidak berubah oleh stok rumah)
                </p>
                <p className="nr-tabular text-xl font-bold text-ink">
                  {formatRupiah(shoppingDoc.totalHppBahan)}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
