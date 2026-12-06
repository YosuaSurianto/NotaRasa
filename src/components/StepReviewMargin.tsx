"use client";

import { useMemo, type ReactNode } from "react";
import { NumericInput } from "@/components/NumericInput";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Lock,
  Quote,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  type DateValidationResult,
  type TimeValidationResult,
} from "@/lib/dateTimeParser";
import {
  MARKET_PRICES_JOGJA,
  PACKAGING_OPTIONS,
  formatDateId,
  formatDecimal,
  formatPercent,
  formatRupiah,
  isSameFamily,
  todayWibIso,
  type BeforeAfter,
  type OwnerPrice,
  type ReviewFlag,
} from "@/lib/reviewCalculator";
import {
  buildReceiptCandidates,
  matchReceiptIngredientId,
} from "@/lib/receiptMatcher";
import {
  loadMarketPrices,
  normalizeSpecialNote,
  type PackagingType,
  type PriceLayer,
  type QuotedField,
  type StoredAIExtraction,
  type StoredRecipe,
  type StoredShoppingLineItem,
} from "@/lib/storage";

export interface StepReviewMarginProps {
  extraction: StoredAIExtraction;
  recipes: readonly StoredRecipe[];
  selectedRecipe: StoredRecipe;
  beforeAfter: BeforeAfter;
  sellPricePerBox: number;
  targetMarginPct: number;
  overheadEnabled: boolean;
  overheadOptional: number;
  ownerPrices: Record<string, OwnerPrice>;
  ownerAddonCosts: Record<string, number>;
  confirmedKeys: string[];
  inStockIds: string[];
  unresolvedReviewFlags: ReviewFlag[];
  dateValidation: DateValidationResult;
  timeValidation: TimeValidationResult;
  canPublish: boolean;
  requiresPostEditCheck: boolean;
  postEditConfirmed: boolean;
  fallbackNotice: string | null;
  onUpdateExtraction: (updater: (prev: StoredAIExtraction) => StoredAIExtraction) => void;
  onSelectRecipe: (recipeId: string) => void;
  onQuantityChange: (quantity: number) => void;
  onPackagingChange: (packagingType: PackagingType) => void;
  onSellPriceChange: (sellPrice: number) => void;
  onTargetMarginChange: (targetPct: number) => void;
  onToggleOverhead: (enabled: boolean) => void;
  onOverheadAmountChange: (amount: number) => void;
  onIngredientPriceChange: (item: StoredShoppingLineItem, newPrice: number) => void;
  onToggleInStock: (ingredientId: string, inStock: boolean) => void;
  onToggleConfirmedKey: (key: string, checked: boolean) => void;
  onTogglePostEditConfirmed: (checked: boolean) => void;
  onBackToInput: () => void;
  onPublish: () => void;
}

const LAYER_META: Record<
  PriceLayer,
  { badge: string; className: string }
> = {
  PORTAL_RESMI: {
    badge: "Lapis 1 · Portal Resmi",
    className:
      "border-[var(--color-ok-rule)] bg-[var(--color-ok-bg)] text-[var(--color-ok-ink)]",
  },
  NOTA_UMKM: {
    badge: "Lapis 2 · Nota UMKM",
    className:
      "border-[var(--color-ok-rule)] bg-[var(--color-ok-bg)] text-[var(--color-ok-ink)]",
  },
  ESTIMASI: {
    badge: "Lapis 3 · Estimasi",
    className:
      "border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] text-[var(--color-warn-ink)]",
  },
};

function FieldQuoteAndReview<T>({
  fieldKey,
  field,
  confirmedKeys,
  onToggleConfirmedKey,
}: {
  fieldKey: string;
  field: QuotedField<T>;
  confirmedKeys: string[];
  onToggleConfirmedKey: (key: string, checked: boolean) => void;
}) {
  const fullKey = `field:${fieldKey}`;
  const isChecked = confirmedKeys.includes(fullKey);

  return (
    <div className="mt-1.5 space-y-1 text-xs">
      <p className="flex items-start gap-1.5 text-ink-2">
        <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
        <span>
          {field.sourceQuote.trim()
            ? `Kutipan WA: "${field.sourceQuote}"`
            : "Tidak disebut eksplisit di chat"}
        </span>
      </p>

      {field.needsReview && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/75 px-3 py-1.5 text-[var(--color-warn-ink)]">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
            <span>Perlu Dicek: {field.reviewReason ?? "Pastikan data sudah sesuai."}</span>
          </span>
          <label className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={isChecked}
              onChange={(e) => onToggleConfirmedKey(fullKey, e.target.checked)}
              className="h-4 w-4 accent-[var(--color-accent)]"
            />
            <span>Sudah cek</span>
          </label>
        </div>
      )}
    </div>
  );
}

function SectionHeading({
  stepTag,
  title,
  subtitle,
  rightSlot,
}: {
  stepTag: string;
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-rule pb-2.5">
      <div>
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">
          {stepTag}
        </span>
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        {subtitle && <p className="text-xs text-ink-2">{subtitle}</p>}
      </div>
      {rightSlot}
    </div>
  );
}

