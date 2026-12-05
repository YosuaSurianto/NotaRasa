"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Calendar,
  PlusCircle,
  ShoppingBasket,
  Trash2,
} from "lucide-react";
import { DocumentExportCard, EXPORT_COLORS } from "@/components/DocumentExportCard";
import { DEMO_INPUT_PRESETS } from "@/lib/ai/cache";
import {
  DEFAULT_RECIPES,
  MARKET_PRICES_JOGJA,
  aggregateShopping,
  buildApprovedOrder,
  calculateOrder,
  canBatch,
  formatDateId,
  formatRupiah,
  shoppingToWhatsApp,
  waLink,
  type AggregatedShoppingLine,
} from "@/lib/reviewCalculator";
import {
  deleteOrder,
  generateNextOrderId,
  loadMarketPrices,
  loadOrders,
  loadRecipes,
  updateOrderStatus,
  upsertOrder,
  type OrderStatus,
  type StoredApprovedOrder,
  type StoredMarketPrice,
} from "@/lib/storage";

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

const ORDER_STATUS_LABEL: Readonly<Record<OrderStatus, string>> = {
  MENUNGGU_DP: "Menunggu DP",
  SIAP_MASAK: "Siap Masak",
  SELESAI: "Selesai",
};

export function BelanjaWorkspace() {
  const isClient = useIsClient();
  return <BelanjaWorkspaceInner key={isClient ? "client" : "ssr"} isClient={isClient} />;
}

