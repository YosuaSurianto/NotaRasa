"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  ChevronDown,
  ChevronUp,
  Flame,
  RotateCcw,
  Search,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { NumericInput } from "@/components/NumericInput";
import {
  ADDON_CATALOG,
  DEFAULT_RECIPES,
  MARKET_PRICES_JOGJA,
  calculateOrder,
  formatDateId,
  formatDecimal,
  formatPercent,
  formatRupiah,
  todayWibIso,
} from "@/lib/reviewCalculator";
import {
  getServerStorageSnapshot,
  getStorageSnapshot,
  hasCustomMarketPrices,
  loadMarketPrices,
  loadRecipes,
  resetMarketPrices,
  subscribeStorage,
  updateMarketPrice,
  type PriceLayer,
  type StoredMarketPrice,
} from "@/lib/storage";

type LayerFilter = "ALL" | PriceLayer;

const LAYER_BADGE: Readonly<Record<PriceLayer, { label: string; className: string }>> = {
  PORTAL_RESMI: {
    label: "Lapis 1 · Portal Resmi",
    className: "border-[var(--color-ok-rule)] bg-[var(--color-ok-bg)] text-[var(--color-ok-ink)]",
  },
  NOTA_UMKM: {
    label: "Lapis 2 · Nota UMKM",
    className: "border-[var(--color-ok-rule)] bg-[var(--color-ok-bg)] text-[var(--color-ok-ink)]",
  },
  ESTIMASI: {
    label: "Lapis 3 · Estimasi",
    className:
      "border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)] text-[var(--color-warn-ink)]",
  },
};

const SURGE_STEPS = [
  { label: "Normal (0%)", mult: 1 },
  { label: "+10%", mult: 1.1 },
  { label: "+25%", mult: 1.25 },
] as const;

export function HargaPasarWorkspace() {
  const storageRevision = useSyncExternalStore(
    subscribeStorage,
    getStorageSnapshot,
    getServerStorageSnapshot,
  );
  const isClient = storageRevision >= 0;
  return (
    <HargaPasarInner
      key={isClient ? "client" : "ssr"}
      isClient={isClient}
      storageRevision={storageRevision}
    />
  );
}

