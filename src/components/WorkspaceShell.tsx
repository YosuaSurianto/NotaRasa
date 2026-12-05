// src/components/WorkspaceShell.tsx
"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { RotateCcw } from "lucide-react";
import {
  StepInput,
  type ExtractMeta,
  type StepInputSubmitPayload,
} from "@/components/StepInput";
import { StepReviewMargin } from "@/components/StepReviewMargin";
import { StepDocuments } from "@/components/StepDocuments";
import { validateDeliveryDate, validateDeliveryTime } from "@/lib/dateTimeParser";
import { clearClientExtractCache } from "@/lib/ai/cache";
import {
  DEFAULT_RECIPES,
  DEFAULT_TARGET_MARGIN_PCT,
  MARKET_PRICES_JOGJA,
  addonKey,
  buildApprovedOrder,
  collectReviewFlags,
  compareBeforeAfter,
  formatPercent,
  formatRupiah,
  resolveSellPrice,
  selectUsableReceiptItems,
  unresolvedFlags,
  type OwnerPrice,
} from "@/lib/reviewCalculator";
import {
  clearAllNotaRasaStorage,
  clearDraft,
  generateNextOrderId,
  loadDraft,
  loadMarketPrices,
  loadOrders,
  loadRecipes,
  saveDraft,
  toggleOrderItemStock,
  upsertOrder,
  type PackagingType,
  type StoredAIExtraction,
  type StoredApprovedOrder,
  type StoredMarketPrice,
  type StoredRecipe,
  type StoredShoppingLineItem,
} from "@/lib/storage";

type Step = 1 | 2 | 3;

const STEPS: ReadonlyArray<{ id: Step; label: string }> = [
  { id: 1, label: "1. Input" },
  { id: 2, label: "2. Periksa" },
  { id: 3, label: "3. Dokumen" },
];

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function sourceBadgeLabel(meta: ExtractMeta | null): string {
  if (!meta) return "Belum diproses";
  if (meta.source === "PRESET_CACHE") return `Contoh cepat (${meta.latencyMs} ms)`;
  if (meta.source === "CLIENT_CACHE") return `Cache lokal (${meta.latencyMs} ms)`;
  if (meta.source === "MANUAL_FALLBACK") return "Mode isi manual";
  return `Pembaca otomatis (${meta.latencyMs} ms)`;
}

function findMatchingRecipe(
  recipes: readonly StoredRecipe[],
  matchedRecipeId: string | null,
): StoredRecipe {
  if (matchedRecipeId) {
    const found = recipes.find((r) => r.id === matchedRecipeId);
    if (found) return found;
  }
  return recipes[0] ?? DEFAULT_RECIPES[0];
}

interface InitialWorkspaceState {
  step: Step;
  rawChat: string;
  activePresetId: string | null;
  extraction: StoredAIExtraction | null;
  fallbackNotice: string | null;
  sellPricePerBox: number;
  targetMarginPct: number;
  overheadEnabled: boolean;
  overheadOptional: number;
  ownerPrices: Record<string, OwnerPrice>;
  ownerAddonCosts: Record<string, number>;
  confirmedKeys: string[];
  inStockIds: string[];
  hasEditedNumbers: boolean;
  postEditConfirmed: boolean;
  draftOrderId: string | null;
  publishedOrder: StoredApprovedOrder | null;
}

function loadInitialWorkspaceState(isClient: boolean): InitialWorkspaceState {
  const empty: InitialWorkspaceState = {
    step: 1,
    rawChat: "",
    activePresetId: null,
    extraction: null,
    fallbackNotice: null,
    sellPricePerBox: 18000,
    targetMarginPct: DEFAULT_TARGET_MARGIN_PCT,
    overheadEnabled: false,
    overheadOptional: 0,
    ownerPrices: {},
    ownerAddonCosts: {},
    confirmedKeys: [],
    inStockIds: [],
    hasEditedNumbers: false,
    postEditConfirmed: false,
    draftOrderId: null,
    publishedOrder: null,
  };

  if (!isClient) {
    return empty;
  }

  const draft = loadDraft();
  if (!draft) {
    return empty;
  }

  const orders = loadOrders();
  const matchedPublished = draft.publishedOrderId
    ? (orders.find((o) => o.orderId === draft.publishedOrderId) ?? null)
    : null;

  const restoredStep: Step =
    draft.step === 3 && matchedPublished
      ? 3
      : draft.step >= 2 && draft.extraction
        ? 2
        : 1;

  return {
    step: restoredStep,
    rawChat: draft.rawChat,
    activePresetId: draft.activePresetId,
    extraction: draft.extraction,
    fallbackNotice: draft.fallbackNotice ?? null,
    sellPricePerBox: draft.sellPricePerBox ?? 18000,
    targetMarginPct: draft.targetMarginPct || DEFAULT_TARGET_MARGIN_PCT,
    overheadEnabled: draft.overheadEnabled ?? draft.overheadOptional > 0,
    overheadOptional: draft.overheadOptional ?? 0,
    ownerPrices: draft.ownerPrices ?? {},
    ownerAddonCosts: draft.ownerAddonCosts ?? {},
    confirmedKeys: draft.confirmedKeys,
    inStockIds: draft.inStockIngredientIds,
    hasEditedNumbers: draft.hasEditedNumbers ?? false,
    postEditConfirmed: draft.postEditConfirmed ?? false,
    draftOrderId: draft.draftOrderId ?? matchedPublished?.orderId ?? null,
    publishedOrder: matchedPublished,
  };
}

