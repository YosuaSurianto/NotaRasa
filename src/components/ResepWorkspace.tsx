"use client";

import { useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  ChefHat,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  ScanText,
  Trash2,
  X,
} from "lucide-react";
import { NumericInput } from "@/components/NumericInput";
import { compressImageToUnder200KB, formatFileSize } from "@/lib/imageCompressor";
import type {
  ParseRecipeData,
  ParseRecipeResponse,
  ParsedRecipeIngredientNote,
} from "@/types/notarasa";
import {
  DEFAULT_RECIPES,
  MARKET_PRICES_JOGJA,
  STALL_LABEL,
  STALL_ORDER,
  calculateOrder,
  formatDecimal,
  formatPercent,
  formatRupiah,
} from "@/lib/reviewCalculator";
import {
  deleteRecipe,
  getServerStorageSnapshot,
  getStorageSnapshot,
  hasCustomRecipes,
  loadMarketPrices,
  loadRecipes,
  resetRecipes,
  subscribeStorage,
  upsertRecipe,
  type MarketStall,
  type StoredMarketPrice,
  type StoredRecipe,
  type StoredRecipeIngredient,
  type UnitType,
} from "@/lib/storage";

const UNITS: readonly UnitType[] = ["kg", "ons", "gram", "liter", "ml", "pcs", "paket"];
const PARSE_RECIPE_TIMEOUT_MS = 55_000;
const SAMPLE_AI_RECIPE_TEXT =
  "Nasi Liwet Ayam Suwir untuk 40 box, harga jual 22 ewu per box. Bahannya: beras 4 kg, ayam karkas 4 kg, santan 2 liter, bawang merah 4 ons, bawang putih 2 ons, minyak goreng 1 liter, box mika biasa 40 pcs, garam secukupnya.";

interface AiDraftPhoto {
  name: string;
  dataUrl: string;
  compressedBytes: number;
  file: File;
}

interface AiDraftFeedback {
  warnings: string[];
  skipped: ParseRecipeData["skipped"];
  notesById: Record<string, ParsedRecipeIngredientNote>;
  needsReview: boolean;
  latencyMs: number;
}

const DEFAULT_STALL_BY_INGREDIENT: ReadonlyMap<string, MarketStall> = (() => {
  const map = new Map<string, MarketStall>();
  for (const recipe of DEFAULT_RECIPES) {
    for (const ing of recipe.ingredients) {
      if (!map.has(ing.ingredientId)) {
        map.set(ing.ingredientId, ing.stall);
      }
    }
  }
  map.set("box-premium", "KEMASAN");
  return map;
})();

interface DraftIngredientRow extends StoredRecipeIngredient {
  rowKey: string;
  isCustom: boolean;
}

function slugifyRecipeName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return base || `resep-${Date.now()}`;
}

export function ResepWorkspace() {
  const storageRevision = useSyncExternalStore(
    subscribeStorage,
    getStorageSnapshot,
    getServerStorageSnapshot,
  );
  const isClient = storageRevision >= 0;
  return (
    <ResepWorkspaceInner
      key={isClient ? "client" : "ssr"}
      isClient={isClient}
      storageRevision={storageRevision}
    />
  );
}