function BelanjaWorkspaceInner({ isClient }: { isClient: boolean }) {
  const [orders, setOrders] = useState<StoredApprovedOrder[]>(() =>
    isClient ? loadOrders() : [],
  );
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);

  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedOrderIds.includes(o.orderId)),
    [orders, selectedOrderIds],
  );

  const batchCheck = useMemo(() => canBatch(selectedOrders), [selectedOrders]);

  const aggregated = useMemo(() => {
    if (!batchCheck.ok) {
      return null;
    }
    return aggregateShopping(selectedOrders);
  }, [batchCheck.ok, selectedOrders]);

  const uniqueDates = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of orders) {
      const d = o.extraction.deliveryDate.value.trim();
      if (!d) continue;
      counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [orders]);

  const waText = useMemo(() => {
    if (!aggregated) return "";
    return shoppingToWhatsApp(
      aggregated,
      `REKAP BELANJA GABUNGAN (${formatDateId(aggregated.deliveryDate)})`,
    );
  }, [aggregated]);

  const waHref = useMemo(() => waLink(waText), [waText]);

  function toggleSelectedOrder(orderId: string, checked: boolean) {
    setSelectedOrderIds((prev) =>
      checked
        ? prev.includes(orderId)
          ? prev
          : [...prev, orderId]
        : prev.filter((id) => id !== orderId),
    );
  }

  function selectAllByDate(dateIso: string) {
    const matching = orders
      .filter((o) => o.extraction.deliveryDate.value.trim() === dateIso)
      .map((o) => o.orderId);
    setSelectedOrderIds(matching);
  }

  function handleStatusChange(orderId: string, status: OrderStatus) {
    const { orders: nextOrders } = updateOrderStatus(orderId, status);
    setOrders(nextOrders);
  }

  function handleDeleteOrder(orderId: string) {
    const { orders: nextOrders } = deleteOrder(orderId);
    setOrders(nextOrders);
    setSelectedOrderIds((prev) => prev.filter((id) => id !== orderId));
  }

  function handleSeedSampleBatch() {
    const recipes = loadRecipes(DEFAULT_RECIPES);
    const pricesList: StoredMarketPrice[] = loadMarketPrices(MARKET_PRICES_JOGJA);
    const priceMap = new Map<string, StoredMarketPrice>(
      pricesList.map((p) => [p.ingredientId, p]),
    );

    const ayamRecipe = recipes[0] ?? DEFAULT_RECIPES[0];
    const nasiKuningRecipe =
      recipes.find((r) => r.id === "nasi-kuning-tumpeng-mini") ??
      recipes[1] ??
      DEFAULT_RECIPES[1];

    const baseEx = DEMO_INPUT_PRESETS[0].extraction;
    const sharedDate = "2026-12-12";

    const calc1 = calculateOrder({
      recipe: ayamRecipe,
      quantity: 50,
      packagingType: "PREMIUM",
      addons: baseEx.addons,
      sellPricePerBox: 18000,
      overheadOptional: 0,
      prices: priceMap,
    });
    const orderId1 = generateNextOrderId(new Date(), orders);
    const order1 = buildApprovedOrder({
      orderId: orderId1,
      createdAt: new Date().toISOString(),
      extraction: {
        ...baseEx,
        deliveryDate: { ...baseEx.deliveryDate, value: sharedDate, needsReview: false },
      },
      calc: calc1,
    });

    const ex2 = {
      ...baseEx,
      customerName: { value: "Bu Dewi", sourceQuote: "Bu Dewi", needsReview: false },
      matchedRecipeId: nasiKuningRecipe.id,
      menuName: {
        value: nasiKuningRecipe.name,
        sourceQuote: nasiKuningRecipe.name,
        needsReview: false,
      },
      quantity: { value: 50, sourceQuote: "50 box", needsReview: false },
      deliveryDate: { value: sharedDate, sourceQuote: sharedDate, needsReview: false },
      deliveryTime: { value: "09.00 WIB", sourceQuote: "09.00 WIB", needsReview: false },
      packagingType: { value: "BIASA" as const, sourceQuote: "box biasa", needsReview: false },
      packagingNote: { value: "", sourceQuote: "", needsReview: false },
      agreedUnitPrice: { value: 20000, sourceQuote: "Rp20.000", needsReview: false },
      addons: [],
      specialNotes: [],
      cancelledRevisions: [],
    };
    const calc2 = calculateOrder({
      recipe: nasiKuningRecipe,
      quantity: 50,
      packagingType: "BIASA",
      addons: [],
      sellPricePerBox: 20000,
      overheadOptional: 0,
      prices: priceMap,
    });
    const orderId2 = generateNextOrderId(new Date(), [order1, ...orders]);
    const order2 = buildApprovedOrder({
      orderId: orderId2,
      createdAt: new Date().toISOString(),
      extraction: ex2,
      calc: calc2,
    });

    upsertOrder(order1);
    const { orders: finalOrders } = upsertOrder(order2);
    setOrders(finalOrders);
    setSelectedOrderIds([order1.orderId, order2.orderId]);
  }

  return (
    <div className="space-y-6">
      {/* Header Halaman Belanja Gabungan */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-ink">
            Rekap Belanja Gabungan
          </h1>
          <p className="mt-1 text-base text-ink-2 max-w-[60ch]">
            Centang 2 atau lebih pesanan dengan tanggal kirim sama untuk menggabungkan
            seluruh takaran bahan per lapak pasar tanpa duplikat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSeedSampleBatch}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-rule bg-card px-3.5 text-xs sm:text-sm font-medium text-ink whitespace-nowrap shadow-sm transition-all hover:bg-paper-2 active:scale-[0.97]"
          >
            <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Muat 2 Contoh Pesanan Tanggal Sama</span>
          </button>
          <Link
            href="/pesan"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap shadow-sm transition-all hover:bg-[var(--color-accent-hover)] active:scale-[0.97]"
          >
            <span>+ Catat Pesanan</span>
          </Link>
        </div>
      </div>

      {/* Daftar Pesanan Tersimpan */}
      <section aria-label="Pilih pesanan untuk digabung" className="no-print space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-ink">
            Pesanan Disetujui ({orders.length})
          </h2>

          {uniqueDates.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {uniqueDates.map(([dateIso, count]) => (
                <button
                  key={dateIso}
                  type="button"
                  onClick={() => selectAllByDate(dateIso)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rule bg-card px-3 text-xs font-medium text-ink shadow-sm transition-all hover:bg-paper-2 active:scale-[0.97]"
                >
                  <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Pilih tgl {formatDateId(dateIso)} ({count})
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {orders.length === 0 ? (
          <div className="rounded-2xl border border-rule bg-card p-5 shadow-sm text-sm text-ink-2 space-y-3">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper-2 text-ink">
                <ShoppingBasket className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <p className="font-semibold text-ink">Belum ada pesanan yang diterbitkan</p>
                <p>
                  Terbitkan minimal 2 pesanan bertanggal kirim sama untuk menggabungkan rekap belanja
                  pasar, atau muat 2 contoh pesanan langsung.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Link
                href="/pesan"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap shadow-sm transition-all hover:bg-[var(--color-accent-hover)] active:scale-[0.97]"
              >
                <span>Buka Halaman Pesanan</span>
              </Link>
              <button
                type="button"
                onClick={handleSeedSampleBatch}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-rule bg-paper-2 px-4 text-sm font-medium text-ink whitespace-nowrap transition-all hover:bg-paper-3 active:scale-[0.97]"
              >
                <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Muat 2 Contoh</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {orders.map((order) => {
              const isSelected = selectedOrderIds.includes(order.orderId);
              return (
                <div
                  key={order.orderId}
                  className={[
                    "rounded-2xl border p-3.5 shadow-sm transition-colors",
                    isSelected
                      ? "border-accent bg-[var(--color-accent-soft)]/45"
                      : "border-rule bg-card",
                  ].join(" ")}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <label className="flex min-w-0 min-h-[44px] flex-1 items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => toggleSelectedOrder(order.orderId, e.target.checked)}
                        className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-accent)]"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-ink">
                            {order.orderId}
                          </span>
                          <span className="text-sm font-bold text-ink">
                            {order.extraction.menuName.value}
                          </span>
                          <span className="nr-tabular tabular-nums rounded-lg bg-paper-2 px-2 py-0.5 text-xs font-semibold text-ink">
                            {order.extraction.quantity.value} box
                          </span>
                        </div>
                        <p className="text-xs text-ink-2">
                          Pemesan: {order.extraction.customerName.value || "Pelanggan"} · Kirim:{" "}
                          <strong className="text-ink">
                            {formatDateId(order.extraction.deliveryDate.value)}
                          </strong>{" "}
                          ({order.extraction.deliveryTime.value})
                        </p>
                        <p className="nr-tabular tabular-nums text-xs text-ink-2">
                          Modal Bahan: <strong className="text-ink">{formatRupiah(order.totalHppBahan)}</strong>{" "}
                          · Uang Belanja:{" "}
                          <strong className="text-ink">
                            {formatRupiah(order.totalMarketCashNeeded)}
                          </strong>
                        </p>
                      </div>
                    </label>

                    <div className="flex items-center justify-between gap-2 sm:justify-end sm:shrink-0">
                      <select
                        aria-label={`Status pesanan ${order.orderId}`}
                        value={order.status}
                        onChange={(e) =>
                          handleStatusChange(order.orderId, e.target.value as OrderStatus)
                        }
                        className="nr-input py-1 text-base flex-1 sm:w-44 sm:flex-none"
                      >
                        {(Object.keys(ORDER_STATUS_LABEL) as OrderStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {ORDER_STATUS_LABEL[st]}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => handleDeleteOrder(order.orderId)}
                        aria-label={`Hapus pesanan ${order.orderId}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-rule bg-card text-ink-2 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] active:scale-[0.97] transition-all"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Validasi Penggabungan & Daftar Belanja Gabungan */}
      {orders.length > 0 && (
        <section aria-label="Hasil rekap belanja gabungan" className="space-y-4">
          {!batchCheck.ok ? (
            <div
              role="status"
              className="no-print flex items-start gap-2.5 rounded-2xl border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/65 p-3.5 text-sm text-[var(--color-warn-ink)] shadow-sm"
            >
              {selectedOrders.length >= 2 ? (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
              ) : (
                <ShoppingBasket className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
              )}
              <span>
                {batchCheck.reason} ({selectedOrders.length} pesanan dipilih)
              </span>
            </div>
          ) : aggregated ? (
          <DocumentExportCard
            fileName={`rekap-belanja-${aggregated.deliveryDate}.png`}
            panelLabel="Rekap Belanja Gabungan"
            waText={waText}
            waHref={waHref}
          >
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
                    Rekap Belanja Gabungan ({aggregated.orderIds.length} Pesanan)
                  </p>
                  <h2
                    className="font-display text-2xl font-bold"
                    style={{ color: EXPORT_COLORS.ink }}
                  >
                    {formatDateId(aggregated.deliveryDate)}
                  </h2>
                  <p className="text-xs font-mono" style={{ color: EXPORT_COLORS.ink2 }}>
                    Pesanan: {aggregated.orderIds.join(", ")}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                    Total Item Unik
                  </p>
                  <p
                    className="nr-tabular tabular-nums text-lg font-bold"
                    style={{ color: EXPORT_COLORS.ink }}
                  >
                    {aggregated.lines.length} bahan
                  </p>
                </div>
              </div>

              {/* Kelompok per 5 Lapak Pasar */}
              <div className="space-y-3">
                {aggregated.groups.map((group) => (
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
                      </span>
                    </div>

                    <ul style={{ backgroundColor: EXPORT_COLORS.paper }}>
                      {group.items.map((rawItem, idx) => {
                        const item = rawItem as AggregatedShoppingLine;
                        return (
                          <li
                            key={`${item.ingredientId}-${item.baseUnit}`}
                            className="px-3 py-2 space-y-0.5"
                            style={{
                              borderTop:
                                idx > 0 ? `1px solid ${EXPORT_COLORS.rule}` : undefined,
                            }}
                          >
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <div>
                                <span
                                  className="text-sm font-semibold"
                                  style={{ color: EXPORT_COLORS.ink }}
                                >
                                  {item.name}
                                </span>{" "}
                                <span
                                  className="nr-tabular tabular-nums text-sm font-bold"
                                  style={{ color: EXPORT_COLORS.accent }}
                                >
                                  {item.displayQty}
                                </span>
                              </div>
                              <span
                                className="nr-tabular tabular-nums text-sm font-bold"
                                style={{ color: EXPORT_COLORS.ink }}
                              >
                                {formatRupiah(item.subtotal)}
                              </span>
                            </div>
                            <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                              {item.sourceLabel} · dari {item.orderIds.join(", ")}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>

              <div
                className="grid grid-cols-1 gap-3 rounded-md border p-3.5 sm:grid-cols-2"
                style={{
                  backgroundColor: EXPORT_COLORS.paper2,
                  borderColor: EXPORT_COLORS.rule2,
                }}
              >
                <div>
                  <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                    Uang Belanja Pasar Gabungan
                  </p>
                  <p
                    className="nr-tabular tabular-nums text-xl font-bold"
                    style={{ color: EXPORT_COLORS.accent }}
                  >
                    {formatRupiah(aggregated.totalMarketCashNeeded)}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                    Total Modal Bahan (HPP)
                  </p>
                  <p
                    className="nr-tabular tabular-nums text-xl font-bold"
                    style={{ color: EXPORT_COLORS.ink }}
                  >
                    {formatRupiah(aggregated.totalHppBahan)}
                  </p>
                </div>
              </div>
            </div>
          </DocumentExportCard>
          ) : null}
        </section>
      )}
    </div>
  );
}
