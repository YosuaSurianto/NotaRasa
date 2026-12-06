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
  aggregatedToWhatsApp,
  buildApprovedOrder,
  calculateOrder,
  canBatch,
  formatDateId,
  formatRupiah,
  waLink,
  type AggregatedShoppingLine,
} from "@/lib/reviewCalculator";
import {
  deleteOrder,
  generateNextOrderId,
  getServerStorageSnapshot,
  getStorageSnapshot,
  loadMarketPrices,
  loadOrders,
  loadRecipes,
  subscribeStorage,
  updateOrderStatus,
  upsertOrder,
  type OrderStatus,
  type StoredApprovedOrder,
  type StoredMarketPrice,
} from "@/lib/storage";

const ORDER_STATUS_LABEL: Readonly<Record<OrderStatus, string>> = {
  MENUNGGU_DP: "Menunggu DP",
  SIAP_MASAK: "Siap Masak",
  SELESAI: "Selesai",
};

export function BelanjaWorkspace() {
  const storageRevision = useSyncExternalStore(
    subscribeStorage,
    getStorageSnapshot,
    getServerStorageSnapshot,
  );
  const isClient = storageRevision >= 0;
  return (
    <BelanjaWorkspaceInner
      key={isClient ? "client" : "ssr"}
      isClient={isClient}
      storageRevision={storageRevision}
    />
  );
}

