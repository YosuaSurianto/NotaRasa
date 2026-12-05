"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ChefHat,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  FileText,
  Lock,
  ShoppingBasket,
} from "lucide-react";
import { DocumentExportCard, EXPORT_COLORS } from "@/components/DocumentExportCard";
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
  onBackToReview: () => void;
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

const REVISION_LINE_RE = /^REVISI\s+([^:]+):\s*(.+?)\s+sudah BATAL,\s*jadi\s+(.+)$/i;

/**
 * Ringkas rantai revisi per field di tampilan SPK Dapur agar staf dapur tidak
 * membaca angka perantara yang menyesatkan (mis. "jadi 60 box" saat final 50 box).
 */
function formatSpkHighlightsForDisplay(highlights: readonly string[]): string[] {
  const staticLines: string[] = [];
  const chains = new Map<string, Array<{ oldVal: string; newVal: string }>>();
  const chainOrder: string[] = [];

  for (const line of highlights) {
    const match = REVISION_LINE_RE.exec(line);
    if (!match) {
      staticLines.push(line);
      continue;
    }
    const field = match[1].trim().toUpperCase();
    const oldVal = match[2].trim();
    const newVal = match[3].trim();
    if (!chains.has(field)) {
      chains.set(field, []);
      chainOrder.push(field);
    }
    chains.get(field)!.push({ oldVal, newVal });
  }

  const condensedRevisions = chainOrder.map((field) => {
    const steps = chains.get(field)!;
    if (steps.length === 1) {
      return `REVISI ${field}: ${steps[0].oldVal} (BATAL) → FINAL ${steps[0].newVal}`;
    }
    const cancelledValues = steps.map((s) => s.oldVal);
    const finalValue = steps[steps.length - 1].newVal;
    return `REVISI ${field}: ${cancelledValues.join(" → ")} (semua BATAL) → FINAL ${finalValue}`;
  });

  return [...staticLines, ...condensedRevisions];
}

