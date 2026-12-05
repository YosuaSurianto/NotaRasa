"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  Check,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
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
  hasCustomRecipes,
  loadMarketPrices,
  loadRecipes,
  resetRecipes,
  upsertRecipe,
  type MarketStall,
  type StoredMarketPrice,
  type StoredRecipe,
  type StoredRecipeIngredient,
  type UnitType,
} from "@/lib/storage";

const UNITS: readonly UnitType[] = ["kg", "gram", "liter", "ml", "pcs", "paket"];
const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function slugifyRecipeName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || `resep-${Date.now()}`;
}

function makeEmptyIngredient(marketPrices: readonly StoredMarketPrice[]): StoredRecipeIngredient {
  const first = marketPrices[0];
  return {
    ingredientId: first?.ingredientId ?? "beras",
    name: first?.name ?? "Beras",
    quantityPerBase: 1,
    unit: first?.unit ?? "kg",
    stall: "SEMBAKO",
    fixedPerOrder: false,
  };
}

export function ResepWorkspace() {
  const isClient = useIsClient();
  return <ResepWorkspaceInner key={isClient ? "client" : "ssr"} isClient={isClient} />;
}

function ResepWorkspaceInner({ isClient }: { isClient: boolean }) {
  const [recipes, setRecipes] = useState<StoredRecipe[]>(() =>
    isClient ? loadRecipes(DEFAULT_RECIPES) : [...DEFAULT_RECIPES],
  );
  const [isCustomized, setIsCustomized] = useState<boolean>(() =>
    isClient ? hasCustomRecipes() : false,
  );
  const marketPrices = useMemo(
    () => (isClient ? loadMarketPrices(MARKET_PRICES_JOGJA) : [...MARKET_PRICES_JOGJA]),
    [isClient],
  );
  const marketPriceMap = useMemo(
    () => new Map<string, StoredMarketPrice>(marketPrices.map((p) => [p.ingredientId, p])),
    [marketPrices],
  );

  // State editor tambah / edit resep langsung di UI
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);
  const [draftName, setDraftName] = useState<string>("");
  const [draftPortions, setDraftPortions] = useState<number>(50);
  const [draftSellPrice, setDraftSellPrice] = useState<number>(18000);
  const [draftIngredients, setDraftIngredients] = useState<StoredRecipeIngredient[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [expandedRecipeIds, setExpandedRecipeIds] = useState<Record<string, boolean>>({});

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

  function openNewRecipeEditor() {
    setFormError(null);
    setStatusNotice(null);
    setEditingId(null);
    setDraftName("");
    setDraftPortions(50);
    setDraftSellPrice(18000);
    setDraftIngredients([
      makeEmptyIngredient(marketPrices),
      {
        ingredientId: "box-biasa",
        name: "Box mika biasa",
        quantityPerBase: 50,
        unit: "pcs",
        stall: "KEMASAN",
        fixedPerOrder: false,
      },
    ]);
    setIsEditorOpen(true);
  }

  function openEditRecipeEditor(recipe: StoredRecipe) {
    setFormError(null);
    setStatusNotice(null);
    setEditingId(recipe.id);
    setDraftName(recipe.name);
    setDraftPortions(recipe.basePortions);
    setDraftSellPrice(recipe.defaultSellPrice);
    setDraftIngredients(recipe.ingredients.map((ing) => ({ ...ing })));
    setIsEditorOpen(true);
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

    const sanitizedIngredients: StoredRecipeIngredient[] = draftIngredients.map((ing) => ({
      ingredientId: ing.ingredientId.trim() || slugifyRecipeName(ing.name),
      name: ing.name.trim() || "Bahan kustom",
      quantityPerBase: Number.isFinite(ing.quantityPerBase) && ing.quantityPerBase > 0 ? ing.quantityPerBase : 1,
      unit: ing.unit,
      stall: ing.stall,
      fixedPerOrder: Boolean(ing.fixedPerOrder),
    }));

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

    const { recipes: updated, result } = upsertRecipe(nextRecipe, DEFAULT_RECIPES);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }

    setRecipes(updated);
    setIsCustomized(true);
    setIsEditorOpen(false);
    setStatusNotice(`Resep "${nextRecipe.name}" tersimpan lokal di browser.`);
  }

  function handleDeleteRecipe(recipe: StoredRecipe) {
    if (recipes.length <= 1) {
      setStatusNotice("Minimal harus tersisa 1 resep agar halaman pesanan tetap berfungsi.");
      return;
    }
    const { recipes: updated } = deleteRecipe(recipe.id, DEFAULT_RECIPES);
    setRecipes(updated);
    setIsCustomized(true);
    if (editingId === recipe.id) {
      setIsEditorOpen(false);
    }
    setStatusNotice(`Resep "${recipe.name}" dihapus.`);
  }

  function handleResetDefaultRecipes() {
    resetRecipes();
    setRecipes([...DEFAULT_RECIPES]);
    setIsCustomized(false);
    setIsEditorOpen(false);
    setStatusNotice("4 resep master Jogja berhasil dipulihkan.");
  }

  function updateIngredientRow(index: number, patch: Partial<StoredRecipeIngredient>) {
    setDraftIngredients((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Halaman Resep */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-ink">
            Resep &amp; Takaran Bahan
          </h1>
          <p className="mt-1 text-base text-ink-2 max-w-[60ch]">
            Kelola resep katering (4 resep master Jogja + resep kustom). Perubahan
            langsung dipakai untuk menghitung Modal Bahan pada menu Pesanan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCustomized && (
            <button
              type="button"
              onClick={handleResetDefaultRecipes}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-rule bg-card px-3.5 text-sm font-medium text-ink whitespace-nowrap shadow-sm transition-all hover:bg-paper-2 active:scale-[0.97]"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Pulihkan 4 Resep Awal</span>
            </button>
          )}
          <button
            type="button"
            onClick={openNewRecipeEditor}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink whitespace-nowrap shadow-sm transition-all hover:bg-[var(--color-accent-hover)] active:scale-[0.97]"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tambah Resep Baru</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          role="status"
          className="rounded-2xl border border-[var(--color-ok-rule)] bg-[var(--color-ok-bg)] px-4 py-3 text-sm font-medium text-[var(--color-ok-ink)] shadow-sm"
        >
          {statusNotice}
        </div>
      )}

      {/* Panel Tambah / Edit Resep Langsung di UI */}
      {isEditorOpen && (
        <section
          aria-label={editingId ? "Edit resep" : "Tambah resep baru"}
          className="animate-step-enter rounded-2xl border border-rule bg-card p-4 sm:p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-rule pb-3">
            <h2 className="text-lg font-bold text-ink">
              {editingId ? "Edit Resep" : "Tambah Resep Baru"}
            </h2>
            <button
              type="button"
              onClick={() => setIsEditorOpen(false)}
              aria-label="Tutup editor resep"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-rule bg-paper-2 text-ink-2 hover:bg-paper-3 active:scale-[0.97]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <label htmlFor="recipe-name-input" className="mb-1 block text-xs font-semibold text-ink">
                Nama resep
              </label>
              <input
                id="recipe-name-input"
                type="text"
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
              <input
                id="recipe-portions-input"
                type="number"
                min={1}
                value={draftPortions}
                onChange={(e) => {
                  const v = Number.parseInt(e.target.value, 10);
                  setDraftPortions(Number.isFinite(v) && v > 0 ? v : 1);
                }}
                className="nr-input nr-tabular tabular-nums text-base"
              />
            </div>

            <div>
              <label htmlFor="recipe-price-input" className="mb-1 block text-xs font-semibold text-ink">
                Harga jual default (Rp / box)
              </label>
              <input
                id="recipe-price-input"
                type="number"
                min={0}
                step={500}
                value={draftSellPrice}
                onChange={(e) => {
                  const v = Number.parseInt(e.target.value, 10);
                  setDraftSellPrice(Number.isFinite(v) && v >= 0 ? v : 0);
                }}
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
                  setDraftIngredients((prev) => [...prev, makeEmptyIngredient(marketPrices)])
                }
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-rule bg-paper-2 px-3.5 text-xs font-semibold text-ink whitespace-nowrap hover:bg-paper-3 active:scale-[0.97] transition-all"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Tambah Bahan</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {draftIngredients.map((ing, idx) => {
                const isKnownPrice = marketPrices.some(
                  (p) => p.ingredientId === ing.ingredientId,
                );
                return (
                  <div
                    key={`${idx}-${ing.ingredientId}`}
                    className="rounded-xl border border-rule bg-paper-2/50 p-3 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1.5fr_0.8fr_0.8fr_1fr]">
                      <div>
                        <label className="mb-1 block text-xs text-ink-2">Bahan (dari katalog)</label>
                        <select
                          value={isKnownPrice ? ing.ingredientId : "__custom__"}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "__custom__") {
                              updateIngredientRow(idx, {
                                ingredientId: slugifyRecipeName(ing.name || `bahan-${idx + 1}`),
                              });
                              return;
                            }
                            const found = marketPriceMap.get(val);
                            if (found) {
                              updateIngredientRow(idx, {
                                ingredientId: found.ingredientId,
                                name: found.name,
                                unit: found.unit,
                              });
                            }
                          }}
                          className="nr-input text-base"
                        >
                          {marketPrices.map((p) => (
                            <option key={p.ingredientId} value={p.ingredientId}>
                              {p.name} ({formatRupiah(p.pricePerUnit)}/{p.unit})
                            </option>
                          ))}
                          <option value="__custom__">Bahan kustom lainnya…</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs text-ink-2">Takaran</label>
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={ing.quantityPerBase}
                          onChange={(e) => {
                            const v = Number.parseFloat(e.target.value);
                            updateIngredientRow(idx, {
                              quantityPerBase: Number.isFinite(v) && v > 0 ? v : 0.1,
                            });
                          }}
                          className="nr-input nr-tabular tabular-nums text-base"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs text-ink-2">Satuan</label>
                        <select
                          value={ing.unit}
                          onChange={(e) =>
                            updateIngredientRow(idx, { unit: e.target.value as UnitType })
                          }
                          className="nr-input text-base"
                        >
                          {UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs text-ink-2">Lapak Pasar</label>
                        <select
                          value={ing.stall}
                          onChange={(e) =>
                            updateIngredientRow(idx, { stall: e.target.value as MarketStall })
                          }
                          className="nr-input text-base"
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
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="text"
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

      {/* Daftar Resep */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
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
          const isExpanded = Boolean(expandedRecipeIds[recipe.id]);
          const hasHiddenIngredients = recipe.ingredients.length > 4;
          const visibleIngredients = isExpanded
            ? recipe.ingredients
            : recipe.ingredients.slice(0, 4);

          return (
            <article
              key={recipe.id}
              className="rounded-2xl border border-rule bg-card p-4 shadow-sm flex flex-col h-full justify-between gap-3"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3 border-b border-rule pb-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                      <ChefHat className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Patokan {recipe.basePortions} box</span>
                    </div>
                    <h2 className="font-display text-lg font-bold text-ink">{recipe.name}</h2>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-xs text-ink-2">Harga jual</span>
                    <span className="nr-tabular tabular-nums text-sm font-bold text-ink">
                      {formatRupiah(recipe.defaultSellPrice)}/box
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-xl border border-rule bg-paper-2/60 px-3 py-2 text-xs">
                  <div>
                    <span className="text-ink-2 block">Modal Bahan ({recipe.basePortions} box)</span>
                    <strong className="nr-tabular tabular-nums text-sm text-ink">
                      {formatRupiah(calc.totalHppBahan)} ({formatRupiah(calc.hppPerBox)}/box)
                    </strong>
                  </div>
                  <div className="text-right">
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

                <div>
                  <ul className="divide-y divide-rule text-xs">
                    {visibleIngredients.map((ing, idx) => (
                      <li
                        key={`${recipe.id}-${ing.ingredientId}-${idx}`}
                        className="flex items-center justify-between gap-2 py-1.5"
                      >
                        <span className="text-ink">
                          {ing.name}{" "}
                          <span className="text-muted">({STALL_LABEL[ing.stall]})</span>
                          {ing.fixedPerOrder ? (
                            <span className="ml-1 inline-block rounded-md bg-paper-2 px-1.5 py-0.5 text-xs font-medium text-ink-2">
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
                      className="mt-1.5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-rule bg-paper-2/60 px-3 text-xs font-semibold text-ink-2 hover:bg-paper-2 hover:text-ink active:scale-[0.97] transition-all"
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

              <div className="mt-auto flex items-center justify-end gap-2 border-t border-rule pt-3">
                <button
                  type="button"
                  onClick={() => openEditRecipeEditor(recipe)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rule bg-card px-3.5 text-xs font-semibold text-ink hover:bg-paper-2 active:scale-[0.97] transition-all"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteRecipe(recipe)}
                  disabled={recipes.length <= 1}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rule bg-card px-3.5 text-xs font-medium text-ink-2 hover:bg-paper-2 hover:text-[var(--color-danger-ink)] active:scale-[0.97] transition-all disabled:opacity-45"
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