function MarginBadge({
  status,
  marginPct,
}: {
  status: "AMAN" | "PERINGATAN";
  marginPct: number;
}) {
  const isOk = status === "AMAN";
  return (
    <span
      className={[
        "inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold whitespace-nowrap nr-tabular tabular-nums",
        isOk
          ? "bg-[var(--color-ok-bg)] text-[var(--color-ok-ink)]"
          : "bg-[var(--color-danger-bg)] text-[var(--color-danger-ink)] border border-[var(--color-danger-rule)]",
      ].join(" ")}
    >
      {isOk ? (
        <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <TrendingDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>
        {formatPercent(marginPct)} · {isOk ? "Aman" : "Di bawah target"}
      </span>
    </span>
  );
}

export function StepReviewMargin({
  extraction,
  recipes,
  selectedRecipe,
  beforeAfter,
  sellPricePerBox,
  targetMarginPct,
  overheadEnabled,
  overheadOptional,
  ownerPrices,
  ownerAddonCosts,
  confirmedKeys,
  inStockIds,
  unresolvedReviewFlags,
  dateValidation,
  timeValidation,
  canPublish,
  requiresPostEditCheck,
  postEditConfirmed,
  fallbackNotice,
  onUpdateExtraction,
  onSelectRecipe,
  onQuantityChange,
  onPackagingChange,
  onSellPriceChange,
  onTargetMarginChange,
  onToggleOverhead,
  onOverheadAmountChange,
  onIngredientPriceChange,
  onToggleInStock,
  onToggleConfirmedKey,
  onTogglePostEditConfirmed,
  onBackToInput,
  onPublish,
}: StepReviewMarginProps) {
  const { before, after, deltaHpp, deltaGrossMarginPts } = beforeAfter;

  const todayShortLabel = useMemo(
    () => formatDateId(todayWibIso(new Date())).replace(/^[^,]+,\s*/, ""),
    [],
  );

  const isRecipeFlagged = extraction.matchedRecipeId === null;
  const isRecipeChecked = confirmedKeys.includes("recipe");
  const clampMarginBar = Math.max(0, Math.min(100, after.grossMarginPct));
  const clampTargetLine = Math.max(0, Math.min(100, targetMarginPct));
  const receiptCandidates = useMemo(() => {
    const prices =
      typeof window === "undefined"
        ? MARKET_PRICES_JOGJA
        : loadMarketPrices(MARKET_PRICES_JOGJA);
    return buildReceiptCandidates(selectedRecipe, prices);
  }, [selectedRecipe]);

  function handleToggleGateOrOcrKey(key: string, nextChecked: boolean) {
    if (nextChecked && key.startsWith("ocr:")) {
      const idx = Number.parseInt(key.slice(4), 10);
      const ocr = Number.isInteger(idx) ? extraction.ocrReceiptItems[idx] : undefined;
      if (ocr && !ocr.matchedIngredientId) {
        const autoMatchedId = matchReceiptIngredientId(ocr, receiptCandidates);
        if (autoMatchedId) {
          onUpdateExtraction((prev) => ({
            ...prev,
            ocrReceiptItems: prev.ocrReceiptItems.map((item, i) =>
              i === idx ? { ...item, matchedIngredientId: autoMatchedId } : item,
            ),
          }));
        }
      }
    }
    onToggleConfirmedKey(key, nextChecked);
  }

  return (
    <div className="space-y-7 pt-1">
      {/* Banner Mode Manual jika API gagal/timeout */}
      {fallbackNotice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/65 p-3.5 text-sm text-[var(--color-warn-ink)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
          <div>
            <p className="font-semibold">Mode isi manual aktif</p>
            <p className="text-ink">{fallbackNotice}</p>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* BAGIAN A: Hasil Ekstraksi, Visual Revision Diff & Kutipan WA          */}
      {/* ===================================================================== */}
      <section aria-label="Hasil baca pesanan dan revisi chat" className="space-y-4">
        <SectionHeading
          stepTag="Bagian A"
          title="Rincian Pesanan & Revisi Batal"
          subtitle="Setiap data disertai bukti kutipan chat WA. Item bertanda kuning wajib dicek."
        />

        {/* Visual Revision Diff (Merah Coret = Revisi Batal, Hijau = Aktif Dipakai) */}
        {(extraction.cancelledRevisions.length > 0 || before !== null) && (
          <div className="rounded-lg border border-rule bg-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-paper-2/60 px-4 py-2.5">
              <p className="text-xs font-bold uppercase tracking-wide text-ink">
                Jejak Revisi Chat WA ({extraction.cancelledRevisions.length} Revisi Batal)
              </p>
              <span className="text-xs text-ink-2">
                Merah coret = dibatalkan · Hijau = dipakai sekarang
              </span>
            </div>

            <div className="grid grid-cols-1 divide-y divide-rule md:grid-cols-2 md:divide-y-0 md:divide-x">
              {/* Kolom Kiri: Revisi Batal (Merah Coret) */}
              <div className="bg-[var(--color-danger-bg)]/55 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-danger-ink)]">
                  Revisi Batal
                </p>
                {extraction.cancelledRevisions.length > 0 ? (
                  <ul className="space-y-1.5 text-xs">
                    {extraction.cancelledRevisions.map((rev, idx) => (
                      <li key={`${rev.field}-${idx}`} className="space-y-0.5">
                        <div>
                          <span className="font-medium text-ink">{rev.field}:</span>{" "}
                          <span className="line-through font-semibold text-[var(--color-danger-ink)]">
                            {rev.oldValue}
                          </span>
                        </div>
                        {rev.sourceQuote && (
                          <p className="text-ink-2">&ldquo;{rev.sourceQuote}&rdquo;</p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-ink-2">
                    Sebelum revisi: {before?.quantity ?? extraction.quantity.value} box,{" "}
                    {PACKAGING_OPTIONS.BIASA.label}
                  </p>
                )}
              </div>

              {/* Kolom Kanan: Rincian Aktif (Hijau Daun) */}
              <div className="bg-[var(--color-ok-bg)]/55 p-3.5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-ok-ink)]">
                  Aktif Dipakai
                </p>
                <ul className="space-y-1 text-xs text-ink">
                  <li>
                    <span className="font-medium">Jumlah:</span>{" "}
                    <span className="font-bold text-[var(--color-ok-ink)]">
                      {extraction.quantity.value} box
                    </span>{" "}
                    {extraction.quantity.sourceQuote && (
                      <span className="text-ink-2">
                        (&ldquo;{extraction.quantity.sourceQuote}&rdquo;)
                      </span>
                    )}
                  </li>
                  <li>
                    <span className="font-medium">Kemasan:</span>{" "}
                    <span className="font-bold text-[var(--color-ok-ink)]">
                      {PACKAGING_OPTIONS[extraction.packagingType.value].label}
                    </span>
                    {extraction.packagingNote.value ? ` (${extraction.packagingNote.value})` : ""}
                  </li>
                  {extraction.addons.length > 0 && (
                    <li>
                      <span className="font-medium">Tambahan:</span>{" "}
                      <span className="font-bold text-[var(--color-ok-ink)]">
                        {extraction.addons.map((a) => a.name).join(", ")}
                      </span>
                    </li>
                  )}
                  <li>
                    <span className="font-medium">Jam kirim:</span>{" "}
                    <span className="font-bold text-[var(--color-ok-ink)]">
                      {extraction.deliveryTime.value || "-"}
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* Lembar Rincian Pesanan Terpadu (menggantikan 8 kartu terpisah) */}
        <div className="rounded-lg border border-rule bg-card divide-y divide-rule overflow-hidden">
          {/* Baris 1: Resep Acuan */}
          <div className="p-4">
            <label htmlFor="review-recipe-select" className="mb-1 block text-xs font-semibold text-ink">
              Resep acuan (sumber hitung Modal Bahan)
            </label>
            <select
              id="review-recipe-select"
              value={extraction.matchedRecipeId ?? ""}
              onChange={(e) => onSelectRecipe(e.target.value)}
              className="nr-input text-base"
            >
              <option value="">Pilih resep katering</option>
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} (patokan {r.basePortions} box · default {formatRupiah(r.defaultSellPrice)})
                </option>
              ))}
            </select>
            {isRecipeFlagged && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/75 px-3 py-1.5 text-xs text-[var(--color-warn-ink)]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                  <span>
                    Perlu Dicek: Menu belum cocok otomatis. Saat ini memakai resep{" "}
                    <strong>{selectedRecipe.name}</strong>.
                  </span>
                </span>
                <label className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRecipeChecked}
                    onChange={(e) => onToggleConfirmedKey("recipe", e.target.checked)}
                    className="h-4 w-4 accent-[var(--color-accent)]"
                  />
                  <span>Sudah sesuai</span>
                </label>
              </div>
            )}
          </div>

          {/* Baris 2: Nama Menu & Nama Pemesan */}
          <div className="grid grid-cols-1 divide-y divide-rule sm:grid-cols-2 sm:divide-y-0 sm:divide-x">
            <div className="p-4">
              <label htmlFor="review-menu-name" className="mb-1 block text-xs font-semibold text-ink">
                Nama menu di faktur &amp; SPK
              </label>
              <input
                id="review-menu-name"
                type="text"
                value={extraction.menuName.value}
                onChange={(e) =>
                  onUpdateExtraction((prev) => ({
                    ...prev,
                    menuName: { ...prev.menuName, value: e.target.value },
                  }))
                }
                placeholder="Nama menu pesanan"
                className="nr-input text-base"
              />
              <FieldQuoteAndReview
                fieldKey="menuName"
                field={extraction.menuName}
                confirmedKeys={confirmedKeys}
                onToggleConfirmedKey={onToggleConfirmedKey}
              />
            </div>

            <div className="p-4">
              <label htmlFor="review-customer" className="mb-1 block text-xs font-semibold text-ink">
                Nama pemesan
              </label>
              <input
                id="review-customer"
                type="text"
                value={extraction.customerName.value}
                onChange={(e) =>
                  onUpdateExtraction((prev) => ({
                    ...prev,
                    customerName: { ...prev.customerName, value: e.target.value },
                  }))
                }
                placeholder="Contoh: Bu Rina"
                className="nr-input text-base"
              />
              <FieldQuoteAndReview
                fieldKey="customerName"
                field={extraction.customerName}
                confirmedKeys={confirmedKeys}
                onToggleConfirmedKey={onToggleConfirmedKey}
              />
            </div>
          </div>

          {/* Baris 3: Jumlah Box & Harga Jual */}
          <div className="grid grid-cols-1 divide-y divide-rule sm:grid-cols-2 sm:divide-y-0 sm:divide-x">
            <div className="p-4">
              <label htmlFor="review-quantity" className="mb-1 block text-xs font-semibold text-ink">
                Jumlah pesanan (box)
              </label>
              <NumericInput
                id="review-quantity"
                min={1}
                step={1}
                value={extraction.quantity.value}
                onCommit={onQuantityChange}
                className="nr-input nr-tabular tabular-nums text-base font-semibold"
              />
              <FieldQuoteAndReview
                fieldKey="quantity"
                field={extraction.quantity}
                confirmedKeys={confirmedKeys}
                onToggleConfirmedKey={onToggleConfirmedKey}
              />
            </div>

            <div className="p-4">
              <label htmlFor="review-sell-price" className="mb-1 block text-xs font-semibold text-ink">
                Harga jual disepakati (Rp / box)
              </label>
              <NumericInput
                id="review-sell-price"
                min={0}
                step={500}
                value={sellPricePerBox}
                onCommit={onSellPriceChange}
                className="nr-input nr-tabular tabular-nums text-base font-semibold"
              />
              {sellPricePerBox < 1000 && (
                <p role="alert" className="mt-1 text-xs font-medium text-[var(--color-danger-ink)]">
                  Harga jual per box minimal Rp1.000 agar faktur dapat diterbitkan.
                </p>
              )}
              <FieldQuoteAndReview
                fieldKey="agreedUnitPrice"
                field={extraction.agreedUnitPrice}
                confirmedKeys={confirmedKeys}
                onToggleConfirmedKey={onToggleConfirmedKey}
              />
            </div>
          </div>

          {/* Baris 4: Tanggal Kirim & Jam Kirim */}
          <div className="grid grid-cols-1 divide-y divide-rule sm:grid-cols-2 sm:divide-y-0 sm:divide-x">
            <div className="p-4">
              <label htmlFor="review-delivery-date" className="mb-1 block text-xs font-semibold text-ink">
                Tanggal kirim
              </label>
              <input
                id="review-delivery-date"
                type="text"
                aria-invalid={!dateValidation.ok}
                value={extraction.deliveryDate.value}
                onChange={(e) =>
                  onUpdateExtraction((prev) => ({
                    ...prev,
                    deliveryDate: { ...prev.deliveryDate, value: e.target.value },
                  }))
                }
                onBlur={() => {
                  if (dateValidation.ok && extraction.deliveryDate.value !== dateValidation.iso) {
                    onUpdateExtraction((prev) => ({
                      ...prev,
                      deliveryDate: { ...prev.deliveryDate, value: dateValidation.iso },
                    }));
                  }
                }}
                placeholder="Contoh: 2026-12-06, besok, Sabtu, atau tgl 6"
                className="nr-input text-base"
              />
              {dateValidation.ok ? (
                <p className="mt-1 text-xs font-medium text-[var(--color-ok-ink)]">
                  Terbaca: {dateValidation.formatted} ({dateValidation.iso})
                </p>
              ) : (
                <p
                  role="alert"
                  className="mt-1 flex items-start gap-1.5 text-xs font-medium text-[var(--color-danger-ink)]"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{dateValidation.message}</span>
                </p>
              )}
              <FieldQuoteAndReview
                fieldKey="deliveryDate"
                field={extraction.deliveryDate}
                confirmedKeys={confirmedKeys}
                onToggleConfirmedKey={onToggleConfirmedKey}
              />
            </div>

            <div className="p-4">
              <label htmlFor="review-delivery-time" className="mb-1 block text-xs font-semibold text-ink">
                Jam kirim
              </label>
              <input
                id="review-delivery-time"
                type="text"
                aria-invalid={!timeValidation.ok}
                value={extraction.deliveryTime.value}
                onChange={(e) =>
                  onUpdateExtraction((prev) => ({
                    ...prev,
                    deliveryTime: { ...prev.deliveryTime, value: e.target.value },
                  }))
                }
                onBlur={() => {
                  if (timeValidation.ok && extraction.deliveryTime.value !== timeValidation.formatted) {
                    onUpdateExtraction((prev) => ({
                      ...prev,
                      deliveryTime: { ...prev.deliveryTime, value: timeValidation.formatted },
                    }));
                  }
                }}
                placeholder="Contoh: 09.00 WIB atau jam 9 isuk"
                className="nr-input text-base"
              />
              {timeValidation.ok ? (
                <p className="mt-1 text-xs font-medium text-[var(--color-ok-ink)]">
                  Terbaca: {timeValidation.formatted}
                </p>
              ) : (
                <p
                  role="alert"
                  className="mt-1 flex items-start gap-1.5 text-xs font-medium text-[var(--color-danger-ink)]"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{timeValidation.message}</span>
                </p>
              )}
              <FieldQuoteAndReview
                fieldKey="deliveryTime"
                field={extraction.deliveryTime}
                confirmedKeys={confirmedKeys}
                onToggleConfirmedKey={onToggleConfirmedKey}
              />
            </div>
          </div>

          {/* Baris 5: Kemasan & Catatan Kemasan */}
          <div className="p-4 space-y-3">
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-ink">
                Kemasan pesanan
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(["BIASA", "PREMIUM"] as const).map((pkgType) => {
                  const active = extraction.packagingType.value === pkgType;
                  return (
                    <button
                      key={pkgType}
                      type="button"
                      onClick={() => onPackagingChange(pkgType)}
                      className={[
                        "min-h-[44px] sm:min-h-[42px] rounded-md border px-3 text-sm font-medium text-left tabular-nums transition-colors duration-150",
                        active
                          ? "border-accent bg-[var(--color-accent-soft)] text-accent font-semibold"
                          : "border-rule bg-paper/60 text-ink-2 hover:bg-paper-2 hover:text-ink",
                      ].join(" ")}
                    >
                      {PACKAGING_OPTIONS[pkgType].label} ({pkgType === "BIASA" ? "Rp500/pcs" : "Rp1.500/pcs · Estimasi"})
                    </button>
                  );
                })}
              </div>
              <FieldQuoteAndReview
                fieldKey="packagingType"
                field={extraction.packagingType}
                confirmedKeys={confirmedKeys}
                onToggleConfirmedKey={onToggleConfirmedKey}
              />
            </div>

            <div className="border-t border-dashed border-rule pt-3">
              <label htmlFor="review-packaging-note" className="mb-1 block text-xs font-semibold text-ink">
                Catatan kemasan (opsional)
              </label>
              <input
                id="review-packaging-note"
                type="text"
                value={extraction.packagingNote.value}
                onChange={(e) =>
                  onUpdateExtraction((prev) => ({
                    ...prev,
                    packagingNote: {
                      ...prev.packagingNote,
                      value: e.target.value,
                      needsReview: false,
                    },
                  }))
                }
                placeholder="Contoh: Dus kraft tanpa stiker"
                className="nr-input text-base"
              />
              <FieldQuoteAndReview
                fieldKey="packagingNote"
                field={extraction.packagingNote}
                confirmedKeys={confirmedKeys}
                onToggleConfirmedKey={onToggleConfirmedKey}
              />
            </div>
          </div>
        </div>

        {/* Catatan Khusus & Tambahan */}
        {(extraction.specialNotes.length > 0 || extraction.addons.length > 0) && (
          <div className="rounded-lg border border-rule bg-card p-4 text-xs space-y-2.5">
            {extraction.addons.length > 0 && (
              <p className="text-ink">
                <span className="font-semibold">Tambahan terdeteksi:</span>{" "}
                {extraction.addons
                  .map((a) => `${a.name} ("${a.sourceQuote || "tanpa kutipan"}")`)
                  .join(", ")}
              </p>
            )}
            {extraction.specialNotes.length > 0 && (
              <div className="space-y-2 text-ink">
                <p className="font-semibold">Catatan dapur:</p>
                <ul className="space-y-1.5">
                  {extraction.specialNotes.map((rawNote, idx) => {
                    const note = normalizeSpecialNote(rawNote);
                    const noteKey = `note:${idx}`;
                    const checked = confirmedKeys.includes(noteKey);
                    return (
                      <li key={noteKey} className="space-y-1.5">
                        <p>
                          <span>{note.text || "-"}</span>
                          {note.sourceQuote.trim() && (
                            <span className="text-ink-2">
                              {" "}
                              (Kutipan WA: &ldquo;{note.sourceQuote}&rdquo;)
                            </span>
                          )}
                        </p>
                        {note.needsReview && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/75 px-3 py-1.5 text-[var(--color-warn-ink)]">
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                              <span>
                                Perlu Dicek:{" "}
                                {note.reviewReason ?? "Pastikan maksud catatan dapur ini."}
                              </span>
                            </span>
                            <label className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-2 font-semibold cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => onToggleConfirmedKey(noteKey, e.target.checked)}
                                className="h-4 w-4 accent-[var(--color-accent)]"
                              />
                              <span>Sudah cek</span>
                            </label>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Item Nota Buram / OCR Foto Nota */}
        {extraction.ocrReceiptItems.length > 0 && (
          <div className="rounded-lg border border-rule bg-card overflow-hidden">
            <div className="border-b border-rule bg-paper-2/60 px-4 py-2.5 space-y-0.5">
              <p className="text-xs font-bold uppercase tracking-wide text-ink">
                Bacaan Foto Nota Supplier ({extraction.ocrReceiptItems.length} item)
              </p>
              <p className="text-xs text-ink-2">
                Cocokkan bahan lalu centang untuk memakai harga nota ke Modal Bahan (Lapis 2).
              </p>
            </div>
            <ul className="divide-y divide-dashed divide-rule px-4 text-sm">
              {extraction.ocrReceiptItems.map((ocr, idx) => {
                const needsCheck = ocr.isBlurry || ocr.confidence === "LOW";
                const ocrKey = `ocr:${idx}`;
                const checked = confirmedKeys.includes(ocrKey);
                const selectedIngredientId =
                  ocr.matchedIngredientId ??
                  matchReceiptIngredientId(ocr, receiptCandidates) ??
                  "";
                const selectedCandidate = receiptCandidates.find(
                  (c) => c.ingredientId === selectedIngredientId,
                );
                const unitCompatible = selectedCandidate
                  ? isSameFamily(ocr.unit, selectedCandidate.unit)
                  : true;
                return (
                  <li key={ocrKey} className="space-y-2 py-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-ink">
                          {ocr.rawName}:{" "}
                          <span className="nr-tabular tabular-nums font-semibold">
                            {formatRupiah(ocr.unitPrice)}/{ocr.unit}
                          </span>
                        </p>
                        {needsCheck ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] px-2 py-0.5 text-xs font-medium text-[var(--color-warn-ink)]">
                            <AlertTriangle className="h-3 w-3 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                            Tulisan nota buram / ragu · Perlu Dicek
                          </span>
                        ) : (
                          <span className="text-xs text-[var(--color-ok-ink)] font-medium">
                            Terbaca jelas (Lapis 2 · Nota UMKM)
                          </span>
                        )}
                      </div>

                      <label className="inline-flex min-h-[44px] items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => handleToggleGateOrOcrKey(ocrKey, e.target.checked)}
                          className="h-4 w-4 accent-[var(--color-accent)]"
                        />
                        <span>
                          {needsCheck ? "Konfirmasi harga nota ini" : "Pakai harga nota ini (Lapis 2)"}
                        </span>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <label htmlFor={`ocr-match-${idx}`} className="text-ink-2 shrink-0">
                        Terapkan ke bahan:
                      </label>
                      <select
                        id={`ocr-match-${idx}`}
                        aria-label={`Cocokkan bahan untuk ${ocr.rawName}`}
                        value={selectedIngredientId}
                        onChange={(e) => {
                          const nextId = e.target.value || undefined;
                          onUpdateExtraction((prev) => ({
                            ...prev,
                            ocrReceiptItems: prev.ocrReceiptItems.map((item, i) =>
                              i === idx ? { ...item, matchedIngredientId: nextId } : item,
                            ),
                          }));
                        }}
                        className="nr-input py-1.5 text-base sm:max-w-xs"
                      >
                        <option value="">-- Tidak dihubungkan ke bahan resep --</option>
                        {receiptCandidates.map((cand) => (
                          <option key={cand.ingredientId} value={cand.ingredientId}>
                            {cand.name} ({cand.unit})
                            {cand.inActiveRecipe ? " · di resep" : ""}
                          </option>
                        ))}
                      </select>
                      {selectedCandidate && !unitCompatible && (
                        <span className="text-[var(--color-danger-ink)] font-medium">
                          Satuan nota ({ocr.unit}) beda keluarga dengan {selectedCandidate.unit}.
                        </span>
                      )}
                      {selectedCandidate && unitCompatible && !selectedCandidate.inActiveRecipe && (
                        <span className="text-ink-2">
                          Tidak dipakai di resep aktif saat ini.
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* BAGIAN B: Before vs After, Garis Target Margin, Overhead, Tabel 3 Lapis */}
      {/* ===================================================================== */}
      <section aria-label="Hitung Modal Bahan dan Margin" className="space-y-5">
        <SectionHeading
          stepTag="Bagian B"
          title="Modal Bahan (HPP) 3 Lapis & Margin"
          subtitle="Ubah angka apa saja: hitung ulang langsung 0 ms di browser tanpa AI."
        />

        {/* Perbandingan Before vs After dalam satu strip terpadu */}
        {before !== null && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 divide-y divide-rule rounded-lg border border-rule bg-card overflow-hidden sm:grid-cols-2 sm:divide-y-0 sm:divide-x">
              <div className="p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    Sebelum Revisi
                  </span>
                  <MarginBadge status={before.marginStatus} marginPct={before.grossMarginPct} />
                </div>
                <p className="nr-tabular tabular-nums text-xl font-bold text-ink">
                  {formatRupiah(before.totalHppBahan)}
                </p>
                <p className="nr-tabular tabular-nums text-xs text-ink-2">
                  {formatRupiah(before.hppPerBox)}/box · {before.quantity} box (
                  {before.packagingType === "PREMIUM" ? "kemasan premium" : "kemasan biasa"},{" "}
                  {extraction.beforeRevisionBaseline?.hadAddons ? "dengan tambahan" : "tanpa tambahan"})
                </p>
              </div>

              <div
                className={[
                  "p-4 space-y-1.5",
                  after.marginStatus === "PERINGATAN"
                    ? "bg-[var(--color-danger-bg)]/45"
                    : "bg-[var(--color-ok-bg)]/45",
                ].join(" ")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink">
                    Sesudah Revisi (Aktif)
                  </span>
                  <MarginBadge status={after.marginStatus} marginPct={after.grossMarginPct} />
                </div>
                <p
                  key={`after-hpp-${after.totalHppBahan}`}
                  className="nr-tabular tabular-nums text-xl font-bold text-ink animate-num-flash inline-block px-1 -ml-1"
                >
                  {formatRupiah(after.totalHppBahan)}
                </p>
                <p className="nr-tabular tabular-nums text-xs text-ink-2">
                  {formatRupiah(after.hppPerBox)}/box · selisih{" "}
                  <strong className="text-ink">
                    {deltaHpp >= 0 ? `+${formatRupiah(deltaHpp)}` : formatRupiah(deltaHpp)}
                  </strong>{" "}
                  ({deltaGrossMarginPts >= 0 ? "+" : ""}
                  {formatDecimal(deltaGrossMarginPts, 1)} poin margin)
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Banner Peringatan Margin & Saran Harga Jual (selalu tampil saat margin di bawah target, dengan atau tanpa revisi) */}
        {after.marginStatus === "PERINGATAN" &&
          after.recommendedSellPricePerBox > after.sellPricePerBox && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-danger-rule)] bg-[var(--color-danger-bg)] p-3.5 text-sm">
              <div className="text-[var(--color-danger-ink)]">
                <p className="font-semibold tabular-nums">
                  Margin kotor ({formatPercent(after.grossMarginPct)}) di bawah target{" "}
                  {formatDecimal(targetMarginPct, 0)}%
                </p>
                <p className="text-xs text-ink">
                  Saran harga jual agar margin kembali aman:{" "}
                  <strong className="nr-tabular tabular-nums">
                    {formatRupiah(after.recommendedSellPricePerBox)}/box
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSellPriceChange(after.recommendedSellPricePerBox)}
                className="min-h-[44px] sm:min-h-[40px] rounded-md border border-[var(--color-danger-rule)] bg-card px-3.5 text-xs font-semibold tabular-nums text-[var(--color-danger-ink)] whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
              >
                Pakai {formatRupiah(after.recommendedSellPricePerBox)}/box
              </button>
            </div>
          )}

        {/* Garis Target Margin & Margin Aktual + Toggle Overhead/Ongkir */}
        <div className="grid grid-cols-1 divide-y divide-rule rounded-lg border border-rule bg-card md:grid-cols-2 md:divide-y-0 md:divide-x overflow-hidden">
          <div className="p-4 space-y-3">
            {/* 1. Target Margin (Slider sentuh nyaman >= 44px + angka) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="target-margin-input" className="text-xs font-semibold text-ink">
                  Target Margin Kotor (%)
                </label>
                <span className="nr-tabular tabular-nums text-xs font-semibold text-accent">
                  Target: {formatDecimal(targetMarginPct, 0)}%
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex min-h-[44px] flex-1 items-center">
                  <input
                    type="range"
                    aria-label="Geser target margin kotor"
                    min={10}
                    max={85}
                    step={1}
                    value={targetMarginPct}
                    onChange={(e) => onTargetMarginChange(Number(e.target.value))}
                    className="nr-range"
                  />
                </div>
                <input
                  id="target-margin-input"
                  type="number"
                  min={5}
                  max={95}
                  step={1}
                  value={targetMarginPct}
                  onChange={(e) => {
                    const parsed = Number.parseFloat(e.target.value);
                    if (Number.isFinite(parsed)) {
                      onTargetMarginChange(Math.min(95, Math.max(5, parsed)));
                    }
                  }}
                  className="nr-input nr-tabular tabular-nums w-24 text-base font-semibold"
                />
              </div>
            </div>

            {/* 2. Margin Aktual Saat Ini */}
            <div className="rounded-md border border-rule bg-paper/65 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink-2">Margin Aktual Saat Ini</span>
                <span
                  className={[
                    "nr-tabular tabular-nums font-bold",
                    after.marginStatus === "PERINGATAN"
                      ? "text-[var(--color-danger-ink)]"
                      : "text-[var(--color-ok-ink)]",
                  ].join(" ")}
                >
                  {formatPercent(after.grossMarginPct)} ·{" "}
                  {after.marginStatus === "AMAN" ? "Aman" : "Di bawah target"}
                </span>
              </div>
              <div className="relative h-2 w-full rounded-full bg-paper-3 overflow-visible">
                <div
                  className={[
                    "h-full rounded-full transition-[width] duration-150",
                    after.marginStatus === "PERINGATAN"
                      ? "bg-[var(--color-danger-ink)]"
                      : "bg-[var(--color-ok)]",
                  ].join(" ")}
                  style={{ width: `${clampMarginBar}%` }}
                />
                <div
                  title={`Batas target ${targetMarginPct}%`}
                  className="absolute -top-1 bottom-[-4px] w-0.5 bg-ink"
                  style={{ left: `${clampTargetLine}%` }}
                />
              </div>
            </div>
          </div>

          {/* Toggle Overhead / Ongkir Opsional */}
          <div className="p-4 space-y-2">
            <label className="inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={overheadEnabled}
                onChange={(e) => onToggleOverhead(e.target.checked)}
                className="h-4 w-4 accent-[var(--color-accent)]"
              />
              <span>Tambah Overhead / Ongkir (Estimasi Laba Bersih)</span>
            </label>

            {overheadEnabled ? (
              <div className="space-y-1.5">
                <NumericInput
                  ariaLabel="Nominal overhead atau ongkir dalam rupiah"
                  min={0}
                  step={5000}
                  value={overheadOptional}
                  onCommit={onOverheadAmountChange}
                  placeholder="Contoh: 200000"
                  className="nr-input nr-tabular tabular-nums text-base"
                />
                <p className="nr-tabular tabular-nums text-xs text-ink-2">
                  Estimasi Laba Bersih:{" "}
                  <strong className="text-ink">
                    {formatRupiah(after.netProfit)} ({formatPercent(after.netMarginPct)})
                  </strong>{" "}
                  · Modal Bahan tetap {formatRupiah(after.totalHppBahan)}
                </p>
              </div>
            ) : (
              <p className="text-xs text-ink-2 leading-relaxed">
                Aktifkan bila ingin memasukkan ongkir, tenaga bantu, atau listrik ke{" "}
                <span className="font-medium text-ink">Estimasi Laba Bersih</span>.
              </p>
            )}
          </div>
        </div>

        {/* Tabel Ledger Modal Bahan 3 Lapis + Sumber & Tanggal (Audit U-11) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink">
              Rincian Bahan &amp; Sumber Harga ({after.shoppingItems.length} item)
            </h3>
            <span className="text-xs text-ink-2">
              Acuan utama: Pasar Beringharjo, Prawirotaman, &amp; PIHPS BI (2 Des 2026)
            </span>
          </div>

          <div className="rounded-lg border border-rule bg-card overflow-hidden">
            {/* Header Kolom Ledger Desktop */}
            <div
              aria-hidden="true"
              className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_136px_104px] items-center gap-4 border-b border-rule bg-paper-2/65 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-2"
            >
              <span>Bahan &amp; Sumber Harga</span>
              <span>Harga Satuan</span>
              <span className="text-right">Subtotal</span>
            </div>

            <div className="divide-y divide-dashed divide-rule">
              {after.shoppingItems.map((item) => {
                const isYellow = item.needsConfirmation;
                const isItemConfirmed = confirmedKeys.includes(`item:${item.ingredientId}`);
                const hasOwnerEdit =
                  Object.hasOwn(ownerPrices, item.ingredientId) ||
                  Object.hasOwn(ownerAddonCosts, item.ingredientId);
                const layerMeta = LAYER_META[item.priceLayer];

                return (
                  <div
                    key={item.ingredientId}
                    className={[
                      "px-4 py-3 transition-colors duration-150",
                      isYellow ? "bg-[var(--color-warn-bg)]/45" : "bg-card",
                    ].join(" ")}
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_136px_104px] sm:items-center sm:gap-4">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-ink">{item.name}</span>
                          <span className="nr-tabular tabular-nums rounded bg-paper-2 px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                            {item.displayQty}
                          </span>
                          <span
                            className={[
                              "inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                              layerMeta.className,
                            ].join(" ")}
                          >
                            {layerMeta.badge}
                          </span>
                        </div>

                        {/* U-11: Setiap baris menampilkan sumber harga & tanggal */}
                        <p className="text-xs text-ink-2">
                          Sumber:{" "}
                          <strong className="font-medium text-ink">
                            {hasOwnerEdit && !/\d{4}/.test(item.sourceLabel)
                              ? `${item.sourceLabel} (${todayShortLabel})`
                              : item.sourceLabel}
                          </strong>
                          {hasOwnerEdit ? " · Diedit langsung" : ""}
                        </p>
                      </div>

                      <div className="flex items-end justify-between gap-3 sm:contents">
                        <div className="w-36 sm:w-full">
                          <label
                            htmlFor={`price-${item.ingredientId}`}
                            className="block text-[11px] text-ink-2 mb-0.5"
                          >
                            Rp / {item.priceUnit}
                          </label>
                          <NumericInput
                            id={`price-${item.ingredientId}`}
                            min={1}
                            step={1}
                            value={item.unitPrice}
                            onCommit={(nextPrice) => onIngredientPriceChange(item, nextPrice)}
                            className="nr-input nr-tabular tabular-nums min-h-[44px] sm:min-h-[40px] py-1.5 text-base sm:text-sm font-medium"
                          />
                        </div>

                        <div className="text-right">
                          <span className="block text-[11px] text-ink-2 sm:hidden">Subtotal</span>
                          <span className="nr-tabular tabular-nums text-sm font-bold text-ink">
                            {formatRupiah(item.subtotal)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Baris aksi: Sudah Ada di Rumah + Konfirmasi Item Kuning */}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1.5 text-xs">
                      <label className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-2 text-ink-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={inStockIds.includes(item.ingredientId)}
                          onChange={(e) =>
                            onToggleInStock(item.ingredientId, e.target.checked)
                          }
                          className="h-4 w-4 accent-[var(--color-accent)]"
                        />
                        <span>
                          Sudah Ada di Rumah{" "}
                          <span className="text-muted">(mengurangi Uang Belanja Pasar saja)</span>
                        </span>
                      </label>

                      {(item.priceLayer === "ESTIMASI" ||
                        item.needsConfirmation ||
                        confirmedKeys.includes(`item:${item.ingredientId}`)) && (
                        <label className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-2 font-semibold text-[var(--color-warn-ink)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isItemConfirmed}
                            onChange={(e) =>
                              onToggleConfirmedKey(`item:${item.ingredientId}`, e.target.checked)
                            }
                            className="h-4 w-4 accent-[var(--color-accent)]"
                          />
                          <span>Konfirmasi harga estimasi</span>
                        </label>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Ringkasan Total menyatu di bawah ledger */}
            <div className="grid grid-cols-1 gap-2 border-t border-rule bg-paper-2/55 px-4 py-3 sm:grid-cols-2">
              <div>
                <span className="text-xs text-ink-2">Total Modal Bahan (HPP)</span>
                <p className="nr-tabular tabular-nums text-lg font-bold text-ink">
                  {formatRupiah(after.totalHppBahan)}{" "}
                  <span className="text-xs font-normal text-ink-2">
                    ({formatRupiah(after.hppPerBox)}/box)
                  </span>
                </p>
              </div>
              <div className="sm:text-right">
                <span className="text-xs text-ink-2">Uang Belanja Pasar (di luar stok rumah)</span>
                <p className="nr-tabular tabular-nums text-lg font-bold text-accent">
                  {formatRupiah(after.totalMarketCashNeeded)}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* GERBANG KONFIRMASI MANUSIA & TOMBOL TERBITKAN 3 DOKUMEN               */}
      {/* ===================================================================== */}
      <section
        id="gerbang-konfirmasi"
        aria-label="Gerbang konfirmasi pemilik"
        className="space-y-3 border-t border-rule pt-4"
      >
        {(!dateValidation.ok || !timeValidation.ok) && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-[var(--color-danger-rule)] bg-[var(--color-danger-bg)] p-3.5 text-sm text-[var(--color-danger-ink)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Jadwal kirim belum valid: dokumen belum dapat terbit</p>
              {!dateValidation.ok && <p className="text-xs text-ink">{dateValidation.message}</p>}
              {!timeValidation.ok && <p className="text-xs text-ink">{timeValidation.message}</p>}
            </div>
          </div>
        )}

        {unresolvedReviewFlags.length > 0 ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/60 p-3.5 text-sm text-[var(--color-warn-ink)]"
          >
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold">
                Tombol terbit masih terkunci ({unresolvedReviewFlags.length} item Perlu Dicek)
              </p>
              <p className="text-xs text-ink">
                Centang semua item bertanda kuning berikut sebelum menerbitkan 3 dokumen:
              </p>
              <ul className="space-y-1.5 text-xs text-ink">
                {unresolvedReviewFlags.map((flag) => (
                  <li
                    key={flag.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-warn-rule)] bg-card px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <strong>{flag.label}</strong>: {flag.reason}
                    </div>
                    {flag.blocking ? (
                      <span className="inline-flex shrink-0 items-center rounded bg-[var(--color-danger-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--color-danger-ink)] border border-[var(--color-danger-rule)]">
                        Perbaiki di form atas
                      </span>
                    ) : (
                      <label className="inline-flex min-h-[44px] sm:min-h-[38px] shrink-0 items-center gap-2 rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] px-3 font-semibold text-[var(--color-warn-ink)] cursor-pointer transition-colors duration-150 hover:bg-[var(--color-warn-bg)]/80">
                        <input
                          type="checkbox"
                          checked={confirmedKeys.includes(flag.key)}
                          onChange={(e) => handleToggleGateOrOcrKey(flag.key, e.target.checked)}
                          className="h-4 w-4 accent-[var(--color-accent)]"
                        />
                        <span>Sudah dicek</span>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : requiresPostEditCheck && !postEditConfirmed ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/60 p-3.5 text-sm text-[var(--color-warn-ink)]">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
            <div className="space-y-1.5">
              <p className="font-semibold">
                Angka baru saja diubah: konfirmasi ulang sebelum dokumen terbit
              </p>
              <label className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-2 font-semibold text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={postEditConfirmed}
                  onChange={(e) => onTogglePostEditConfirmed(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                <span>Saya sudah cek angka Modal Bahan &amp; harga jual terbaru</span>
              </label>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 rounded-lg border border-[var(--color-ok-rule)] bg-[var(--color-ok-bg)] p-3.5 text-sm font-medium text-[var(--color-ok-ink)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Semua rincian &amp; item estimasi sudah dikonfirmasi pemilik. Siap
              menerbitkan 3 dokumen sekaligus.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={onBackToInput}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-rule bg-card px-4 text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Kembali ke input</span>
          </button>

          <button
            type="button"
            disabled={!canPublish}
            onClick={onPublish}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2 text-center text-sm font-semibold text-accent-ink transition-colors sm:w-auto duration-150 hover:bg-[var(--color-accent-hover)] disabled:opacity-55 disabled:cursor-not-allowed"
          >
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Saya Sudah Cek &amp; Setuju → Terbitkan 3 Dokumen</span>
          </button>
        </div>
      </section>
    </div>
  );
}