export function WorkspaceShell() {
  const isClient = useIsClient();
  return <WorkspaceWorkbench key={isClient ? "client" : "ssr"} isClient={isClient} />;
}

function WorkspaceWorkbench({ isClient }: { isClient: boolean }) {
  const [initial] = useState<InitialWorkspaceState>(() =>
    loadInitialWorkspaceState(isClient),
  );

  const [step, setStep] = useState<Step>(initial.step);
  const [rawChat, setRawChat] = useState<string>(initial.rawChat);
  const [activePresetId, setActivePresetId] = useState<string | null>(initial.activePresetId);
  const [extraction, setExtraction] = useState<StoredAIExtraction | null>(initial.extraction);
  const [extractMeta, setExtractMeta] = useState<ExtractMeta | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(initial.fallbackNotice);
  const [resetSignal, setResetSignal] = useState<number>(0);

  const [sellPricePerBox, setSellPricePerBox] = useState<number>(initial.sellPricePerBox);
  const [targetMarginPct, setTargetMarginPct] = useState<number>(initial.targetMarginPct);
  const [overheadEnabled, setOverheadEnabled] = useState<boolean>(initial.overheadEnabled);
  const [overheadOptional, setOverheadOptional] = useState<number>(initial.overheadOptional);
  const [ownerPrices, setOwnerPrices] = useState<Record<string, OwnerPrice>>(
    initial.ownerPrices,
  );
  const [ownerAddonCosts, setOwnerAddonCosts] = useState<Record<string, number>>(
    initial.ownerAddonCosts,
  );
  const [confirmedKeys, setConfirmedKeys] = useState<string[]>(initial.confirmedKeys);
  const [inStockIds, setInStockIds] = useState<string[]>(initial.inStockIds);
  const [hasEditedNumbers, setHasEditedNumbers] = useState<boolean>(initial.hasEditedNumbers);
  const [postEditConfirmed, setPostEditConfirmed] = useState<boolean>(initial.postEditConfirmed);
  const [draftOrderId, setDraftOrderId] = useState<string | null>(initial.draftOrderId);
  const [publishedOrder, setPublishedOrder] = useState<StoredApprovedOrder | null>(
    initial.publishedOrder,
  );
  const [publishedChatSnapshot, setPublishedChatSnapshot] = useState<string | null>(
    initial.publishedOrder ? initial.rawChat.trim() : null,
  );

  const publishInFlightRef = useRef<boolean>(false);

  const recipes = useMemo(
    () => (isClient ? loadRecipes(DEFAULT_RECIPES) : [...DEFAULT_RECIPES]),
    [isClient],
  );
  const marketPriceMap = useMemo(() => {
    const list: StoredMarketPrice[] = isClient
      ? loadMarketPrices(MARKET_PRICES_JOGJA)
      : [...MARKET_PRICES_JOGJA];
    return new Map<string, StoredMarketPrice>(list.map((p) => [p.ingredientId, p]));
  }, [isClient]);

  // Simpan draf otomatis ke localStorage agar refresh browser tetap memulihkan state tanpa duplikasi.
  useEffect(() => {
    if (!isClient) {
      return;
    }
    const hasMeaningfulState =
      step !== 1 ||
      rawChat.trim().length > 0 ||
      extraction !== null ||
      publishedOrder !== null;
    if (!hasMeaningfulState) {
      clearDraft();
      return;
    }

    saveDraft({
      step,
      rawChat,
      activePresetId,
      extraction,
      sellPricePerBox,
      overheadOptional: overheadEnabled ? overheadOptional : 0,
      targetMarginPct,
      inStockIngredientIds: inStockIds,
      confirmedKeys,
      priceOverrides: Object.fromEntries(
        Object.entries(ownerPrices).map(([k, v]) => [k, v.pricePerUnit]),
      ),
      draftOrderId,
      publishedOrderId: publishedOrder?.orderId ?? null,
      overheadEnabled,
      ownerPrices,
      ownerAddonCosts,
      hasEditedNumbers,
      postEditConfirmed,
      fallbackNotice,
      updatedAt: new Date().toISOString(),
    });
  }, [
    isClient,
    step,
    rawChat,
    activePresetId,
    extraction,
    sellPricePerBox,
    overheadEnabled,
    overheadOptional,
    targetMarginPct,
    inStockIds,
    confirmedKeys,
    ownerPrices,
    ownerAddonCosts,
    draftOrderId,
    publishedOrder,
    hasEditedNumbers,
    postEditConfirmed,
    fallbackNotice,
  ]);

  const selectedRecipe = useMemo(
    () => findMatchingRecipe(recipes, extraction?.matchedRecipeId ?? null),
    [recipes, extraction?.matchedRecipeId],
  );

  const beforeAfter = useMemo(() => {
    if (!extraction) {
      return null;
    }
    const usableReceiptItems = selectUsableReceiptItems(
      extraction.ocrReceiptItems,
      confirmedKeys,
    );
    return compareBeforeAfter(
      {
        recipe: selectedRecipe,
        quantity: extraction.quantity.value,
        packagingType: extraction.packagingType.value,
        addons: extraction.addons,
        sellPricePerBox,
        overheadOptional: overheadEnabled ? overheadOptional : 0,
        targetMarginPct,
        confirmedReceiptItems: usableReceiptItems,
        ownerPrices,
        ownerAddonCosts,
        confirmedKeys,
        inStockIds,
        prices: marketPriceMap,
      },
      extraction.beforeRevisionBaseline,
    );
  }, [
    extraction,
    selectedRecipe,
    sellPricePerBox,
    overheadEnabled,
    overheadOptional,
    targetMarginPct,
    ownerPrices,
    ownerAddonCosts,
    confirmedKeys,
    inStockIds,
    marketPriceMap,
  ]);

  const reviewFlags = useMemo(() => {
    if (!extraction || !beforeAfter) {
      return [];
    }
    return collectReviewFlags(extraction, beforeAfter.after);
  }, [extraction, beforeAfter]);

  const unresolvedReviewFlags = useMemo(
    () => unresolvedFlags(reviewFlags, confirmedKeys),
    [reviewFlags, confirmedKeys],
  );

  const dateValidation = useMemo(
    () => validateDeliveryDate(extraction?.deliveryDate.value ?? ""),
    [extraction?.deliveryDate.value],
  );

  const timeValidation = useMemo(
    () => validateDeliveryTime(extraction?.deliveryTime.value ?? ""),
    [extraction?.deliveryTime.value],
  );

  const requiresPostEditCheck = hasEditedNumbers && reviewFlags.length === 0;
  const canPublish =
    extraction !== null &&
    beforeAfter !== null &&
    dateValidation.ok &&
    timeValidation.ok &&
    unresolvedReviewFlags.length === 0 &&
    (!requiresPostEditCheck || postEditConfirmed);

  function lockGateAfterNumberEdit() {
    setConfirmedKeys([]);
    setHasEditedNumbers(true);
    setPostEditConfirmed(false);
    setPublishedOrder(null);
  }

  function handleExtractionComplete(payload: StepInputSubmitPayload) {
    const matched = findMatchingRecipe(recipes, payload.extraction.matchedRecipeId);
    const isSamePublishedOrder =
      publishedOrder !== null && publishedChatSnapshot === payload.rawChat.trim();
    const nextOrderId = isSamePublishedOrder
      ? publishedOrder.orderId
      : publishedOrder
        ? generateNextOrderId()
        : (draftOrderId ?? generateNextOrderId());
    setRawChat(payload.rawChat);
    setActivePresetId(payload.activePresetId);
    setExtraction(payload.extraction);
    setExtractMeta(payload.meta);
    setFallbackNotice(payload.fallbackNotice);
    setSellPricePerBox(resolveSellPrice(payload.extraction, matched));
    setTargetMarginPct(DEFAULT_TARGET_MARGIN_PCT);
    setOverheadEnabled(false);
    setOverheadOptional(0);
    setOwnerPrices({});
    setOwnerAddonCosts({});
    setConfirmedKeys([]);
    setInStockIds([]);
    setHasEditedNumbers(false);
    setPostEditConfirmed(false);
    setDraftOrderId(nextOrderId);
    setPublishedOrder(null);
    setStep(2);
  }

  function clearActiveOrderState() {
    setRawChat("");
    setActivePresetId(null);
    setExtraction(null);
    setExtractMeta(null);
    setFallbackNotice(null);
    setOwnerPrices({});
    setOwnerAddonCosts({});
    setConfirmedKeys([]);
    setInStockIds([]);
    setOverheadEnabled(false);
    setOverheadOptional(0);
    setTargetMarginPct(DEFAULT_TARGET_MARGIN_PCT);
    setHasEditedNumbers(false);
    setPostEditConfirmed(false);
    setDraftOrderId(null);
    setPublishedOrder(null);
    setPublishedChatSnapshot(null);
    setResetSignal((prev) => prev + 1);
    setStep(1);
  }

  /** Reset Demo membersihkan BOTH sessionStorage (cache) dan localStorage (workspace) sesuai Audit U-05. */
  function resetDemo() {
    clearClientExtractCache();
    clearAllNotaRasaStorage();
    clearActiveOrderState();
  }

  /** Catat Pesanan Baru hanya membersihkan draf aktif agar riwayat pesanan tersimpan tetap aman. */
  function startNewOrder() {
    clearDraft();
    clearActiveOrderState();
  }

  function handleSelectRecipe(recipeId: string) {
    const nextRecipeId = recipeId || null;
    const nextRecipe = findMatchingRecipe(recipes, nextRecipeId);
    setExtraction((prev) =>
      prev
        ? {
            ...prev,
            matchedRecipeId: nextRecipeId,
            menuName: prev.menuName.value.trim()
              ? prev.menuName
              : { ...prev.menuName, value: nextRecipe.name },
          }
        : prev,
    );
    if (extraction && extraction.agreedUnitPrice.value === null) {
      setSellPricePerBox(nextRecipe.defaultSellPrice);
    }
    lockGateAfterNumberEdit();
  }

  function handleQuantityChange(quantity: number) {
    setExtraction((prev) =>
      prev
        ? {
            ...prev,
            quantity: { ...prev.quantity, value: quantity },
          }
        : prev,
    );
    lockGateAfterNumberEdit();
  }

  function handlePackagingChange(packagingType: PackagingType) {
    setExtraction((prev) =>
      prev
        ? {
            ...prev,
            packagingType: { ...prev.packagingType, value: packagingType },
          }
        : prev,
    );
    lockGateAfterNumberEdit();
  }

  function handleSellPriceChange(nextPrice: number) {
    setSellPricePerBox(nextPrice);
    lockGateAfterNumberEdit();
  }

  function handleTargetMarginChange(nextTarget: number) {
    setTargetMarginPct(nextTarget);
    lockGateAfterNumberEdit();
  }

  function handleToggleOverhead(enabled: boolean) {
    setOverheadEnabled(enabled);
    if (!enabled) {
      setOverheadOptional(0);
    }
    lockGateAfterNumberEdit();
  }

  function handleOverheadAmountChange(amount: number) {
    setOverheadOptional(amount);
    lockGateAfterNumberEdit();
  }

  function handleIngredientPriceChange(item: StoredShoppingLineItem, newPrice: number) {
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      if (item.ingredientId.startsWith("addon-")) {
        const matchedAddon = extraction?.addons.find((a) => addonKey(a) === item.ingredientId);
        const key = matchedAddon ? addonKey(matchedAddon) : item.ingredientId;
        setOwnerAddonCosts((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      } else {
        setOwnerPrices((prev) => {
          const next = { ...prev };
          delete next[item.ingredientId];
          return next;
        });
      }
      lockGateAfterNumberEdit();
      return;
    }
    if (item.ingredientId.startsWith("addon-")) {
      const matchedAddon = extraction?.addons.find((a) => addonKey(a) === item.ingredientId);
      const key = matchedAddon ? addonKey(matchedAddon) : item.ingredientId;
      setOwnerAddonCosts((prev) => ({ ...prev, [key]: newPrice }));
    } else {
      setOwnerPrices((prev) => ({
        ...prev,
        [item.ingredientId]: { pricePerUnit: newPrice, unit: item.priceUnit },
      }));
    }
    lockGateAfterNumberEdit();
  }

  function handleToggleInStock(ingredientId: string, inStock: boolean) {
    setInStockIds((prev) =>
      inStock
        ? prev.includes(ingredientId)
          ? prev
          : [...prev, ingredientId]
        : prev.filter((id) => id !== ingredientId),
    );
    if (publishedOrder) {
      const { orders } = toggleOrderItemStock(publishedOrder.orderId, ingredientId, inStock);
      const updated = orders.find((o) => o.orderId === publishedOrder.orderId);
      if (updated) {
        setPublishedOrder(updated);
      } else {
        const shoppingItems = publishedOrder.shoppingItems.map((item) =>
          item.ingredientId === ingredientId ? { ...item, alreadyInStock: inStock } : item,
        );
        const totalMarketCashNeeded = shoppingItems.reduce(
          (sum, item) => sum + (item.alreadyInStock ? 0 : item.subtotal),
          0,
        );
        setPublishedOrder({ ...publishedOrder, shoppingItems, totalMarketCashNeeded });
      }
    }
  }

  function handleToggleConfirmedKey(key: string, checked: boolean) {
    setConfirmedKeys((prev) =>
      checked
        ? prev.includes(key)
          ? prev
          : [...prev, key]
        : prev.filter((item) => item !== key),
    );
  }

  function handlePublish() {
    if (publishInFlightRef.current) {
      return;
    }
    if (!extraction || !beforeAfter || !canPublish || !dateValidation.ok || !timeValidation.ok) {
      return;
    }

    publishInFlightRef.current = true;
    try {
      const orderId = publishedOrder?.orderId ?? draftOrderId ?? generateNextOrderId();
      const normalizedExtraction: StoredAIExtraction = {
        ...extraction,
        deliveryDate: {
          ...extraction.deliveryDate,
          value: dateValidation.iso,
        },
        deliveryTime: {
          ...extraction.deliveryTime,
          value: timeValidation.formatted,
        },
      };

      const order = buildApprovedOrder({
        orderId,
        createdAt: publishedOrder?.createdAt ?? new Date().toISOString(),
        extraction: normalizedExtraction,
        calc: beforeAfter.after,
      });

      upsertOrder(order);
      setExtraction(normalizedExtraction);
      setDraftOrderId(orderId);
      setPublishedOrder(order);
      setPublishedChatSnapshot(rawChat.trim());
      setStep(3);
    } finally {
      publishInFlightRef.current = false;
    }
  }

  const activeCalc = beforeAfter?.after ?? null;
  const cancelledRevisionCount = extraction?.cancelledRevisions.length ?? 0;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)] lg:items-start">
      {/* Kolom Kiri: Alur Kerja Utama */}
      <section aria-label="Alur pencatatan pesanan" className="min-w-0 space-y-6">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-ink">
              Catat pesanan dari chat WA
            </h1>
            <p className="mt-1 text-base text-ink-2 max-w-[60ch]">
              Tempel obrolan revisi atau foto nota, periksa angka modal bahan,
              lalu terbitkan faktur, SPK dapur, dan daftar belanja sekaligus.
            </p>
          </div>
          {step !== 1 && (
            <button
              type="button"
              onClick={resetDemo}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-rule-2 bg-paper px-3 text-sm font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2 active:translate-y-px"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Reset demo</span>
            </button>
          )}
        </div>

        {/* Stepper 3 Langkah: Langkah 1 selalu bisa diakses kembali */}
        <ol
          aria-label="Tahapan pengerjaan"
          className="no-print grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 border-b border-rule pb-3"
        >
          {STEPS.map((item) => {
            const active = step === item.id;
            const locked =
              (item.id === 2 && extraction === null) ||
              (item.id === 3 && !canPublish && publishedOrder === null);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    if (item.id === 3 && publishedOrder === null && canPublish) {
                      handlePublish();
                      return;
                    }
                    setStep(item.id);
                  }}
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

        {/* Langkah 1: Input Multimodal + Preset (tetap terpasang agar lampiran tidak hilang saat kembali) */}
        <div className={step === 1 ? "no-print" : "hidden no-print"} aria-hidden={step !== 1}>
          <StepInput
            key={resetSignal}
            rawChat={rawChat}
            onRawChatChange={setRawChat}
            activePresetId={activePresetId}
            onActivePresetIdChange={setActivePresetId}
            onExtractionComplete={handleExtractionComplete}
            onResetDemo={resetDemo}
          />
        </div>

        {/* Langkah 2: Review Revisi, Modal Bahan 3 Lapis & Gerbang Manusia */}
        {step === 2 && extraction && beforeAfter && (
          <StepReviewMargin
            extraction={extraction}
            recipes={recipes}
            selectedRecipe={selectedRecipe}
            beforeAfter={beforeAfter}
            sellPricePerBox={sellPricePerBox}
            targetMarginPct={targetMarginPct}
            overheadEnabled={overheadEnabled}
            overheadOptional={overheadOptional}
            ownerPrices={ownerPrices}
            ownerAddonCosts={ownerAddonCosts}
            confirmedKeys={confirmedKeys}
            inStockIds={inStockIds}
            unresolvedReviewFlags={unresolvedReviewFlags}
            dateValidation={dateValidation}
            timeValidation={timeValidation}
            canPublish={canPublish}
            requiresPostEditCheck={requiresPostEditCheck}
            postEditConfirmed={postEditConfirmed}
            fallbackNotice={fallbackNotice}
            onUpdateExtraction={(updater) =>
              setExtraction((prev) => (prev ? updater(prev) : prev))
            }
            onSelectRecipe={handleSelectRecipe}
            onQuantityChange={handleQuantityChange}
            onPackagingChange={handlePackagingChange}
            onSellPriceChange={handleSellPriceChange}
            onTargetMarginChange={handleTargetMarginChange}
            onToggleOverhead={handleToggleOverhead}
            onOverheadAmountChange={handleOverheadAmountChange}
            onIngredientPriceChange={handleIngredientPriceChange}
            onToggleInStock={handleToggleInStock}
            onToggleConfirmedKey={handleToggleConfirmedKey}
            onTogglePostEditConfirmed={setPostEditConfirmed}
            onBackToInput={() => setStep(1)}
            onPublish={handlePublish}
          />
        )}

        {/* Langkah 3: 3 Dokumen Sinkron (Faktur DP, SPK Dapur, Daftar Belanja) */}
        {step === 3 && publishedOrder && (
          <StepDocuments
            order={publishedOrder}
            recipe={selectedRecipe}
            onToggleInStock={handleToggleInStock}
            onBackToReview={() => setStep(2)}
            onStartNewOrder={startNewOrder}
          />
        )}
      </section>

      {/* Kolom Kanan (Desktop) / Panel Bawah (HP): Ringkasan Angka Real-Time */}
      <aside
        aria-label="Ringkasan modal bahan"
        className="no-print min-w-0 border-t border-rule pt-5 lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0 space-y-4"
      >
        <h2 className="text-lg font-bold text-ink">Ringkasan angka pesanan</h2>
        <dl className="divide-y divide-rule border-y border-rule text-sm">
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Nomor nota</dt>
            <dd className="font-mono font-medium text-ink">
              {publishedOrder?.orderId ?? draftOrderId ?? "Draf (belum terbit)"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Modal Bahan</dt>
            <dd className="nr-tabular font-semibold text-ink">
              {activeCalc
                ? `${formatRupiah(activeCalc.totalHppBahan)} (${formatRupiah(activeCalc.hppPerBox)}/box)`
                : "Menunggu input"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Margin Kotor</dt>
            <dd
              className={[
                "nr-tabular font-semibold",
                activeCalc?.marginStatus === "PERINGATAN"
                  ? "text-[var(--color-danger-ink)]"
                  : activeCalc
                    ? "text-[var(--color-ok-ink)]"
                    : "text-ink",
              ].join(" ")}
            >
              {activeCalc
                ? `${formatPercent(activeCalc.grossMarginPct)} (${activeCalc.marginStatus === "AMAN" ? "Aman" : "Di bawah target"})`
                : "-"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Uang Belanja Pasar</dt>
            <dd className="nr-tabular font-semibold text-ink">
              {activeCalc ? formatRupiah(activeCalc.totalMarketCashNeeded) : "-"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Perlu Dicek</dt>
            <dd className="nr-tabular font-medium text-ink">
              {extraction ? `${unresolvedReviewFlags.length} item tersisa` : "-"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Revisi Batal</dt>
            <dd className="nr-tabular font-medium text-ink">
              {extraction ? `${cancelledRevisionCount} revisi` : "-"}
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