function ResepWorkspaceInner({
  isClient,
  storageRevision,
}: {
  isClient: boolean;
  storageRevision: number;
}) {
  const recipes = useMemo(
    () => (isClient ? loadRecipes(DEFAULT_RECIPES) : [...DEFAULT_RECIPES]),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memicu muat ulang saat localStorage berubah lintas halaman/tab
    [isClient, storageRevision],
  );
  const isCustomized = useMemo(
    () => (isClient ? hasCustomRecipes() : false),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memicu muat ulang status kustomisasi
    [isClient, storageRevision],
  );
  const marketPrices = useMemo(
    () => (isClient ? loadMarketPrices(MARKET_PRICES_JOGJA) : [...MARKET_PRICES_JOGJA]),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memicu muat ulang harga pasar terbaru
    [isClient, storageRevision],
  );
  const marketPriceMap = useMemo(
    () => new Map<string, StoredMarketPrice>(marketPrices.map((p) => [p.ingredientId, p])),
    [marketPrices],
  );

  // State editor tambah / edit resep langsung di UI
  const editorSectionRef = useRef<HTMLElement | null>(null);
  const nextRowSeqRef = useRef<number>(0);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);
  const [draftName, setDraftName] = useState<string>("");
  const [draftPortions, setDraftPortions] = useState<number>(50);
  const [draftSellPrice, setDraftSellPrice] = useState<number>(18000);
  const [draftIngredients, setDraftIngredients] = useState<DraftIngredientRow[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [expandedRecipeIds, setExpandedRecipeIds] = useState<Record<string, boolean>>({});

  // State AI Recipe Onboarding (/api/parse-recipe)
  const [isAiPanelOpen, setIsAiPanelOpen] = useState<boolean>(false);
  const [aiRecipeText, setAiRecipeText] = useState<string>("");
  const [aiPhoto, setAiPhoto] = useState<AiDraftPhoto | null>(null);
  const [isCompressingPhoto, setIsCompressingPhoto] = useState<boolean>(false);
  const [isParsingRecipe, setIsParsingRecipe] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiDraftFeedback, setAiDraftFeedback] = useState<AiDraftFeedback | null>(null);
  const aiGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const aiCameraInputRef = useRef<HTMLInputElement | null>(null);
  const parseInFlightRef = useRef<boolean>(false);
  const aiParseCacheRef = useRef<Map<string, ParseRecipeData>>(new Map());

  function allocateRowKey(): string {
    nextRowSeqRef.current += 1;
    return `ing-row-${nextRowSeqRef.current}`;
  }

  function makeEmptyIngredientRow(): DraftIngredientRow {
    const first = marketPrices.find((p) => p.ingredientId === "beras") ?? marketPrices[0];
    const id = first?.ingredientId ?? "beras";
    return {
      rowKey: allocateRowKey(),
      isCustom: false,
      ingredientId: id,
      name: first?.name ?? "Beras",
      quantityPerBase: 1,
      unit: first?.unit ?? "kg",
      stall: DEFAULT_STALL_BY_INGREDIENT.get(id) ?? "SEMBAKO",
      fixedPerOrder: false,
    };
  }

  function scrollEditorIntoView() {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      editorSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function toggleRecipeExpanded(recipeId: string) {
    setExpandedRecipeIds((prev) => ({ ...prev, [recipeId]: !prev[recipeId] }));
  }

  const editorPreviewCalc = useMemo(() => {
    if (!isEditorOpen || draftIngredients.length === 0) {
      return null;
    }
    const tempRecipe: StoredRecipe = {
      id: editingId ?? "preview",
      name: draftName || "Resep Baru",
      basePortions: Math.max(1, draftPortions),
      defaultSellPrice: Math.max(0, draftSellPrice),
      ingredients: draftIngredients,
    };
    return calculateOrder({
      recipe: tempRecipe,
      quantity: tempRecipe.basePortions,
      packagingType: "BIASA",
      addons: [],
      sellPricePerBox: tempRecipe.defaultSellPrice,
      overheadOptional: 0,
      prices: marketPriceMap,
    });
  }, [
    isEditorOpen,
    editingId,
    draftName,
    draftPortions,
    draftSellPrice,
    draftIngredients,
    marketPriceMap,
  ]);

  const unpricedCustomCount = useMemo(
    () =>
      editorPreviewCalc?.warnings.filter((w) => w.key.startsWith("price:")).length ?? 0,
    [editorPreviewCalc],
  );

  function openNewRecipeEditor() {
    setFormError(null);
    setStatusNotice(null);
    setAiDraftFeedback(null);
    setEditingId(null);
    setDraftName("");
    setDraftPortions(50);
    setDraftSellPrice(18000);
    setDraftIngredients([
      makeEmptyIngredientRow(),
      {
        rowKey: allocateRowKey(),
        isCustom: false,
        ingredientId: "box-biasa",
        name: "Box mika biasa",
        quantityPerBase: 50,
        unit: "pcs",
        stall: "KEMASAN",
        fixedPerOrder: false,
      },
    ]);
    setIsEditorOpen(true);
    scrollEditorIntoView();
  }

  function openEditRecipeEditor(recipe: StoredRecipe) {
    setFormError(null);
    setStatusNotice(null);
    setAiDraftFeedback(null);
    setEditingId(recipe.id);
    setDraftName(recipe.name);
    setDraftPortions(recipe.basePortions);
    setDraftSellPrice(recipe.defaultSellPrice);
    setDraftIngredients(
      recipe.ingredients.map((ing) => ({
        ...ing,
        rowKey: allocateRowKey(),
        isCustom: !marketPriceMap.has(ing.ingredientId),
      })),
    );
    setIsEditorOpen(true);
    scrollEditorIntoView();
  }

  async function handleAiPhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAiError(null);
    setIsCompressingPhoto(true);
    try {
      const compressed = await compressImageToUnder200KB(file);
      setAiPhoto({
        name: compressed.file.name,
        dataUrl: compressed.dataUrl,
        compressedBytes: compressed.compressedBytes,
        file: compressed.file,
      });
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : "Gagal memproses foto catatan resep. Gunakan JPG, PNG, atau WebP.",
      );
    } finally {
      setIsCompressingPhoto(false);
    }
  }

  function clearAiPhoto() {
    setAiPhoto(null);
    if (aiGalleryInputRef.current) aiGalleryInputRef.current.value = "";
    if (aiCameraInputRef.current) aiCameraInputRef.current.value = "";
  }

  function applyParsedRecipeDraft(data: ParseRecipeData, latencyMs: number) {
    const { recipe, notes, skipped, warnings, needsReview } = data;
    const notesById: Record<string, ParsedRecipeIngredientNote> = {};
    for (const note of notes) {
      notesById[note.ingredientId] = note;
    }
    setEditingId(null);
    setDraftName(recipe.name);
    setDraftPortions(recipe.basePortions);
    setDraftSellPrice(recipe.defaultSellPrice);
    setDraftIngredients(
      recipe.ingredients.map((ing) => ({
        ...ing,
        rowKey: allocateRowKey(),
        isCustom: !marketPriceMap.has(ing.ingredientId),
      })),
    );
    setAiDraftFeedback({
      warnings,
      skipped,
      notesById,
      needsReview,
      latencyMs,
    });
    setFormError(null);
    setIsEditorOpen(true);
    setIsAiPanelOpen(false);
    scrollEditorIntoView();
  }

  async function handleParseRecipeWithAi() {
    if (parseInFlightRef.current || isParsingRecipe || isCompressingPhoto) return;
    setAiError(null);
    setStatusNotice(null);

    const trimmedText = aiRecipeText.trim();
    if (trimmedText === "" && !aiPhoto) {
      setAiError("Tulis kalimat resep santai atau unggah foto catatan resep terlebih dahulu.");
      return;
    }

    const cacheKey = `${trimmedText}::${
      aiPhoto
        ? `${aiPhoto.name}:${aiPhoto.compressedBytes}:${aiPhoto.dataUrl.slice(0, 64)}:${aiPhoto.dataUrl.slice(-64)}`
        : "no-photo"
    }`;
    const cachedData = aiParseCacheRef.current.get(cacheKey);
    if (cachedData) {
      applyParsedRecipeDraft(cachedData, 1);
      return;
    }

    parseInFlightRef.current = true;
    setIsParsingRecipe(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), PARSE_RECIPE_TIMEOUT_MS);

    try {
      const formData = new FormData();
      if (trimmedText) {
        formData.append("text", trimmedText);
      }
      if (aiPhoto) {
        formData.append("photo", aiPhoto.file, aiPhoto.name);
      }
      const existingIds = recipes
        .map((r) => r.id)
        .filter((id) => /^[A-Za-z0-9_-]{1,80}$/.test(id))
        .slice(0, 200);
      if (existingIds.length > 0) {
        formData.append("existingIds", JSON.stringify(existingIds));
      }

      const response = await fetch("/api/parse-recipe", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      let parsedBody: ParseRecipeResponse | null = null;
      try {
        parsedBody = (await response.json()) as ParseRecipeResponse;
      } catch {
        parsedBody = null;
      }

      if (response.ok && parsedBody && parsedBody.ok) {
        aiParseCacheRef.current.set(cacheKey, parsedBody.data);
        applyParsedRecipeDraft(parsedBody.data, parsedBody.meta.latencyMs);
        return;
      }

      const fallbackReason =
        parsedBody && !parsedBody.ok && parsedBody.reason
          ? parsedBody.reason
          : "Pembaca resep AI sedang sibuk. Silakan isi resep secara manual lewat tombol Tambah Resep Baru.";
      setAiError(fallbackReason);
    } catch {
      setAiError(
        "Koneksi ke pembaca resep AI terputus atau melewati batas waktu. Anda tetap bisa mengisi resep secara manual.",
      );
    } finally {
      window.clearTimeout(timeoutId);
      setIsParsingRecipe(false);
      parseInFlightRef.current = false;
    }
  }

  function handleSaveRecipe() {
    setFormError(null);
    const cleanName = draftName.trim();
    if (!cleanName) {
      setFormError("Nama resep wajib diisi.");
      return;
    }
    if (!Number.isFinite(draftPortions) || draftPortions < 1) {
      setFormError("Patokan porsi minimal 1 box.");
      return;
    }
    if (draftIngredients.length === 0) {
      setFormError("Tambahkan minimal 1 bahan ke dalam resep.");
      return;
    }

    for (let i = 0; i < draftIngredients.length; i += 1) {
      const ing = draftIngredients[i];
      if (!ing.name.trim()) {
        setFormError(`Nama bahan pada baris ke-${i + 1} wajib diisi.`);
        return;
      }
      if (!Number.isFinite(ing.quantityPerBase) || ing.quantityPerBase <= 0) {
        setFormError(`Takaran bahan "${ing.name.trim()}" harus lebih dari 0.`);
        return;
      }
    }

    const usedIds = new Set<string>();
    const sanitizedIngredients: StoredRecipeIngredient[] = draftIngredients.map((ing, idx) => {
      const cleanIngName = ing.name.trim();
      let candidateId: string;
      if (ing.isCustom) {
        const baseSlug = slugifyRecipeName(cleanIngName);
        candidateId = marketPriceMap.has(baseSlug) ? `${baseSlug}-kustom` : baseSlug;
      } else {
        candidateId = ing.ingredientId.trim() || slugifyRecipeName(cleanIngName || `bahan-${idx + 1}`);
      }

      if (usedIds.has(candidateId)) {
        let suffix = 2;
        while (usedIds.has(`${candidateId}-${suffix}`)) {
          suffix += 1;
        }
        candidateId = `${candidateId}-${suffix}`;
      }
      usedIds.add(candidateId);

      return {
        ingredientId: candidateId,
        name: cleanIngName,
        quantityPerBase: ing.quantityPerBase,
        unit: ing.unit,
        stall: ing.stall,
        fixedPerOrder: Boolean(ing.fixedPerOrder),
      };
    });

    const baseId = editingId ?? slugifyRecipeName(cleanName);
    const id =
      !editingId && recipes.some((r) => r.id === baseId)
        ? `${baseId}-${Date.now().toString(36)}`
        : baseId;

    const nextRecipe: StoredRecipe = {
      id,
      name: cleanName,
      basePortions: Math.round(draftPortions),
      defaultSellPrice: Math.max(0, Math.round(draftSellPrice)),
      ingredients: sanitizedIngredients,
    };

    const { result } = upsertRecipe(nextRecipe, DEFAULT_RECIPES);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }

    setIsEditorOpen(false);
    setAiDraftFeedback(null);
    setStatusNotice(`Resep "${nextRecipe.name}" tersimpan lokal di browser.`);
  }

  function handleDeleteRecipe(recipe: StoredRecipe) {
    if (recipes.length <= 1) {
      setStatusNotice("Minimal harus tersisa 1 resep agar halaman pesanan tetap berfungsi.");
      return;
    }
    const { result } = deleteRecipe(recipe.id, DEFAULT_RECIPES);
    if (!result.ok) {
      setStatusNotice(result.message);
      return;
    }
    if (editingId === recipe.id) {
      setIsEditorOpen(false);
    }
    setStatusNotice(`Resep "${recipe.name}" dihapus.`);
  }

  function handleResetDefaultRecipes() {
    resetRecipes();
    setIsEditorOpen(false);
    setStatusNotice("4 resep master Jogja berhasil dipulihkan.");
  }

  function updateIngredientRow(index: number, patch: Partial<DraftIngredientRow>) {
    setDraftIngredients((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Halaman Resep */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
            Resep &amp; Takaran Bahan
          </h1>
          <p className="mt-0.5 text-sm text-ink-2 max-w-[64ch]">
            Kelola resep katering (4 resep master Jogja + resep kustom). Perubahan
            langsung dipakai untuk menghitung Modal Bahan pada menu Pesanan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isCustomized && (
            <button
              type="button"
              onClick={handleResetDefaultRecipes}
              className="inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-1.5 rounded-lg border border-rule bg-card px-3 text-xs font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Pulihkan 4 Resep Awal</span>
            </button>
          )}
          <button
            type="button"
            onClick={openNewRecipeEditor}
            className="inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)]"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tambah Resep Baru</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          role="status"
          className="rounded-lg border border-[var(--color-ok-rule)] bg-[var(--color-ok-bg)] px-4 py-2.5 text-sm font-medium text-[var(--color-ok-ink)]"
        >
          {statusNotice}
        </div>
      )}

      {/* Panel AI Recipe Onboarding (/api/parse-recipe): teks santai atau foto catatan resep */}
      <section
        aria-label="Pindai resep baru pakai AI"
        className="rounded-lg border border-rule bg-card overflow-hidden"
      >
        <button
          type="button"
          aria-expanded={isAiPanelOpen}
          onClick={() => setIsAiPanelOpen((prev) => !prev)}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-paper/70"
        >
          <div className="flex items-center gap-3 min-w-0">
            <ScanText className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0">
              <span className="block text-sm font-bold text-ink">
                Pindai Catatan / Foto Resep (AI)
              </span>
              <span className="block text-xs text-ink-2">
                Ketik kalimat resep santai atau unggah foto buku resep, AI pecah ke draf tabel siap cek
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent whitespace-nowrap shrink-0">
            <span>{isAiPanelOpen ? "Tutup" : "Buka"}</span>
            {isAiPanelOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>

        {isAiPanelOpen && (
          <div className="border-t border-rule bg-paper/55 p-4 space-y-3.5 animate-step-enter">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="ai-recipe-text" className="text-xs font-semibold text-ink">
                  Tulis resep santai (sebutkan jumlah porsi/box)
                </label>
                <button
                  type="button"
                  disabled={isParsingRecipe}
                  onClick={() => {
                    setAiError(null);
                    setAiRecipeText(SAMPLE_AI_RECIPE_TEXT);
                  }}
                  className="inline-flex min-h-[44px] sm:min-h-[34px] items-center rounded-md border border-rule bg-card px-2.5 text-xs font-medium text-accent transition-colors duration-150 hover:bg-paper-2 disabled:opacity-55"
                >
                  Isi contoh cepat
                </button>
              </div>
              <textarea
                id="ai-recipe-text"
                rows={3}
                maxLength={4000}
                disabled={isParsingRecipe}
                value={aiRecipeText}
                onChange={(e) => setAiRecipeText(e.target.value)}
                placeholder="Contoh: Nasi Liwet 40 box, jual 22 ewu/box. Beras 4 kg, ayam karkas 4 kg, santan 2 liter, bawang merah 4 ons..."
                className="nr-input text-base resize-y min-h-[5.5rem]"
              />
            </div>

            {/* 2 opsi foto catatan resep: Galeri atau Kamera langsung */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-ink">
                Atau unggah foto catatan buku resep (opsional, dikompres &lt;200 KB)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="ai-recipe-photo-gallery"
                  className={[
                    "inline-flex min-h-[44px] sm:min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-md border border-rule bg-card px-3.5 text-xs font-semibold text-ink transition-colors duration-150 hover:bg-paper-2",
                    isParsingRecipe || isCompressingPhoto ? "opacity-55 pointer-events-none" : "",
                  ].join(" ")}
                >
                  <ImagePlus className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <span>Pilih Foto dari Galeri</span>
                </label>
                <input
                  ref={aiGalleryInputRef}
                  id="ai-recipe-photo-gallery"
                  type="file"
                  accept="image/*"
                  disabled={isParsingRecipe || isCompressingPhoto}
                  onChange={handleAiPhotoChange}
                  className="sr-only"
                />

                <label
                  htmlFor="ai-recipe-photo-camera"
                  className={[
                    "inline-flex min-h-[44px] sm:min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-md border border-rule bg-card px-3.5 text-xs font-semibold text-ink transition-colors duration-150 hover:bg-paper-2",
                    isParsingRecipe || isCompressingPhoto ? "opacity-55 pointer-events-none" : "",
                  ].join(" ")}
                >
                  <Camera className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <span>Jepret Foto Catatan</span>
                </label>
                <input
                  ref={aiCameraInputRef}
                  id="ai-recipe-photo-camera"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={isParsingRecipe || isCompressingPhoto}
                  onChange={handleAiPhotoChange}
                  className="sr-only"
                />
              </div>

              {isCompressingPhoto && (
                <p className="inline-flex items-center gap-1.5 text-xs text-ink-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Memperkecil foto &lt;200 KB...</span>
                </p>
              )}

              {aiPhoto && (
                <div className="flex items-center justify-between gap-3 rounded-md border border-rule bg-card p-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element -- Pratinjau data URL lokal hasil kompresi */}
                    <img
                      src={aiPhoto.dataUrl}
                      alt={`Foto catatan resep: ${aiPhoto.name}`}
                      className="h-11 w-11 shrink-0 rounded border border-rule object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-ink">{aiPhoto.name}</p>
                      <p className="nr-tabular tabular-nums text-xs text-ink-2">
                        {formatFileSize(aiPhoto.compressedBytes)} siap dipindai
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isParsingRecipe}
                    onClick={clearAiPhoto}
                    aria-label="Hapus foto catatan resep"
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] shrink-0 items-center justify-center rounded-md border border-rule bg-paper text-ink-2 transition-colors duration-150 hover:text-[var(--color-danger-ink)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {aiError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/75 px-3 py-2.5 text-xs text-[var(--color-warn-ink)]"
              >
                <span className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                  <span>{aiError}</span>
                </span>
                <button
                  type="button"
                  onClick={openNewRecipeEditor}
                  className="inline-flex min-h-[44px] sm:min-h-[34px] shrink-0 items-center rounded-md border border-[var(--color-warn-rule)] bg-card px-2.5 font-semibold text-ink transition-colors duration-150 hover:bg-paper-2"
                >
                  Isi manual saja
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3">
              <p className="text-xs text-ink-2">
                Hasil pindai masuk sebagai <strong>draf</strong> dulu untuk dicek pemilik sebelum disimpan.
              </p>
              <button
                type="button"
                disabled={isParsingRecipe || isCompressingPhoto}
                onClick={handleParseRecipeWithAi}
                className="inline-flex min-h-[44px] sm:min-h-[42px] items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors duration-150 hover:bg-[var(--color-accent-hover)] disabled:opacity-55"
              >
                {isParsingRecipe ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                    <span>Membaca resep...</span>
                  </>
                ) : (
                  <>
                    <ScanText className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Pecah Jadi Tabel Resep</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Panel Tambah / Edit Resep Langsung di UI */}
      {isEditorOpen && (
        <section
          ref={editorSectionRef}
          aria-label={editingId ? "Edit resep" : "Tambah resep baru"}
          className="animate-step-enter rounded-lg border border-rule bg-card p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-rule pb-3">
            <h2 className="text-lg font-bold text-ink">
              {editingId ? "Edit Resep" : aiDraftFeedback ? "Draf Resep Hasil Pindai AI" : "Tambah Resep Baru"}
            </h2>
            <button
              type="button"
              onClick={() => {
                setIsEditorOpen(false);
                setAiDraftFeedback(null);
              }}
              aria-label="Tutup editor resep"
              className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] items-center justify-center rounded-md border border-rule bg-paper text-ink-2 transition-colors duration-150 hover:bg-paper-2"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {aiDraftFeedback && (
            <div
              role="status"
              className="rounded-md border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/65 p-3 text-xs text-[var(--color-warn-ink)] space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold text-ink">
                    Draf siap diperiksa ({aiDraftFeedback.latencyMs} ms). Cek takaran dan satuan sebelum menekan Simpan Resep.
                  </p>
                  {aiDraftFeedback.warnings.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-ink">
                      {aiDraftFeedback.warnings.map((w, idx) => (
                        <li key={`warn-${idx}`}>{w}</li>
                      ))}
                    </ul>
                  )}
                  {aiDraftFeedback.skipped.length > 0 && (
                    <p className="text-ink-2">
                      <strong>Bahan dilewati (tanpa takaran pasti):</strong>{" "}
                      {aiDraftFeedback.skipped.map((s) => `${s.name} (${s.reason})`).join("; ")}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <label htmlFor="recipe-name-input" className="mb-1 block text-xs font-semibold text-ink">
                Nama resep
              </label>
              <input
                id="recipe-name-input"
                type="text"
                maxLength={80}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Contoh: Nasi Liwet Solo Ayam Suwir"
                className="nr-input text-base"
              />
            </div>

            <div>
              <label htmlFor="recipe-portions-input" className="mb-1 block text-xs font-semibold text-ink">
                Patokan porsi (box)
              </label>
              <NumericInput
                id="recipe-portions-input"
                min={1}
                max={10000}
                step={1}
                value={draftPortions}
                onCommit={setDraftPortions}
                className="nr-input nr-tabular tabular-nums text-base"
              />
            </div>

            <div>
              <label htmlFor="recipe-price-input" className="mb-1 block text-xs font-semibold text-ink">
                Harga jual default (Rp / box)
              </label>
              <NumericInput
                id="recipe-price-input"
                min={0}
                max={10000000}
                step={500}
                value={draftSellPrice}
                onCommit={setDraftSellPrice}
                className="nr-input nr-tabular tabular-nums text-base"
              />
            </div>

            <div className="rounded-xl border border-rule bg-paper-2/60 px-3 py-2 flex flex-col justify-center">
              <span className="text-xs text-ink-2">Pratinjau Modal Bahan</span>
              <span className="nr-tabular tabular-nums text-sm font-bold text-ink">
                {editorPreviewCalc
                  ? `${formatRupiah(editorPreviewCalc.totalHppBahan)} (${formatRupiah(editorPreviewCalc.hppPerBox)}/box · ${formatPercent(editorPreviewCalc.grossMarginPct)})`
                  : "-"}
              </span>
              {unpricedCustomCount > 0 && (
                <span className="mt-0.5 text-xs text-[var(--color-warn-ink)]">
                  {unpricedCustomCount} bahan kustom belum punya harga acuan (isi saat periksa pesanan).
                </span>
              )}
            </div>
          </div>

          {/* Daftar Bahan Editor */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink min-w-0">
                Bahan &amp; Takaran ({draftIngredients.length} item)
              </h3>
              <button
                type="button"
                onClick={() =>
                  setDraftIngredients((prev) => [...prev, makeEmptyIngredientRow()])
                }
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-rule bg-paper-2 px-3.5 text-xs font-semibold text-ink whitespace-nowrap hover:bg-paper-3 active:scale-[0.97] transition-all"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Tambah Bahan</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {draftIngredients.map((ing, idx) => {
                const aiNote =
                  aiDraftFeedback && Object.hasOwn(aiDraftFeedback.notesById, ing.ingredientId)
                    ? aiDraftFeedback.notesById[ing.ingredientId]
                    : undefined;
                return (
                <div
                  key={ing.rowKey}
                  className={[
                    "rounded-xl border p-3 space-y-2.5",
                    aiNote?.needsReview || aiNote?.priceSource === "MANUAL"
                      ? "border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/45"
                      : "border-rule bg-paper-2/50",
                  ].join(" ")}
                >
                  {aiNote && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-ink-2">
                        Kutipan: &ldquo;{aiNote.sourceQuote || ing.name}&rdquo;
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {aiNote.priceSource === "MANUAL" && (
                          <span className="rounded-full border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] px-2 py-0.5 font-medium text-[var(--color-warn-ink)]">
                            Harga isi manual nanti
                          </span>
                        )}
                        {aiNote.needsReview && (
                          <span className="rounded-full border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] px-2 py-0.5 font-semibold text-[var(--color-warn-ink)]">
                            Perlu dicek{aiNote.reviewReason ? `: ${aiNote.reviewReason}` : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1.5fr_0.8fr_0.8fr_1fr]">
                    <div className="min-w-0">
                      <label
                        htmlFor={`ing-catalog-${ing.rowKey}`}
                        className="mb-1 block text-xs text-ink-2"
                      >
                        Bahan (dari katalog)
                      </label>
                      <select
                        id={`ing-catalog-${ing.rowKey}`}
                        value={ing.isCustom ? "__custom__" : ing.ingredientId}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "__custom__") {
                            const catalogEntry = marketPriceMap.get(ing.ingredientId);
                            const nextName =
                              catalogEntry && ing.name === catalogEntry.name ? "" : ing.name;
                            updateIngredientRow(idx, {
                              isCustom: true,
                              ingredientId: `kustom-${ing.rowKey}`,
                              name: nextName,
                            });
                            return;
                          }
                          const found = marketPriceMap.get(val);
                          if (found) {
                            updateIngredientRow(idx, {
                              isCustom: false,
                              ingredientId: found.ingredientId,
                              name: found.name,
                              unit: found.unit,
                              stall:
                                DEFAULT_STALL_BY_INGREDIENT.get(found.ingredientId) ?? ing.stall,
                            });
                          }
                        }}
                        className="nr-input w-full min-w-0 text-base"
                      >
                        {marketPrices.map((p) => (
                          <option key={p.ingredientId} value={p.ingredientId}>
                            {p.name} ({formatRupiah(p.pricePerUnit)}/{p.unit})
                          </option>
                        ))}
                        <option value="__custom__">Bahan kustom lainnya…</option>
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label
                        htmlFor={`ing-qty-${ing.rowKey}`}
                        className="mb-1 block text-xs text-ink-2"
                      >
                        Takaran
                      </label>
                      <NumericInput
                        id={`ing-qty-${ing.rowKey}`}
                        min={0.01}
                        max={100000}
                        allowDecimal
                        value={ing.quantityPerBase}
                        onCommit={(val) => updateIngredientRow(idx, { quantityPerBase: val })}
                        className="nr-input nr-tabular tabular-nums text-base"
                      />
                    </div>

                    <div className="min-w-0">
                      <label
                        htmlFor={`ing-unit-${ing.rowKey}`}
                        className="mb-1 block text-xs text-ink-2"
                      >
                        Satuan
                      </label>
                      <select
                        id={`ing-unit-${ing.rowKey}`}
                        value={ing.unit}
                        onChange={(e) =>
                          updateIngredientRow(idx, { unit: e.target.value as UnitType })
                        }
                        className="nr-input w-full min-w-0 text-base"
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label
                        htmlFor={`ing-stall-${ing.rowKey}`}
                        className="mb-1 block text-xs text-ink-2"
                      >
                        Lapak Pasar
                      </label>
                      <select
                        id={`ing-stall-${ing.rowKey}`}
                        value={ing.stall}
                        onChange={(e) =>
                          updateIngredientRow(idx, { stall: e.target.value as MarketStall })
                        }
                        className="nr-input w-full min-w-0 text-base"
                      >
                        {STALL_ORDER.map((s) => (
                          <option key={s} value={s}>
                            {STALL_LABEL[s]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                      <input
                        type="text"
                        maxLength={80}
                        aria-label={`Nama tampilan bahan baris ${idx + 1}`}
                        value={ing.name}
                        onChange={(e) => updateIngredientRow(idx, { name: e.target.value })}
                        placeholder="Nama bahan di daftar belanja & SPK"
                        className="nr-input text-base sm:w-64"
                      />
                      <label className="inline-flex min-h-[44px] items-center gap-2 text-xs text-ink-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(ing.fixedPerOrder)}
                          onChange={(e) =>
                            updateIngredientRow(idx, { fixedPerOrder: e.target.checked })
                          }
                          className="h-4 w-4 accent-[var(--color-accent)]"
                        />
                        <span>Tetap per pesanan (tidak dikali porsi)</span>
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setDraftIngredients((prev) => prev.filter((_, i) => i !== idx))
                      }
                      disabled={draftIngredients.length <= 1}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rule bg-card px-3 text-xs font-medium text-ink-2 hover:text-[var(--color-danger-ink)] active:scale-[0.97] disabled:opacity-45"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Hapus baris</span>
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-sm font-medium text-[var(--color-danger-ink)]">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsEditorOpen(false)}
              className="min-h-[44px] rounded-xl border border-rule bg-card px-4 text-sm font-medium text-ink hover:bg-paper-2 active:scale-[0.97]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSaveRecipe}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-accent-ink shadow-sm hover:bg-[var(--color-accent-hover)] active:scale-[0.97]"
            >
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Simpan Resep</span>
            </button>
          </div>
        </section>
      )}

      {/* Daftar Resep Bergaya Lembar Buku Resep */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {recipes.map((recipe) => {
          const calc = calculateOrder({
            recipe,
            quantity: recipe.basePortions,
            packagingType: "BIASA",
            addons: [],
            sellPricePerBox: recipe.defaultSellPrice,
            overheadOptional: 0,
            prices: marketPriceMap,
          });
          const isExpanded = Boolean(
            Object.hasOwn(expandedRecipeIds, recipe.id) && expandedRecipeIds[recipe.id],
          );
          const hasHiddenIngredients = recipe.ingredients.length > 5;
          const visibleIngredients = isExpanded
            ? recipe.ingredients
            : recipe.ingredients.slice(0, 5);

          return (
            <article
              key={recipe.id}
              className="rounded-lg border border-rule bg-card overflow-hidden flex flex-col h-full justify-between"
            >
              <div>
                {/* Header Resep */}
                <div className="flex items-start justify-between gap-3 border-b border-rule bg-paper-2/50 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                      <ChefHat className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Patokan {recipe.basePortions} box</span>
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-ink mt-0.5">
                      {recipe.name}
                    </h2>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[11px] uppercase tracking-wide text-ink-2">
                      Harga jual
                    </span>
                    <span className="nr-tabular tabular-nums text-sm font-bold text-ink">
                      {formatRupiah(recipe.defaultSellPrice)}/box
                    </span>
                  </div>
                </div>

                {/* Strip Metrik HPP & Margin */}
                <div className="grid grid-cols-2 divide-x divide-rule border-b border-rule bg-paper/45 text-xs">
                  <div className="px-4 py-2.5">
                    <span className="text-ink-2 block">Modal Bahan ({recipe.basePortions} box)</span>
                    <strong className="nr-tabular tabular-nums text-sm text-ink">
                      {formatRupiah(calc.totalHppBahan)}{" "}
                      <span className="text-xs font-normal text-ink-2">
                        ({formatRupiah(calc.hppPerBox)}/box)
                      </span>
                    </strong>
                  </div>
                  <div className="px-4 py-2.5 text-right">
                    <span className="text-ink-2 block">Margin kotor</span>
                    <strong
                      className={[
                        "nr-tabular tabular-nums text-sm",
                        calc.marginStatus === "PERINGATAN"
                          ? "text-[var(--color-danger-ink)]"
                          : "text-[var(--color-ok-ink)]",
                      ].join(" ")}
                    >
                      {formatPercent(calc.grossMarginPct)}
                    </strong>
                  </div>
                </div>

                {/* Daftar Takaran Bahan */}
                <div className="px-4 py-2">
                  <ul className="divide-y divide-dashed divide-rule text-xs">
                    {visibleIngredients.map((ing, idx) => (
                      <li
                        key={`${recipe.id}-${ing.ingredientId}-${idx}`}
                        className="flex items-center justify-between gap-3 py-1.5"
                      >
                        <span className="text-ink min-w-0">
                          {ing.name}{" "}
                          <span className="text-muted">({STALL_LABEL[ing.stall]})</span>
                          {ing.fixedPerOrder ? (
                            <span className="ml-1.5 inline-block rounded bg-paper-2 px-1.5 py-0.5 text-[11px] font-medium text-ink-2">
                              Tetap/order
                            </span>
                          ) : null}
                        </span>
                        <span className="nr-tabular tabular-nums font-semibold text-ink whitespace-nowrap">
                          {formatDecimal(ing.quantityPerBase)} {ing.unit}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {hasHiddenIngredients && (
                    <button
                      type="button"
                      onClick={() => toggleRecipeExpanded(recipe.id)}
                      aria-expanded={isExpanded}
                      className="mt-2 mb-1 inline-flex min-h-[44px] sm:min-h-[36px] w-full items-center justify-center gap-1.5 rounded-md border border-rule bg-paper/65 px-3 text-xs font-semibold text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Sembunyikan bahan</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Lihat semua bahan ({recipe.ingredients.length})</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-auto flex items-center justify-end gap-2 border-t border-rule bg-paper/45 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => openEditRecipeEditor(recipe)}
                  className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-md border border-rule bg-card px-3 text-xs font-semibold text-ink transition-colors duration-150 hover:bg-paper-2"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteRecipe(recipe)}
                  disabled={recipes.length <= 1}
                  className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-md border border-rule bg-card px-3 text-xs font-medium text-ink-2 transition-colors duration-150 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] disabled:opacity-45"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hapus</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