function HargaPasarInner({
  isClient,
  storageRevision,
}: {
  isClient: boolean;
  storageRevision: number;
}) {
  const prices = useMemo(
    () => (isClient ? loadMarketPrices(MARKET_PRICES_JOGJA) : [...MARKET_PRICES_JOGJA]),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memuat ulang harga pasar saat berubah
    [isClient, storageRevision],
  );
  const isCustomized = useMemo(
    () => (isClient ? hasCustomMarketPrices() : false),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memuat ulang status kustomisasi harga pasar
    [isClient, storageRevision],
  );
  const recipes = useMemo(
    () => (isClient ? loadRecipes(DEFAULT_RECIPES) : [...DEFAULT_RECIPES]),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageRevision memuat ulang resep jika ditambah/diedit di /resep
    [isClient, storageRevision],
  );

  // Filter daftar harga utama
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [layerFilter, setLayerFilter] = useState<LayerFilter>("ALL");
  const [notice, setNotice] = useState<string | null>(null);

  // Panel Simulasi Lonjakan Harga (opsional, tertutup default agar tidak memenuhi layar)
  const [isSimOpen, setIsSimOpen] = useState<boolean>(false);
  const [simRecipeId, setSimRecipeId] = useState<string>(
    () => recipes[0]?.id ?? DEFAULT_RECIPES[0].id,
  );
  const [simQty, setSimQty] = useState<number>(
    () => recipes[0]?.basePortions ?? DEFAULT_RECIPES[0].basePortions,
  );
  const [simSellPrice, setSimSellPrice] = useState<number>(
    () => recipes[0]?.defaultSellPrice ?? 18000,
  );
  const [simUsePremiumAndAddon, setSimUsePremiumAndAddon] = useState<boolean>(true);
  const [chickenMult, setChickenMult] = useState<number>(1);
  const [chiliMult, setChiliMult] = useState<number>(1);

  const priceMap = useMemo(
    () => new Map<string, StoredMarketPrice>(prices.map((p) => [p.ingredientId, p])),
    [prices],
  );

  const simRecipe = useMemo(
    () => recipes.find((r) => r.id === simRecipeId) ?? recipes[0] ?? DEFAULT_RECIPES[0],
    [recipes, simRecipeId],
  );

  const simComparison = useMemo(() => {
    const addons =
      simUsePremiumAndAddon && simRecipe.id === "nasi-ayam-bakar-sambal-bawang"
        ? [
            {
              name: ADDON_CATALOG[0].name,
              costType: ADDON_CATALOG[0].costType,
              estimatedUnitCost: 0,
              sourceQuote: "Simulasi lalapan",
            },
          ]
        : [];
    const packagingType =
      simUsePremiumAndAddon && simRecipe.id === "nasi-ayam-bakar-sambal-bawang"
        ? ("PREMIUM" as const)
        : ("BIASA" as const);

    const baseCalc = calculateOrder({
      recipe: simRecipe,
      quantity: simQty,
      packagingType,
      addons,
      sellPricePerBox: simSellPrice,
      overheadOptional: 0,
      prices: priceMap,
    });

    const priceMultipliers: Record<string, number> = {
      "ayam-karkas": chickenMult,
      "cabai-merah-besar": chiliMult,
      "cabai-rawit-merah": chiliMult,
    };

    const simCalc = calculateOrder({
      recipe: simRecipe,
      quantity: simQty,
      packagingType,
      addons,
      sellPricePerBox: simSellPrice,
      overheadOptional: 0,
      prices: priceMap,
      priceMultipliers,
    });

    return {
      baseCalc,
      simCalc,
      deltaHpp: simCalc.totalHppBahan - baseCalc.totalHppBahan,
      deltaMarginPts: simCalc.grossMarginPct - baseCalc.grossMarginPct,
    };
  }, [simRecipe, simQty, simSellPrice, simUsePremiumAndAddon, chickenMult, chiliMult, priceMap]);

  const filteredPrices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return prices.filter((item) => {
      if (layerFilter !== "ALL" && item.priceLayer !== layerFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        item.name.toLowerCase().includes(q) ||
        item.sourceLabel.toLowerCase().includes(q) ||
        item.ingredientId.toLowerCase().includes(q)
      );
    });
  }, [prices, searchQuery, layerFilter]);

  function handleInlinePriceChange(ingredientId: string, nextVal: number) {
    setNotice(null);
    const shortDate = formatDateId(todayWibIso(new Date())).replace(/^[^,]+,\s*/, "");
    const { result } = updateMarketPrice(
      ingredientId,
      {
        pricePerUnit: nextVal,
        priceLayer: "NOTA_UMKM",
        sourceLabel: `Diedit pemilik (${shortDate})`,
      },
      MARKET_PRICES_JOGJA,
    );
    if (!result.ok) {
      setNotice(result.message);
    }
  }

  function handleResetPrices() {
    resetMarketPrices();
    setNotice("Snapshot harga pasar Jogja (2 Des 2026) dipulihkan.");
  }

  function handleSelectSimRecipe(nextId: string) {
    setSimRecipeId(nextId);
    const found = recipes.find((r) => r.id === nextId);
    if (found) {
      setSimQty(found.basePortions);
      setSimSellPrice(found.defaultSellPrice);
    }
  }

  const baseChickenPrice = priceMap.get("ayam-karkas")?.pricePerUnit ?? 34000;
  const baseCabaiBesarPrice = priceMap.get("cabai-merah-besar")?.pricePerUnit ?? 50000;
  const baseCabaiRawitPrice = priceMap.get("cabai-rawit-merah")?.pricePerUnit ?? 65000;
  const hasActiveSurge = chickenMult !== 1 || chiliMult !== 1;

  return (
    <div className="space-y-5">
      {/* Header Halaman Harga Pasar */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
            Acuan Harga Pasar Jogja
          </h1>
          <p className="mt-0.5 text-sm text-ink-2 max-w-[68ch]">
            Snapshot harga bahan pokok Pasar Beringharjo, Prawirotaman, dan PIHPS BI
            (2 Des 2026). Ubah harga langsung di baris komoditas sesuai nota pasar hari ini.
          </p>
        </div>

        {isCustomized && (
          <button
            type="button"
            onClick={handleResetPrices}
            className="inline-flex min-h-[44px] sm:min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-rule bg-card px-3 text-xs font-medium text-ink whitespace-nowrap transition-colors duration-150 hover:bg-paper-2"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Pulihkan Snapshot 2 Des 2026</span>
          </button>
        )}
      </div>

      {/* Panel Opsional Simulasi Lonjakan Harga */}
      <section
        aria-label="Simulasi lonjakan harga ayam dan cabai"
        className="rounded-lg border border-[var(--color-warn-rule)] bg-[var(--color-warn-bg)]/45 overflow-hidden"
      >
        <button
          type="button"
          aria-expanded={isSimOpen}
          onClick={() => setIsSimOpen((prev) => !prev)}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-[var(--color-warn-bg)]/70"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Flame className="h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
            <div className="min-w-0">
              <span className="block text-sm font-bold text-ink">
                Simulasi Lonjakan Harga Ayam &amp; Cabai (Opsional)
              </span>
              <span className="block text-xs text-ink-2">
                Cek dampak kenaikan +10% / +25% ke Modal Bahan dan Margin tanpa mengubah data asli
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent whitespace-nowrap shrink-0">
            <span>{isSimOpen ? "Tutup" : "Buka Simulasi"}</span>
            {isSimOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>

        <div
          className={[
            "grid transition-[grid-template-rows] duration-200 ease-out",
            isSimOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          ].join(" ")}
        >
          <div className="overflow-hidden">
            <div className="border-t border-[var(--color-warn-rule)] bg-card p-4 space-y-4">
              {/* Pilih Resep & Porsi */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="min-w-0 sm:col-span-2">
                  <label htmlFor="sim-recipe" className="mb-1 block text-xs font-semibold text-ink">
                    Resep yang disimulasikan
                  </label>
                  <select
                    id="sim-recipe"
                    value={simRecipe.id}
                    onChange={(e) => handleSelectSimRecipe(e.target.value)}
                    className="nr-input w-full min-w-0 text-base"
                  >
                    {recipes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="min-w-0">
                    <label htmlFor="sim-qty" className="mb-1 block text-xs font-semibold text-ink">
                      Jumlah box
                    </label>
                    <NumericInput
                      id="sim-qty"
                      min={1}
                      max={10000}
                      step={1}
                      value={simQty}
                      onCommit={setSimQty}
                      className="nr-input nr-tabular tabular-nums text-base"
                    />
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="sim-sell" className="mb-1 block text-xs font-semibold text-ink">
                      Harga jual/box
                    </label>
                    <NumericInput
                      id="sim-sell"
                      min={0}
                      max={10000000}
                      step={500}
                      value={simSellPrice}
                      onCommit={setSimSellPrice}
                      className="nr-input nr-tabular tabular-nums text-base"
                    />
                  </div>
                </div>
              </div>

              {simRecipe.id === "nasi-ayam-bakar-sambal-bawang" && (
                <label
                  htmlFor="sim-premium-addon"
                  className="inline-flex min-h-[38px] items-center gap-2 text-xs font-medium text-ink cursor-pointer"
                >
                  <input
                    id="sim-premium-addon"
                    name="sim-premium-addon"
                    type="checkbox"
                    checked={simUsePremiumAndAddon}
                    onChange={(e) => setSimUsePremiumAndAddon(e.target.checked)}
                    className="h-4 w-4 accent-[var(--color-accent)]"
                  />
                  <span>Sertakan Box Kraft Premium + Lalapan (kasus revisi 50 box)</span>
                </label>
              )}

              {/* Kontrol Lonjakan Ayam & Cabai (+10% / +25%) */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-md border border-rule bg-paper/60 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-ink">Daging Ayam Karkas</span>
                    <span className="nr-tabular tabular-nums text-ink-2 whitespace-nowrap">
                      {formatRupiah(Math.round(baseChickenPrice * chickenMult))}/kg
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SURGE_STEPS.map((opt) => {
                      const active = chickenMult === opt.mult;
                      return (
                        <button
                          key={`chicken-${opt.mult}`}
                          type="button"
                          onClick={() => setChickenMult(opt.mult)}
                          className={[
                            "min-h-[44px] sm:min-h-[38px] rounded-md border px-2 text-xs font-semibold whitespace-nowrap transition-colors duration-150",
                            active
                              ? "border-accent bg-accent text-accent-ink"
                              : "border-rule bg-card text-ink hover:bg-paper-2",
                          ].join(" ")}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-md border border-rule bg-paper/60 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-bold text-ink">Cabai Merah &amp; Rawit</span>
                    <span className="nr-tabular tabular-nums text-ink-2">
                      <span className="whitespace-nowrap">
                        {formatRupiah(Math.round(baseCabaiBesarPrice * chiliMult))}/kg
                      </span>
                      {" · "}
                      <span className="whitespace-nowrap">
                        {formatRupiah(Math.round(baseCabaiRawitPrice * chiliMult))}/kg
                      </span>
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SURGE_STEPS.map((opt) => {
                      const active = chiliMult === opt.mult;
                      return (
                        <button
                          key={`chili-${opt.mult}`}
                          type="button"
                          onClick={() => setChiliMult(opt.mult)}
                          className={[
                            "min-h-[44px] sm:min-h-[38px] rounded-md border px-2 text-xs font-semibold whitespace-nowrap transition-colors duration-150",
                            active
                              ? "border-accent bg-accent text-accent-ink"
                              : "border-rule bg-card text-ink hover:bg-paper-2",
                          ].join(" ")}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Hasil Simulasi Instan */}
              <div className="grid grid-cols-1 divide-y divide-rule rounded-md border border-rule bg-paper/60 sm:grid-cols-3 sm:divide-y-0 sm:divide-x">
                <div className="p-3.5">
                  <span className="text-xs text-ink-2 block">Modal Bahan Normal</span>
                  <p className="nr-tabular tabular-nums text-base font-bold text-ink">
                    {formatRupiah(simComparison.baseCalc.totalHppBahan)}
                  </p>
                  <span className="nr-tabular tabular-nums text-xs text-ink-2">
                    {formatRupiah(simComparison.baseCalc.hppPerBox)}/box · Margin{" "}
                    {formatPercent(simComparison.baseCalc.grossMarginPct)}
                  </span>
                </div>

                <div className="p-3.5">
                  <span className="text-xs text-ink-2 block">Modal Bahan Setelah Lonjakan</span>
                  <p className="nr-tabular tabular-nums text-lg font-bold text-ink">
                    {formatRupiah(simComparison.simCalc.totalHppBahan)}
                  </p>
                  <span
                    className={[
                      "nr-tabular tabular-nums text-xs font-semibold",
                      simComparison.deltaHpp > 0
                        ? "text-[var(--color-danger-ink)]"
                        : "text-ink-2",
                    ].join(" ")}
                  >
                    {simComparison.deltaHpp > 0
                      ? `+${formatRupiah(simComparison.deltaHpp)} (${formatRupiah(simComparison.simCalc.hppPerBox)}/box)`
                      : simComparison.deltaHpp < 0
                        ? `${formatRupiah(simComparison.deltaHpp)} (${formatRupiah(simComparison.simCalc.hppPerBox)}/box)`
                        : hasActiveSurge
                          ? "Rp0 (resep ini tanpa ayam/cabai)"
                          : "Tanpa lonjakan"}
                  </span>
                </div>

                <div className="p-3.5">
                  <span className="text-xs text-ink-2 block">Dampak Margin (Target 50%)</span>
                  <p
                    className={[
                      "nr-tabular tabular-nums inline-flex items-center gap-1 text-lg font-bold",
                      simComparison.simCalc.marginStatus === "PERINGATAN"
                        ? "text-[var(--color-danger-ink)]"
                        : "text-[var(--color-ok-ink)]",
                    ].join(" ")}
                  >
                    {simComparison.simCalc.marginStatus === "PERINGATAN" ? (
                      <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{formatPercent(simComparison.simCalc.grossMarginPct)}</span>
                  </p>
                  <span className="block nr-tabular tabular-nums text-xs text-ink-2">
                    {Math.abs(simComparison.deltaMarginPts) >= 0.05
                      ? `${simComparison.deltaMarginPts > 0 ? "+" : ""}${formatDecimal(simComparison.deltaMarginPts, 1)} poin · `
                      : ""}
                    Saran jual{" "}
                    <strong className="text-ink">
                      {formatRupiah(simComparison.simCalc.recommendedSellPricePerBox)}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setChickenMult(1);
                    setChiliMult(1);
                  }}
                  className="min-h-[44px] sm:min-h-[38px] rounded-md border border-rule bg-card px-3.5 text-xs font-semibold text-ink transition-colors duration-150 hover:bg-paper-2"
                >
                  Reset Simulasi ke 0%
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-[var(--color-ok-rule)] bg-[var(--color-ok-bg)] px-4 py-2.5 text-sm font-medium text-[var(--color-ok-ink)]"
        >
          {notice}
        </div>
      )}

      {/* Filter & Pencarian Harga Pasar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            id="market-search"
            name="market-search"
            type="search"
            aria-label="Cari bahan pasar"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari bahan atau nama pasar…"
            style={{ paddingLeft: "2.5rem" }}
            className="nr-input text-base"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              ["ALL", "Semua"],
              ["PORTAL_RESMI", "Portal Resmi"],
              ["NOTA_UMKM", "Nota UMKM"],
              ["ESTIMASI", "Estimasi"],
            ] as const
          ).map(([key, label]) => {
            const active = layerFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setLayerFilter(key)}
                className={[
                  "min-h-[44px] sm:min-h-[38px] shrink-0 rounded-md border px-3 text-xs font-semibold whitespace-nowrap transition-colors duration-150",
                  active
                    ? "border-accent bg-accent text-accent-ink"
                    : "border-rule bg-card text-ink-2 hover:bg-paper-2 hover:text-ink",
                ].join(" ")}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Papan Ledger Harga Acuan Pasar (1 tabel padat tanpa card-itis) */}
      <div className="rounded-lg border border-rule bg-card overflow-hidden">
        <div
          aria-hidden="true"
          className="hidden md:grid md:grid-cols-[minmax(0,1.15fr)_minmax(0,1.1fr)_172px_188px] items-center gap-4 border-b border-rule bg-paper-2/65 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-2"
        >
          <span>Komoditas ({filteredPrices.length})</span>
          <span>Sumber &amp; Tanggal Acuan</span>
          <span>Lapisan Harga</span>
          <span className="text-right">Harga Satuan</span>
        </div>

        <div className="divide-y divide-rule">
          {filteredPrices.map((item) => {
            const badge = LAYER_BADGE[item.priceLayer];
            return (
              <div
                key={item.ingredientId}
                className="grid grid-cols-1 gap-2 px-4 py-3 transition-colors duration-150 hover:bg-paper/45 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1.1fr)_172px_188px] md:items-center md:gap-4"
              >
                <div className="flex items-center justify-between gap-2 md:block min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">
                    {item.name}
                  </span>
                  <span
                    className={[
                      "inline-flex shrink-0 items-center rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap md:hidden",
                      badge.className,
                    ].join(" ")}
                  >
                    {badge.label}
                  </span>
                </div>

                <p className="min-w-0 text-xs text-ink-2 truncate" title={item.sourceLabel}>
                  <strong className="font-medium text-ink">{item.sourceLabel}</strong> · per{" "}
                  <span className="font-mono">{item.unit}</span>
                </p>

                <div className="hidden md:block">
                  <span
                    className={[
                      "inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                      badge.className,
                    ].join(" ")}
                  >
                    {badge.label}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-1.5">
                  <label htmlFor={`market-${item.ingredientId}`} className="sr-only">
                    Harga {item.name} per {item.unit}
                  </label>
                  <span className="text-xs font-medium text-ink-2">Rp</span>
                  <NumericInput
                    id={`market-${item.ingredientId}`}
                    min={0}
                    max={100000000}
                    step={100}
                    value={item.pricePerUnit}
                    onCommit={(nextPrice) => handleInlinePriceChange(item.ingredientId, nextPrice)}
                    style={{ width: "6.75rem" }}
                    className="nr-input nr-tabular tabular-nums min-h-[44px] sm:min-h-[38px] py-1 text-right text-base sm:text-sm font-semibold"
                  />
                  <span className="text-xs text-ink-2 whitespace-nowrap w-10">/{item.unit}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