export function StepDocuments({
  order,
  recipe,
  onToggleInStock,
  onBackToReview,
  onStartNewOrder,
}: StepDocumentsProps) {
  const [activeTab, setActiveTab] = useState<DocumentTab>("faktur");
  const [checkedCookSteps, setCheckedCookSteps] = useState<number[]>([]);
  const [isBannerExpanded, setIsBannerExpanded] = useState(false);

  const faktur = useMemo(() => buildFaktur(order), [order]);
  const spk = useMemo(() => buildSpk(order, recipe), [order, recipe]);
  const spkDisplayHighlights = useMemo(
    () => formatSpkHighlightsForDisplay(spk.highlights),
    [spk.highlights],
  );
  const shoppingDoc = useMemo(
    () => buildShoppingList(order.shoppingItems),
    [order.shoppingItems],
  );

  const activeWaText = useMemo(() => {
    if (activeTab === "faktur") return fakturToWhatsApp(faktur);
    if (activeTab === "spk") {
      return spkToWhatsApp({ ...spk, highlights: spkDisplayHighlights });
    }
    return shoppingToWhatsApp(shoppingDoc, "DAFTAR BELANJA PASAR", {
      orderId: order.orderId,
      menuName: order.extraction.menuName.value,
      quantity: order.quantity ?? order.extraction.quantity.value,
      deliveryDate: order.extraction.deliveryDate.value,
      deliveryTime: order.extraction.deliveryTime.value,
    });
  }, [activeTab, faktur, spk, spkDisplayHighlights, shoppingDoc, order]);

  const activeWaHref = useMemo(() => waLink(activeWaText), [activeWaText]);
  const activeTabMeta = DOC_TABS.find((t) => t.id === activeTab) ?? DOC_TABS[0];

  function toggleCookStep(index: number) {
    setCheckedCookSteps((prev) =>
      prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index],
    );
  }

  return (
    <div className="space-y-3.5 pt-1">
      {/* Aturan PRD: Dokumen terbit tidak dapat diedit setelah DP (Banner ringkas & collapsible di mobile) */}
      <div className="no-print no-export rounded-2xl border border-rule bg-card px-3.5 py-2.5 shadow-sm text-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-paper-2 text-ink-2">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <p className="font-semibold text-xs sm:text-sm text-ink truncate">
              {order.orderId}{" "}
              <span className="sm:hidden">· Terkunci DP</span>
              <span className="hidden sm:inline">terbit (terkunci setelah DP)</span>
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsBannerExpanded((prev) => !prev)}
              aria-expanded={isBannerExpanded}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-rule bg-paper-2 px-2.5 text-xs font-medium text-ink sm:hidden active:scale-[0.97]"
            >
              <span>Opsi</span>
              {isBannerExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            <div className="hidden sm:flex items-center gap-2">
              <button
                type="button"
                onClick={onBackToReview}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rule bg-card px-3 text-xs font-medium text-ink whitespace-nowrap hover:bg-paper-2 active:scale-[0.97] transition-all"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Koreksi</span>
              </button>
              <button
                type="button"
                onClick={onStartNewOrder}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rule bg-card px-3 text-xs font-semibold text-ink whitespace-nowrap hover:bg-paper-2 active:scale-[0.97] transition-all"
              >
                <FilePlus2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Pesanan Baru</span>
              </button>
            </div>
          </div>
        </div>

        {isBannerExpanded && (
          <div className="mt-2.5 space-y-2.5 border-t border-rule pt-2.5 sm:hidden animate-step-enter">
            <p className="text-xs text-ink-2">
              Jika ada perubahan pesanan setelah DP masuk, buat pesanan baru agar catatan dapur dan
              keuangan tetap sinkron.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onBackToReview}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rule bg-card px-3 text-xs font-medium text-ink whitespace-nowrap hover:bg-paper-2 active:scale-[0.97]"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Koreksi sebelum DP</span>
              </button>
              <button
                type="button"
                onClick={onStartNewOrder}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rule bg-card px-3 text-xs font-semibold text-ink whitespace-nowrap hover:bg-paper-2 active:scale-[0.97]"
              >
                <FilePlus2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Pesanan Baru</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Navigasi 3 Tab Dokumen Sinkron */}
      <div
        role="tablist"
        aria-label="Pilih dokumen terbit"
        className="no-print no-export grid grid-cols-3 gap-2"
      >
        {DOC_TABS.map(({ id, label, subtitle, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(id)}
              className={[
                "flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-2 text-center shadow-sm transition-all active:scale-[0.97]",
                isActive
                  ? "border-accent bg-accent text-accent-ink"
                  : "border-rule bg-card text-ink hover:bg-paper-2",
              ].join(" ")}
            >
              <span className="inline-flex flex-col sm:flex-row items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-semibold leading-tight">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </span>
              <span
                className={[
                  "text-xs leading-tight hidden sm:inline",
                  isActive ? "text-accent-ink/90" : "text-ink-2",
                ].join(" ")}
              >
                {subtitle}
              </span>
            </button>
          );
        })}
      </div>

      {/* Kartu Dokumen dengan Ekspor PNG (400px, pixelRatio 2, HEX/RGB) & Cetak PDF A4 */}
      <DocumentExportCard
        fileName={`${order.orderId}-${activeTab}.png`}
        panelLabel={activeTabMeta.label}
        waText={activeWaText}
        waHref={activeWaHref}
      >
        <div key={activeTab} className="animate-step-enter">
        {/* ----------------------------------------------------------------- */}
        {/* TAB 1: FAKTUR DP (HEX/RGB eksplisit, nihil bocor HPP/margin)      */}
        {/* ----------------------------------------------------------------- */}
        {activeTab === "faktur" && (
          <div className="space-y-4">
            <div
              className="flex flex-wrap items-start justify-between gap-3 pb-3"
              style={{ borderBottom: `1px solid ${EXPORT_COLORS.rule}` }}
            >
              <div>
                <p
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: EXPORT_COLORS.muted }}
                >
                  Faktur DP Pesanan Katering
                </p>
                <h2
                  className="font-display text-2xl font-bold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  NotaRasa
                </h2>
              </div>
              <div className="sm:text-right">
                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                  Nomor Pesanan
                </p>
                <p
                  className="font-mono text-base font-bold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {faktur.orderId}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-sm">
              <div>
                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                  Kepada
                </p>
                <p className="font-semibold" style={{ color: EXPORT_COLORS.ink }}>
                  {faktur.customerName || "Pelanggan"}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                  Jadwal Antar
                </p>
                <p className="font-semibold" style={{ color: EXPORT_COLORS.ink }}>
                  {formatDateId(faktur.deliveryDate) || "-"}
                  {faktur.deliveryTime ? `, ${faktur.deliveryTime}` : ""}
                </p>
              </div>
            </div>

            <div
              className="rounded-md border p-3.5 space-y-2"
              style={{
                backgroundColor: EXPORT_COLORS.paper2,
                borderColor: EXPORT_COLORS.rule,
              }}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-base font-bold" style={{ color: EXPORT_COLORS.ink }}>
                    {faktur.menuName}
                  </p>
                  <p className="nr-tabular tabular-nums text-sm" style={{ color: EXPORT_COLORS.ink2 }}>
                    {faktur.quantity} box × {formatRupiah(faktur.pricePerBox)}
                  </p>
                </div>
                <p
                  className="nr-tabular tabular-nums text-lg font-bold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {formatRupiah(faktur.total)}
                </p>
              </div>

              <ul
                className="pt-2 space-y-1 text-sm"
                style={{
                  borderTop: `1px solid ${EXPORT_COLORS.rule}`,
                  color: EXPORT_COLORS.ink2,
                }}
              >
                {faktur.details.map((detail, idx) => (
                  <li key={`${detail}-${idx}`}>• {detail}</li>
                ))}
              </ul>
            </div>

            <dl
              className="text-sm"
              style={{
                borderTop: `1px solid ${EXPORT_COLORS.rule}`,
                borderBottom: `1px solid ${EXPORT_COLORS.rule}`,
              }}
            >
              <div
                className="flex items-center justify-between gap-4 py-2.5"
                style={{ borderBottom: `1px solid ${EXPORT_COLORS.rule}` }}
              >
                <dt style={{ color: EXPORT_COLORS.ink2 }}>Total Tagihan</dt>
                <dd
                  className="nr-tabular tabular-nums font-semibold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {formatRupiah(faktur.total)}
                </dd>
              </div>
              <div
                className="flex items-center justify-between gap-4 py-2.5 px-2.5 rounded"
                style={{ backgroundColor: EXPORT_COLORS.okBg }}
              >
                <dt className="font-semibold" style={{ color: EXPORT_COLORS.okInk }}>
                  DP {faktur.dpPct}% (Dibayar di muka)
                </dt>
                <dd
                  className="nr-tabular tabular-nums text-base font-bold"
                  style={{ color: EXPORT_COLORS.okInk }}
                >
                  {formatRupiah(faktur.dp)}
                </dd>
              </div>
              <div
                className="flex items-center justify-between gap-4 py-2.5"
                style={{ borderTop: `1px solid ${EXPORT_COLORS.rule}` }}
              >
                <dt style={{ color: EXPORT_COLORS.ink2 }}>Sisa Pelunasan</dt>
                <dd
                  className="nr-tabular tabular-nums font-semibold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {formatRupiah(faktur.remaining)}
                </dd>
              </div>
            </dl>

            <div
              className="rounded-md border p-3 text-sm space-y-1"
              style={{
                backgroundColor: EXPORT_COLORS.paper2,
                borderColor: EXPORT_COLORS.rule,
              }}
            >
              <p
                className="text-xs font-semibold uppercase tracking-wide"
                style={{ color: EXPORT_COLORS.muted }}
              >
                Rekening Pembayaran
              </p>
              <p className="font-medium" style={{ color: EXPORT_COLORS.ink }}>
                {faktur.bankAccount}
              </p>
            </div>
          </div>
        )}

        {/* ----------------------------------------------------------------- */}
        {/* TAB 2: SPK DAPUR (HEX/RGB eksplisit, font besar, TANPA harga!)    */}
        {/* ----------------------------------------------------------------- */}
        {activeTab === "spk" && (
          <div className="space-y-4">
            <div
              className="flex flex-wrap items-start justify-between gap-3 pb-3"
              style={{ borderBottom: `1px solid ${EXPORT_COLORS.rule}` }}
            >
              <div>
                <p
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: EXPORT_COLORS.muted }}
                >
                  Surat Perintah Kerja Dapur
                </p>
                <h2
                  className="font-display text-2xl font-bold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {spk.menuName}
                </h2>
                <p
                  className="mt-1 text-lg font-bold nr-tabular tabular-nums"
                  style={{ color: EXPORT_COLORS.accent }}
                >
                  {spk.quantity} box
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                  Nomor SPK
                </p>
                <p
                  className="font-mono text-base font-bold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {spk.orderId}
                </p>
              </div>
            </div>

            {/* Kotak Merah REVISI PENTING & JAM ANTAR */}
            <div
              className="rounded-md border-2 p-3.5 space-y-2"
              style={{
                backgroundColor: EXPORT_COLORS.dangerBg,
                borderColor: EXPORT_COLORS.dangerRule,
              }}
            >
              <div
                className="flex items-center gap-2"
                style={{ color: EXPORT_COLORS.dangerInk }}
              >
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h3 className="text-base font-extrabold tracking-tight uppercase">
                  REVISI PENTING &amp; JAM ANTAR
                </h3>
              </div>
              <ul
                className="space-y-1 text-base font-semibold"
                style={{ color: EXPORT_COLORS.ink }}
              >
                {spkDisplayHighlights.map((line, idx) => (
                  <li key={`${line}-${idx}`} className="flex items-start gap-2">
                    <span className="font-bold" style={{ color: EXPORT_COLORS.dangerInk }}>
                      !
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Bahan & Takaran Dapur (NOL harga) */}
            <div className="space-y-2">
              <h3 className="text-base font-bold" style={{ color: EXPORT_COLORS.ink }}>
                Takaran Bahan Dapur
              </h3>
              <ul
                className="text-base"
                style={{
                  borderTop: `1px solid ${EXPORT_COLORS.rule}`,
                  borderBottom: `1px solid ${EXPORT_COLORS.rule}`,
                }}
              >
                {spk.ingredients.map((ing, idx) => (
                  <li
                    key={`${ing.name}-${idx}`}
                    className="flex items-center justify-between gap-4 py-2"
                    style={{
                      borderTop: idx > 0 ? `1px solid ${EXPORT_COLORS.rule}` : undefined,
                    }}
                  >
                    <span className="font-medium" style={{ color: EXPORT_COLORS.ink }}>
                      {ing.name}
                    </span>
                    <span
                      className="nr-tabular tabular-nums font-bold whitespace-nowrap"
                      style={{ color: EXPORT_COLORS.ink }}
                    >
                      {ing.displayQty}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Checklist Proses Masak */}
            <div className="space-y-2">
              <h3 className="text-base font-bold" style={{ color: EXPORT_COLORS.ink }}>
                Checklist Proses Masak
              </h3>
              <ul className="space-y-1.5">
                {spk.checklist.map((stepText, idx) => {
                  const checked = checkedCookSteps.includes(idx);
                  return (
                    <li key={`${stepText}-${idx}`}>
                      <label
                        className="flex min-h-[44px] items-center gap-3 rounded-md border px-3 py-2 text-sm sm:text-base cursor-pointer"
                        style={{
                          backgroundColor: EXPORT_COLORS.paper2,
                          borderColor: EXPORT_COLORS.rule,
                          color: checked ? EXPORT_COLORS.muted : EXPORT_COLORS.ink,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCookStep(idx)}
                          className="h-5 w-5 shrink-0"
                          style={{ accentColor: EXPORT_COLORS.accent }}
                        />
                        <span className={checked ? "line-through" : "font-medium"}>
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

        {/* ----------------------------------------------------------------- */}
        {/* TAB 3: DAFTAR BELANJA PASAR (HEX/RGB eksplisit, per 5 lapak)      */}
        {/* ----------------------------------------------------------------- */}
        {activeTab === "belanja" && (
          <div className="space-y-4">
            <div
              className="flex flex-wrap items-start justify-between gap-3 pb-3"
              style={{ borderBottom: `1px solid ${EXPORT_COLORS.rule}` }}
            >
              <div>
                <p
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: EXPORT_COLORS.muted }}
                >
                  Daftar Belanja Pasar
                </p>
                <h2
                  className="font-display text-xl sm:text-2xl font-bold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {order.extraction.menuName.value} ({order.quantity ?? order.extraction.quantity.value} box)
                </h2>
                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                  Antar {formatDateId(order.extraction.deliveryDate.value)} ·{" "}
                  {order.extraction.deliveryTime.value}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                  Nomor Pesanan
                </p>
                <p
                  className="font-mono text-base font-bold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {order.orderId}
                </p>
              </div>
            </div>

            {/* Kelompok per Lapak Pasar */}
            <div className="space-y-3">
              {shoppingDoc.groups.map((group) => (
                <div
                  key={group.stall}
                  className="rounded-md border overflow-hidden"
                  style={{
                    backgroundColor: EXPORT_COLORS.paper2,
                    borderColor: EXPORT_COLORS.rule,
                  }}
                >
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    style={{
                      backgroundColor: EXPORT_COLORS.paper3,
                      borderBottom: `1px solid ${EXPORT_COLORS.rule}`,
                    }}
                  >
                    <h3 className="text-sm font-bold" style={{ color: EXPORT_COLORS.ink }}>
                      {group.label}
                    </h3>
                    <span
                      className="nr-tabular tabular-nums text-xs font-semibold"
                      style={{ color: EXPORT_COLORS.ink2 }}
                    >
                      Belanja lapak:{" "}
                      <strong style={{ color: EXPORT_COLORS.ink }}>
                        {formatRupiah(group.cashSubtotal)}
                      </strong>
                      {group.cashSubtotal !== group.subtotal
                        ? ` (Modal: ${formatRupiah(group.subtotal)})`
                        : ""}
                    </span>
                  </div>

                  <ul style={{ backgroundColor: EXPORT_COLORS.paper }}>
                    {group.items.map((item, idx) => (
                      <li
                        key={item.ingredientId}
                        className="px-3 py-2 space-y-1"
                        style={{
                          borderTop:
                            idx > 0 ? `1px solid ${EXPORT_COLORS.rule}` : undefined,
                        }}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="min-w-0">
                            <span
                              className={[
                                "text-sm font-semibold",
                                item.alreadyInStock ? "line-through" : "",
                              ].join(" ")}
                              style={{
                                color: item.alreadyInStock
                                  ? EXPORT_COLORS.muted
                                  : EXPORT_COLORS.ink,
                              }}
                            >
                              {item.name}
                            </span>{" "}
                            <span
                              className="nr-tabular tabular-nums text-sm font-medium"
                              style={{ color: EXPORT_COLORS.ink2 }}
                            >
                              ({item.displayQty})
                            </span>
                          </div>
                          <span
                            className={[
                              "nr-tabular tabular-nums text-sm font-bold",
                              item.alreadyInStock ? "line-through" : "",
                            ].join(" ")}
                            style={{
                              color: item.alreadyInStock
                                ? EXPORT_COLORS.muted
                                : EXPORT_COLORS.ink,
                            }}
                          >
                            {formatRupiah(item.subtotal)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span style={{ color: EXPORT_COLORS.ink2 }}>{item.sourceLabel}</span>
                          <label
                            className="inline-flex min-h-[44px] items-center gap-2 font-medium cursor-pointer"
                            style={{ color: EXPORT_COLORS.ink }}
                          >
                            <input
                              type="checkbox"
                              checked={item.alreadyInStock}
                              onChange={(e) =>
                                onToggleInStock(item.ingredientId, e.target.checked)
                              }
                              className="h-4 w-4"
                              style={{ accentColor: EXPORT_COLORS.accent }}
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
            <div
              className="grid grid-cols-1 gap-3 rounded-md border p-3.5 sm:grid-cols-2"
              style={{
                backgroundColor: EXPORT_COLORS.paper2,
                borderColor: EXPORT_COLORS.rule2,
              }}
            >
              <div>
                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                  Uang Belanja Pasar (dibawa ke pasar)
                </p>
                <p
                  className="nr-tabular tabular-nums text-xl font-bold"
                  style={{ color: EXPORT_COLORS.accent }}
                >
                  {formatRupiah(shoppingDoc.totalMarketCashNeeded)}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                  Modal Bahan (HPP: tidak berubah oleh stok rumah)
                </p>
                <p
                  className="nr-tabular tabular-nums text-xl font-bold"
                  style={{ color: EXPORT_COLORS.ink }}
                >
                  {formatRupiah(shoppingDoc.totalHppBahan)}
                </p>
              </div>
            </div>
          </div>
        )}
        </div>
      </DocumentExportCard>
    </div>
  );
}