function BelanjaWorkspaceInner({
  isClient,
  storageRevision,
}: {
  isClient: boolean;
  storageRevision: number;
}) {
  const orders: StoredApprovedOrder[] = useMemo(
    () => (isClient ? loadOrders() : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memicu muat ulang saat pesanan ditambah/diubah dari halaman lain
    [isClient, storageRevision],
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
    return aggregatedToWhatsApp(aggregated);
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
    updateOrderStatus(orderId, status);
  }

  function handleDeleteOrder(orderId: string) {
    deleteOrder(orderId);
    setSelectedOrderIds((prev) => prev.filter((id) => id !== orderId));
  }

  function handleSeedSampleBatch() {
    const recipes = loadRecipes(DEFAULT_RECIPES);
    const pricesList: StoredMarketPrice[] = loadMarketPrices(MARKET_PRICES_JOGJA);
    const priceMap = new Map<string, StoredMarketPrice>(
      pricesList.map((p) => [p.ingredientId, p]),
    );

    const recipe1 =
      recipes.find((r) => r.id === "nasi-ayam-bakar-sambal-bawang") ??
      recipes[0] ??
      DEFAULT_RECIPES[0];
    const recipe2 =
      recipes.find((r) => r.id === "nasi-kuning-tumpeng-mini" && r.id !== recipe1.id) ??
      recipes.find((r) => r.id !== recipe1.id) ??
      DEFAULT_RECIPES[1];

    const baseEx = DEMO_INPUT_PRESETS[0].extraction;
    const sharedDate = "2026-12-12";
    const isAyamPreset = recipe1.id === "nasi-ayam-bakar-sambal-bawang";
    const pkg1 = isAyamPreset ? ("PREMIUM" as const) : ("BIASA" as const);
    const addons1 = isAyamPreset ? baseEx.addons : [];
    const sell1 = isAyamPreset ? 18000 : recipe1.defaultSellPrice;
    const qty1 = isAyamPreset ? 50 : recipe1.basePortions;

    const ex1 = isAyamPreset
      ? {
          ...baseEx,
          deliveryDate: { ...baseEx.deliveryDate, value: sharedDate, needsReview: false },
        }
      : {
          ...baseEx,
          customerName: { value: "Bu Rina", sourceQuote: "Bu Rina", needsReview: false },
          matchedRecipeId: recipe1.id,
          menuName: { value: recipe1.name, sourceQuote: recipe1.name, needsReview: false },
          quantity: { value: qty1, sourceQuote: `${qty1} box`, needsReview: false },
          deliveryDate: { value: sharedDate, sourceQuote: sharedDate, needsReview: false },
          deliveryTime: { value: "10.00 WIB", sourceQuote: "10.00 WIB", needsReview: false },
          packagingType: { value: pkg1, sourceQuote: "box biasa", needsReview: false },
          packagingNote: { value: "", sourceQuote: "", needsReview: false },
          agreedUnitPrice: { value: sell1, sourceQuote: `Rp${sell1}`, needsReview: false },
          addons: addons1,
          specialNotes: [],
          cancelledRevisions: [],
        };

    const calc1 = calculateOrder({
      recipe: recipe1,
      quantity: qty1,
      packagingType: pkg1,
      addons: addons1,
      sellPricePerBox: sell1,
      overheadOptional: 0,
      prices: priceMap,
    });
    const orderId1 = generateNextOrderId(new Date(), orders);
    const order1 = buildApprovedOrder({
      orderId: orderId1,
      createdAt: new Date().toISOString(),
      extraction: ex1,
      calc: calc1,
    });

    const qty2 = recipe2.basePortions;
    const sell2 = recipe2.defaultSellPrice;
    const ex2 = {
      ...baseEx,
      customerName: { value: "Bu Dewi", sourceQuote: "Bu Dewi", needsReview: false },
      matchedRecipeId: recipe2.id,
      menuName: {
        value: recipe2.name,
        sourceQuote: recipe2.name,
        needsReview: false,
      },
      quantity: { value: qty2, sourceQuote: `${qty2} box`, needsReview: false },
      deliveryDate: { value: sharedDate, sourceQuote: sharedDate, needsReview: false },
      deliveryTime: { value: "09.00 WIB", sourceQuote: "09.00 WIB", needsReview: false },
      packagingType: { value: "BIASA" as const, sourceQuote: "box biasa", needsReview: false },
      packagingNote: { value: "", sourceQuote: "", needsReview: false },
      agreedUnitPrice: { value: sell2, sourceQuote: `Rp${sell2}`, needsReview: false },
      addons: [],
      specialNotes: [],
      cancelledRevisions: [],
    };
    const calc2 = calculateOrder({
      recipe: recipe2,
      quantity: qty2,
      packagingType: "BIASA",
      addons: [],
      sellPricePerBox: sell2,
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
    upsertOrder(order2);
    setSelectedOrderIds([order1.orderId, order2.orderId]);
  }

  return (
    <div className="space-y-6">
      {/* Header Halaman Belanja Gabungan */}
      <div className="no-print flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
            Rekap Belanja Gabungan
          </h1>
          <p className="mt-0.5 text-sm text-ink-2 max-w-[64ch]">
            Centang 2 atau lebih pesanan dengan tanggal kirim sama untuk menggabungkan
            seluruh takaran bahan per lapak pasar tanpa duplikat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSeedSampleBatch}
            className="inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-1.5 rounded-lg border border-rule bg-card px-3 text-xs font-semibold text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
          >
            <PlusCircle className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <span>Muat 2 Contoh Pesanan Tanggal Sama</span>
          </button>
          <Link
            href="/pesan"
            className="inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)]"
          >
            <span>+ Catat Pesanan</span>
          </Link>
        </div>
      </div>

      {/* Layout Split 2 Kolom Desktop saat ada pesanan, atau Empty Ledger rapi */}
      {orders.length === 0 ? (
        <div className="no-print rounded-lg border border-rule bg-card p-6 text-sm text-ink-2 space-y-4">
          <div className="flex items-start gap-3">
            <ShoppingBasket className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-bold text-ink">Belum ada pesanan yang diterbitkan</p>
              <p className="max-w-[60ch]">
                Terbitkan minimal 2 pesanan bertanggal kirim sama di halaman Pesanan untuk
                menggabungkan daftar belanja pasar per lapak, atau muat 2 contoh pesanan langsung.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/pesan"
              className="inline-flex min-h-[44px] sm:min-h-[42px] items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)]"
            >
              <span>Buka Halaman Pesanan</span>
            </Link>
            <button
              type="button"
              onClick={handleSeedSampleBatch}
              className="inline-flex min-h-[44px] sm:min-h-[42px] items-center justify-center gap-2 rounded-lg border border-rule bg-paper px-4 text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
            >
              <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Muat 2 Contoh</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(420px,0.95fr)] xl:items-start">
          {/* Kolom Kiri: Daftar Pesanan Tersimpan dalam 1 Ledger Terpadu */}
          <section aria-label="Pilih pesanan untuk digabung" className="no-print space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">
                Pesanan Disetujui ({orders.length})
              </h2>

              {uniqueDates.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {uniqueDates.map(([dateIso, count]) => (
                    <button
                      key={dateIso}
                      type="button"
                      onClick={() => selectAllByDate(dateIso)}
                      className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded-md border border-rule bg-card px-2.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-paper-2"
                    >
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                      <span>
                        Pilih {formatDateId(dateIso)} ({count})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-rule bg-card divide-y divide-rule overflow-hidden">
              {orders.map((order) => {
                const isSelected = selectedOrderIds.includes(order.orderId);
                return (
                  <div
                    key={order.orderId}
                    className={[
                      "p-3.5 transition-colors duration-150",
                      isSelected
                        ? "border-l-[3px] border-l-accent bg-paper"
                        : "bg-card hover:bg-paper/45",
                    ].join(" ")}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <label className="flex min-w-0 flex-1 items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => toggleSelectedOrder(order.orderId, e.target.checked)}
                          className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-ink">
                              {order.orderId}
                            </span>
                            <span className="text-sm font-bold text-ink">
                              {order.extraction.menuName.value}
                            </span>
                            <span className="nr-tabular tabular-nums rounded bg-paper-2 px-1.5 py-0.5 font-mono text-xs font-semibold text-ink">
                              {order.quantity ?? order.extraction.quantity.value} box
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
                            Modal Bahan:{" "}
                            <strong className="text-ink">{formatRupiah(order.totalHppBahan)}</strong>{" "}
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
                          className="nr-input py-1 text-base sm:text-sm min-h-[44px] sm:min-h-[38px] flex-1 sm:w-40 sm:flex-none"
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
                          className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] items-center justify-center rounded-md border border-rule bg-card text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-[var(--color-danger-ink)]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Kolom Kanan: Validasi Penggabungan & Daftar Belanja Gabungan */}
          <section
            aria-label="Hasil rekap belanja gabungan"
            className="space-y-4 min-w-0 xl:border-l xl:border-rule xl:pl-6"
          >
            {!batchCheck.ok ? (
              <div
                role="status"
                className="no-print flex items-start gap-2.5 rounded-lg border border-rule border-l-[3px] border-l-[var(--color-warn)] bg-card p-4 text-sm text-ink"
              >
                {selectedOrders.length >= 2 ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                ) : (
                  <ShoppingBasket className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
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
                            {group.cashSubtotal !== group.subtotal
                              ? ` (Modal: ${formatRupiah(group.subtotal)})`
                              : ""}
                          </span>
                        </div>

                        <ul style={{ backgroundColor: EXPORT_COLORS.paper }}>
                          {group.items.map((rawItem, idx) => {
                            const item = rawItem as AggregatedShoppingLine;
                            const allInStock = item.cashSubtotal === 0;
                            const partialInStock =
                              item.cashSubtotal > 0 && item.cashSubtotal < item.subtotal;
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
                                      className={[
                                        "text-sm font-semibold",
                                        allInStock ? "line-through" : "",
                                      ].join(" ")}
                                      style={{
                                        color: allInStock
                                          ? EXPORT_COLORS.muted
                                          : EXPORT_COLORS.ink,
                                      }}
                                    >
                                      {item.name}
                                    </span>{" "}
                                    <span
                                      className="nr-tabular tabular-nums text-sm font-bold"
                                      style={{
                                        color: allInStock
                                          ? EXPORT_COLORS.muted
                                          : EXPORT_COLORS.accent,
                                      }}
                                    >
                                      {item.displayQty}
                                    </span>
                                  </div>
                                  <span
                                    className={[
                                      "nr-tabular tabular-nums text-sm font-bold",
                                      allInStock ? "line-through" : "",
                                    ].join(" ")}
                                    style={{
                                      color: allInStock
                                        ? EXPORT_COLORS.muted
                                        : EXPORT_COLORS.ink,
                                    }}
                                  >
                                    {formatRupiah(item.subtotal)}
                                  </span>
                                </div>
                                <p className="text-xs" style={{ color: EXPORT_COLORS.ink2 }}>
                                  {item.sourceLabel} · dari {item.orderIds.join(", ")}
                                  {allInStock
                                    ? " · sudah ada di rumah"
                                    : partialInStock
                                      ? ` · sebagian ada di rumah (beli ${formatRupiah(item.cashSubtotal)})`
                                      : ""}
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
        </div>
      )}
    </div>
  );
}
