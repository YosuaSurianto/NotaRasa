// src/components/WorkspaceShell.tsx
"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, RotateCcw } from "lucide-react";
import {
  StepInput,
  type ExtractMeta,
  type StepInputAttachmentSummary,
  type StepInputSubmitPayload,
} from "@/components/StepInput";
import { StepReviewMargin } from "@/components/StepReviewMargin";
import { StepDocuments } from "@/components/StepDocuments";
import { validateDeliveryDate, validateDeliveryTime } from "@/lib/dateTimeParser";
import { isValidPricePerBox } from "@/lib/engine/validation";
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
  getServerStorageSnapshot,
  getStorageSnapshot,
  loadDraft,
  loadMarketPrices,
  loadOrders,
  loadRecipes,
  saveDraft,
  subscribeStorage,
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

const STEPS: ReadonlyArray<{ id: Step; code: string; label: string }> = [
  { id: 1, code: "01", label: "Input" },
  { id: 2, code: "02", label: "Periksa" },
  { id: 3, code: "03", label: "Dokumen" },
];

const CORE_BENCHMARK_IDS = [
  "ayam-karkas",
  "beras",
  "cabai-merah-besar",
  "telur-ayam",
] as const;

function sourceBadgeLabel(meta: ExtractMeta | null, hasRestoredExtraction: boolean): string {
  if (!meta) return hasRestoredExtraction ? "Tersimpan lokal" : "Belum diproses";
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
  const storageRevision = useSyncExternalStore(
    subscribeStorage,
    getStorageSnapshot,
    getServerStorageSnapshot,
  );
  const isClient = storageRevision >= 0;
  return (
    <WorkspaceWorkbench
      key={isClient ? "client" : "ssr"}
      isClient={isClient}
      storageRevision={storageRevision}
    />
  );
}

function WorkspaceWorkbench({
  isClient,
  storageRevision,
}: {
  isClient: boolean;
  storageRevision: number;
}) {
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
  const [inputAttachments, setInputAttachments] = useState<StepInputAttachmentSummary>({
    screenshotCount: 0,
    hasReceipt: false,
    hasVoiceNote: false,
  });

  const handleAttachmentsSummaryChange = useCallback((summary: StepInputAttachmentSummary) => {
    setInputAttachments(summary);
  }, []);

  const publishInFlightRef = useRef<boolean>(false);

  const recipes = useMemo(
    () => (isClient ? loadRecipes(DEFAULT_RECIPES) : [...DEFAULT_RECIPES]),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memuat ulang resep saat diubah di /resep
    [isClient, storageRevision],
  );
  const marketPriceMap = useMemo(() => {
    const list: StoredMarketPrice[] = isClient
      ? loadMarketPrices(MARKET_PRICES_JOGJA)
      : [...MARKET_PRICES_JOGJA];
    return new Map<string, StoredMarketPrice>(list.map((p) => [p.ingredientId, p]));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memuat ulang harga saat diubah di /harga-pasar
  }, [isClient, storageRevision]);

  const activePublishedOrder = useMemo(() => {
    if (!publishedOrder) {
      return null;
    }
    if (!isClient) {
      return publishedOrder;
    }
    return loadOrders().find((o) => o.orderId === publishedOrder.orderId) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision menyinkronkan pesanan jika dihapus atau diubah dari /belanja
  }, [isClient, publishedOrder, storageRevision]);

  const effectiveStep: Step =
    step === 3 && !activePublishedOrder ? (extraction ? 2 : 1) : step;

  // Simpan draf otomatis ke localStorage agar refresh browser tetap memulihkan state tanpa duplikasi.
  useEffect(() => {
    if (!isClient) {
      return;
    }
    const hasMeaningfulState =
      effectiveStep !== 1 ||
      rawChat.trim().length > 0 ||
      extraction !== null ||
      activePublishedOrder !== null;
    if (!hasMeaningfulState) {
      clearDraft();
      return;
    }

    saveDraft({
      step: effectiveStep,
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
      publishedOrderId: activePublishedOrder?.orderId ?? null,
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
    effectiveStep,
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
    activePublishedOrder,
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

  const dateValidation = useMemo(
    () => validateDeliveryDate(extraction?.deliveryDate.value ?? ""),
    [extraction?.deliveryDate.value],
  );

  const timeValidation = useMemo(
    () => validateDeliveryTime(extraction?.deliveryTime.value ?? ""),
    [extraction?.deliveryTime.value],
  );

  const reviewFlags = useMemo(() => {
    if (!extraction || !beforeAfter) {
      return [];
    }
    const normalizedForFlags: StoredAIExtraction = {
      ...extraction,
      deliveryDate: dateValidation.ok
        ? { ...extraction.deliveryDate, value: dateValidation.iso }
        : extraction.deliveryDate,
      deliveryTime: timeValidation.ok
        ? { ...extraction.deliveryTime, value: timeValidation.formatted }
        : extraction.deliveryTime,
      agreedUnitPrice:
        extraction.agreedUnitPrice.value === null && !isValidPricePerBox(sellPricePerBox)
          ? { ...extraction.agreedUnitPrice, value: sellPricePerBox }
          : extraction.agreedUnitPrice,
    };
    return collectReviewFlags(normalizedForFlags, beforeAfter.after);
  }, [extraction, beforeAfter, dateValidation, timeValidation, sellPricePerBox]);

  const unresolvedReviewFlags = useMemo(
    () => unresolvedFlags(reviewFlags, confirmedKeys),
    [reviewFlags, confirmedKeys],
  );

  const requiresPostEditCheck = hasEditedNumbers && unresolvedReviewFlags.length === 0;
  const canPublish =
    extraction !== null &&
    beforeAfter !== null &&
    dateValidation.ok &&
    timeValidation.ok &&
    unresolvedReviewFlags.length === 0 &&
    (!requiresPostEditCheck || postEditConfirmed);

  function lockGateAfterNumberEdit() {
    // Pertahankan centang OCR nota (Lapis 2) dan field yang sudah dicek pemilik agar
    // edit harga jual/margin/overhead tidak menghapus harga nota Lapis 2 dari HPP;
    // gerbang tetap terkunci ulang lewat postEditConfirmed sampai pemilik konfirmasi.
    setHasEditedNumbers(true);
    setPostEditConfirmed(false);
    setPublishedOrder(null);
  }

  function handleExtractionComplete(payload: StepInputSubmitPayload) {
    const matched = findMatchingRecipe(recipes, payload.extraction.matchedRecipeId);
    const isSamePublishedOrder =
      activePublishedOrder !== null && publishedChatSnapshot === payload.rawChat.trim();
    const nextOrderId = isSamePublishedOrder
      ? activePublishedOrder.orderId
      : activePublishedOrder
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
            packagingType: {
              ...prev.packagingType,
              value: packagingType,
              needsReview: false,
            },
            packagingNote: {
              ...prev.packagingNote,
              needsReview: false,
            },
          }
        : prev,
    );
    lockGateAfterNumberEdit();
  }

  function handleSellPriceChange(nextPrice: number) {
    setSellPricePerBox(nextPrice);
    setExtraction((prev) =>
      prev
        ? {
            ...prev,
            agreedUnitPrice: {
              ...prev.agreedUnitPrice,
              value: nextPrice,
              needsReview: false,
            },
          }
        : prev,
    );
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
    if (activePublishedOrder) {
      const { orders } = toggleOrderItemStock(activePublishedOrder.orderId, ingredientId, inStock);
      const updated = orders.find((o) => o.orderId === activePublishedOrder.orderId);
      if (updated) {
        setPublishedOrder(updated);
      } else {
        const shoppingItems = activePublishedOrder.shoppingItems.map((item) =>
          item.ingredientId === ingredientId ? { ...item, alreadyInStock: inStock } : item,
        );
        const totalMarketCashNeeded = shoppingItems.reduce(
          (sum, item) => sum + (item.alreadyInStock ? 0 : item.subtotal),
          0,
        );
        setPublishedOrder({ ...activePublishedOrder, shoppingItems, totalMarketCashNeeded });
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
    if (checked && (key === "field:packagingType" || key === "field:packagingNote")) {
      setExtraction((prev) =>
        prev
          ? {
              ...prev,
              packagingNote: {
                ...prev.packagingNote,
                needsReview: false,
              },
            }
          : prev,
      );
    }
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
      const orderId = activePublishedOrder?.orderId ?? draftOrderId ?? generateNextOrderId();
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
        createdAt: activePublishedOrder?.createdAt ?? new Date().toISOString(),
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
  const chatLineCount = useMemo(() => {
    if (!rawChat.trim()) return 0;
    return rawChat
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0).length;
  }, [rawChat]);

  const coreBenchmarks = useMemo(
    () =>
      CORE_BENCHMARK_IDS.map((id) => marketPriceMap.get(id)).filter(
        (item): item is StoredMarketPrice => item !== undefined,
      ),
    [marketPriceMap],
  );

  const stepHeader =
    effectiveStep === 1
      ? {
          title: "Catat pesanan dari chat WA",
          subtitle: "Tempel chat atau unggah foto nota untuk hitung modal bahan otomatis.",
        }
      : effectiveStep === 2
        ? {
            title: "Periksa rincian & modal bahan",
            subtitle: "Ubah angka langsung; modal bahan dan margin terhitung instan.",
          }
        : {
            title: "Dokumen siap dibagikan",
            subtitle: "Faktur DP, SPK Dapur, dan Daftar Belanja tersinkron dari angka yang sama.",
          };

  const gatePendingCount =
    unresolvedReviewFlags.length > 0
      ? unresolvedReviewFlags.length
      : !dateValidation.ok || !timeValidation.ok || (requiresPostEditCheck && !postEditConfirmed)
        ? 1
        : 0;

  function scrollToConfirmationGate() {
    if (typeof document === "undefined") return;
    document.getElementById("gerbang-konfirmasi")?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }

  return (
    <div
      className={[
        "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_396px] lg:items-start",
        effectiveStep === 2 && extraction ? "pb-20 lg:pb-0" : "",
      ].join(" ")}
    >
      {/* Kolom Kiri: Meja Kerja Utama */}
      <section aria-label="Alur pencatatan pesanan" className="min-w-0 space-y-5">
        <div className="no-print flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
              {stepHeader.title}
            </h1>
            <p
              className={[
                "mt-0.5 text-sm text-ink-2 max-w-[64ch]",
                effectiveStep !== 1 ? "hidden sm:block" : "",
              ].join(" ")}
            >
              {stepHeader.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={resetDemo}
            aria-label="Reset demo"
            title="Bersihkan draf dan mulai ulang"
            className="inline-flex min-h-[44px] sm:min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-rule bg-card px-3 text-xs font-medium text-ink-2 whitespace-nowrap transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>

        {/* Stepper 3 Tahap Bergaya Tab Garis Bawah (kontras jelas dengan tombol contoh cepat) */}
        <ol
          aria-label="Tahapan pengerjaan"
          className="no-print grid grid-cols-3 border-b border-rule sm:flex sm:items-stretch sm:gap-7"
        >
          {STEPS.map((item) => {
            const active = effectiveStep === item.id;
            const completed = effectiveStep > item.id;
            const locked =
              (item.id === 2 && extraction === null) ||
              (item.id === 3 && !canPublish && activePublishedOrder === null);
            return (
              <li key={item.id} className="min-w-0">
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    if (item.id === 3 && activePublishedOrder === null && canPublish) {
                      handlePublish();
                      return;
                    }
                    setStep(item.id);
                  }}
                  aria-current={active ? "step" : undefined}
                  className={[
                    "flex min-h-[44px] w-full sm:w-auto items-center justify-center sm:justify-start gap-2 border-b-2 -mb-px px-1.5 sm:px-0 text-xs sm:text-sm whitespace-nowrap transition-colors duration-150",
                    active
                      ? "border-accent text-ink font-semibold"
                      : "border-transparent text-ink-2 hover:text-ink",
                    locked ? "opacity-45 cursor-not-allowed hover:text-ink-2" : "",
                  ].join(" ")}
                >
                  <span
                    className={[
                      "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono text-[11px] font-bold",
                      active
                        ? "bg-accent text-accent-ink"
                        : completed
                          ? "bg-[var(--color-ok-bg)] text-[var(--color-ok-ink)]"
                          : "bg-paper-2 text-muted",
                    ].join(" ")}
                  >
                    {completed ? (
                      <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                    ) : (
                      item.code
                    )}
                  </span>
                  <span>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ol>

        {/* Langkah 1: Input Multimodal + Preset (tetap terpasang agar lampiran tidak hilang saat kembali) */}
        <div
          className={effectiveStep === 1 ? "no-print animate-step-enter" : "hidden no-print"}
          aria-hidden={effectiveStep !== 1}
        >
          <StepInput
            key={resetSignal}
            rawChat={rawChat}
            onRawChatChange={setRawChat}
            activePresetId={activePresetId}
            onActivePresetIdChange={setActivePresetId}
            onExtractionComplete={handleExtractionComplete}
            onResetDemo={resetDemo}
            onAttachmentsSummaryChange={handleAttachmentsSummaryChange}
          />
        </div>

        {/* Langkah 2: Review Revisi, Modal Bahan 3 Lapis & Gerbang Manusia */}
        {effectiveStep === 2 && extraction && beforeAfter && (
          <div key="step-2" className="no-print animate-step-enter">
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
          </div>
        )}

        {/* Langkah 3: 3 Dokumen Sinkron (Faktur DP, SPK Dapur, Daftar Belanja) */}
        {effectiveStep === 3 && activePublishedOrder && (
          <div key="step-3" className="animate-step-enter">
            <StepDocuments
              order={activePublishedOrder}
              recipe={selectedRecipe}
              onToggleInStock={handleToggleInStock}
              onBackToReview={() => setStep(2)}
              onStartNewOrder={startNewOrder}
            />
          </div>
        )}
      </section>

      {/* Kolom Kanan (Desktop Sticky Slip Buku Nota) */}
      <aside
        aria-label={extraction === null ? "Slip pratinjau nota" : "Ringkasan modal bahan"}
        className="no-print min-w-0 lg:sticky lg:top-6 lg:self-start lg:border-l lg:border-rule lg:pl-6"
      >
        {extraction === null ? (
          <div className="rounded-lg border border-rule bg-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-dashed border-rule-2 bg-paper-2/65 px-4 py-3">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-2">
                Slip Pratinjau Kerja
              </span>
              <span className="font-mono text-xs font-bold text-ink">DRAF BARU</span>
            </div>

            {/* Status Masukan Aktif */}
            <div className="px-4 py-3.5 space-y-2 border-b border-dashed border-rule-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                Masukan Siap Diproses
              </p>
              <dl className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-2">Obrolan WA</dt>
                  <dd className="nr-tabular tabular-nums font-semibold text-ink">
                    {chatLineCount > 0 ? `${chatLineCount} baris teks` : "Belum diisi"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-2">Screenshot WA</dt>
                  <dd className="nr-tabular tabular-nums font-medium text-ink">
                    {inputAttachments.screenshotCount > 0
                      ? `${inputAttachments.screenshotCount} foto`
                      : "Opsional"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-2">Foto Nota Pasar</dt>
                  <dd className="nr-tabular tabular-nums font-medium text-ink">
                    {inputAttachments.hasReceipt ? "Terlampir (Lapis 2)" : "Opsional"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-2">Voice Note</dt>
                  <dd className="nr-tabular tabular-nums font-medium text-ink">
                    {inputAttachments.hasVoiceNote ? "Terlampir" : "Opsional"}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Acuan Inti Pasar Beringharjo Live */}
            <div className="px-4 py-3.5 space-y-2 border-b border-dashed border-rule-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Acuan Beringharjo
                </p>
                <Link
                  href="/harga-pasar"
                  className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-0.5 text-[11px] font-semibold text-accent hover:underline"
                >
                  <span>Semua harga</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
              <dl className="space-y-1.5 text-xs">
                {coreBenchmarks.map((item) => (
                  <div key={item.ingredientId} className="flex items-baseline justify-between gap-3">
                    <dt className="text-ink-2 truncate">{item.name}</dt>
                    <dd className="nr-tabular tabular-nums font-semibold text-ink whitespace-nowrap">
                      {formatRupiah(item.pricePerUnit)}/{item.unit}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* 3 Dokumen Output Tersinkron */}
            <div className="px-4 py-3.5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                3 Dokumen Akan Terbit
              </p>
              <ul className="space-y-1.5 text-xs">
                <li className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">01 · Faktur DP Pelanggan</span>
                  <span className="text-muted">Nol bocor HPP</span>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">02 · SPK Dapur</span>
                  <span className="text-muted">Tanpa harga</span>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">03 · Daftar Belanja</span>
                  <span className="text-muted">Per 5 lapak</span>
                </li>
              </ul>
            </div>

            <div className="border-t border-rule bg-paper-2/40 px-4 py-2.5 text-[11px] text-ink-2 leading-relaxed">
              Setelah diproses, slip ini otomatis menampilkan Modal Bahan, Margin Kotor, dan Uang
              Belanja Pasar secara langsung.
            </div>
          </div>
        ) : (
          <div className="animate-step-enter rounded-lg border border-rule bg-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-dashed border-rule-2 bg-paper-2/65 px-4 py-3">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-2">
                Slip Ringkasan Pesanan
              </span>
              <span className="font-mono text-xs font-bold text-ink">
                {activePublishedOrder?.orderId ?? draftOrderId ?? "DRAF"}
              </span>
            </div>

            {/* Angka Inti (Modal Bahan & Margin) */}
            <div className="grid grid-cols-2 divide-x divide-rule border-b border-dashed border-rule-2 bg-paper/45">
              <div className="px-4 py-3.5">
                <span className="block text-[11px] font-medium uppercase tracking-wide text-ink-2">
                  Modal Bahan
                </span>
                <p
                  key={`hpp-${activeCalc?.totalHppBahan ?? 0}`}
                  className="nr-tabular tabular-nums mt-0.5 text-lg font-bold text-ink animate-num-flash"
                >
                  {activeCalc ? formatRupiah(activeCalc.totalHppBahan) : "-"}
                </p>
                <span className="nr-tabular tabular-nums text-xs text-ink-2">
                  {activeCalc ? `${formatRupiah(activeCalc.hppPerBox)}/box` : ""}
                </span>
              </div>

              <div className="px-4 py-3.5">
                <span className="block text-[11px] font-medium uppercase tracking-wide text-ink-2">
                  Margin Kotor
                </span>
                <p
                  key={`margin-${activeCalc?.grossMarginPct ?? 0}`}
                  className={[
                    "nr-tabular tabular-nums mt-0.5 text-lg font-bold animate-num-flash",
                    activeCalc?.marginStatus === "PERINGATAN"
                      ? "text-[var(--color-danger-ink)]"
                      : "text-[var(--color-ok-ink)]",
                  ].join(" ")}
                >
                  {activeCalc ? formatPercent(activeCalc.grossMarginPct) : "-"}
                </p>
                <span
                  className={[
                    "text-xs font-medium",
                    activeCalc?.marginStatus === "PERINGATAN"
                      ? "text-[var(--color-danger-ink)]"
                      : "text-[var(--color-ok-ink)]",
                  ].join(" ")}
                >
                  {activeCalc
                    ? activeCalc.marginStatus === "AMAN"
                      ? "Aman sesuai target"
                      : "Di bawah target"
                    : ""}
                </span>
              </div>
            </div>

            <dl className="divide-y divide-dashed divide-rule px-4 text-sm">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-ink-2">Uang Belanja Pasar</dt>
                <dd
                  key={`cash-${activeCalc?.totalMarketCashNeeded ?? 0}`}
                  className="nr-tabular tabular-nums font-bold text-accent animate-num-flash px-1 -mr-1"
                >
                  {activeCalc ? formatRupiah(activeCalc.totalMarketCashNeeded) : "-"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-ink-2">Perlu Dicek</dt>
                <dd
                  className={[
                    "nr-tabular tabular-nums font-semibold",
                    unresolvedReviewFlags.length > 0
                      ? "text-[var(--color-warn-ink)]"
                      : "text-[var(--color-ok-ink)]",
                  ].join(" ")}
                >
                  {unresolvedReviewFlags.length > 0
                    ? `${unresolvedReviewFlags.length} item tersisa`
                    : "Semua beres"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-ink-2">Revisi Batal</dt>
                <dd className="nr-tabular tabular-nums font-medium text-ink">
                  {`${cancelledRevisionCount} revisi`}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-ink-2">Sumber baca</dt>
                <dd className="nr-tabular tabular-nums text-xs font-medium text-ink-2 text-right">
                  {sourceBadgeLabel(extractMeta, extraction !== null)}
                </dd>
              </div>
            </dl>

            <div className="border-t border-rule bg-paper-2/40 px-4 py-2.5 text-[11px] text-ink-2 leading-relaxed">
              Perhitungan harga, konversi gram/ml, dan margin kotor dijalankan otomatis oleh kode
              di browser tanpa memanggil AI.
            </div>

            {effectiveStep === 2 && (
              <div className="hidden lg:block border-t border-rule bg-card px-4 py-3">
                {canPublish ? (
                  <button
                    type="button"
                    onClick={handlePublish}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)]"
                  >
                    <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Terbitkan 3 Dokumen</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={scrollToConfirmationGate}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] px-4 text-xs font-semibold text-[var(--color-warn-ink)] whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-warn-bg)]/80"
                  >
                    <span>
                      {unresolvedReviewFlags.length > 0
                        ? `Lompat ke Gerbang Cek (${unresolvedReviewFlags.length} item)`
                        : "Lompat ke Gerbang Konfirmasi"}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Mobile Sticky Mini Summary Bar khusus Langkah 2 (menempel di atas MobileBottomNav) */}
      {effectiveStep === 2 && extraction && beforeAfter && (
        <div
          role="region"
          aria-label="Ringkasan cepat modal dan margin"
          className="no-print fixed inset-x-0 md:left-[232px] bottom-[calc(54px+env(safe-area-inset-bottom))] md:bottom-0 z-[var(--z-sticky)] border-t border-rule bg-card/95 backdrop-blur-sm px-3 py-2 lg:hidden"
        >
          <div className="mx-auto flex max-w-md items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <div
                key={`m-hpp-${beforeAfter.after.totalHppBahan}`}
                className="min-w-0 animate-num-flash px-1 -ml-1"
              >
                <span className="block text-xs text-ink-2 leading-tight">Modal Bahan</span>
                <strong className="nr-tabular tabular-nums block text-sm font-bold text-ink truncate">
                  {formatRupiah(beforeAfter.after.totalHppBahan)}
                </strong>
              </div>
              <span className="h-7 w-px bg-rule shrink-0" aria-hidden="true" />
              <div
                key={`m-margin-${beforeAfter.after.grossMarginPct}`}
                className="min-w-0 animate-num-flash px-1"
              >
                <span className="block text-xs text-ink-2 leading-tight">Margin</span>
                <strong
                  className={[
                    "nr-tabular tabular-nums block text-sm font-bold",
                    beforeAfter.after.marginStatus === "PERINGATAN"
                      ? "text-[var(--color-danger-ink)]"
                      : "text-[var(--color-ok-ink)]",
                  ].join(" ")}
                >
                  {formatPercent(beforeAfter.after.grossMarginPct)}
                </strong>
              </div>
            </div>

            {canPublish ? (
              <button
                type="button"
                onClick={handlePublish}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-accent-hover"
              >
                Terbitkan
              </button>
            ) : (
              <button
                type="button"
                onClick={scrollToConfirmationGate}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] px-3 text-xs font-semibold text-[var(--color-warn-ink)] whitespace-nowrap transition-colors duration-150"
              >
                {gatePendingCount > 0
                  ? `${unresolvedReviewFlags.length > 0 ? `Cek ${unresolvedReviewFlags.length} item` : "Periksa & Cek"}`
                  : "Lanjut Terbit"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
