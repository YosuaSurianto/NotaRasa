import { describe, expect, it } from "vitest";
import { DEFAULT_RECIPES } from "../data/defaultRecipes";
import { MARKET_PRICES_JOGJA } from "../data/marketPricesJogja";
import type { OcrReceiptItem } from "./storage";
import {
  buildReceiptCandidates,
  enrichReceiptItems,
  matchReceiptIngredientId,
} from "./receiptMatcher";

const ayamBakarRecipe = DEFAULT_RECIPES[0];
const nasiKuningRecipe = DEFAULT_RECIPES[1];

describe("receiptMatcher", () => {
  it("mencocokkan nama barang nota pasar yang umum tanpa matchedIngredientId dari AI", () => {
    const candidates = buildReceiptCandidates(ayamBakarRecipe, MARKET_PRICES_JOGJA);
    const cases: Array<{ rawName: string; unit: OcrReceiptItem["unit"]; expected: string }> = [
      { rawName: "Ayam Potong Segar", unit: "kg", expected: "ayam-karkas" },
      { rawName: "Beras C4", unit: "kg", expected: "beras" },
      { rawName: "Cabe Rawit Merah", unit: "kg", expected: "cabai-rawit-merah" },
      { rawName: "Cabe Merah Besar", unit: "kg", expected: "cabai-merah-besar" },
      { rawName: "Bwg Putih Kating", unit: "kg", expected: "bawang-putih" },
      { rawName: "Brambang", unit: "kg", expected: "bawang-merah" },
      { rawName: "Minyak Goreng Bimoli", unit: "liter", expected: "minyak-goreng-premium" },
      { rawName: "Telor Ayam Negeri", unit: "kg", expected: "telur-ayam" },
    ];

    for (const c of cases) {
      expect(
        matchReceiptIngredientId({ rawName: c.rawName, unit: c.unit }, candidates),
        c.rawName,
      ).toBe(c.expected);
    }
  });

  it("memprioritaskan bahan di resep aktif bila nama umum cocok lebih dari satu varian", () => {
    const candidatesAyam = buildReceiptCandidates(ayamBakarRecipe, MARKET_PRICES_JOGJA);
    const candidatesNasiKuning = buildReceiptCandidates(nasiKuningRecipe, MARKET_PRICES_JOGJA);

    expect(
      matchReceiptIngredientId({ rawName: "Minyak Goreng", unit: "liter" }, candidatesAyam),
    ).toBe("minyak-goreng-premium");
    expect(
      matchReceiptIngredientId({ rawName: "Minyak Goreng", unit: "liter" }, candidatesNasiKuning),
    ).toBe("minyak-goreng");
  });

  it("mengabaikan matchedIngredientId lama bila beda keluarga satuan dan tetap menolak barang tak dikenal", () => {
    const candidates = buildReceiptCandidates(ayamBakarRecipe, MARKET_PRICES_JOGJA);

    // Beda keluarga satuan (liter vs kg) tidak boleh dipaksa cocok ke ayam-karkas
    expect(
      matchReceiptIngredientId(
        { rawName: "Minyak Goreng", matchedIngredientId: "ayam-karkas", unit: "liter" },
        candidates,
      ),
    ).toBe("minyak-goreng-premium");

    // Barang non-resep/non-katalog (parkir / kresek) tidak boleh salah cocok
    expect(
      matchReceiptIngredientId({ rawName: "Ongkos Parkir Pasar", unit: "paket" }, candidates),
    ).toBeUndefined();
    expect(
      matchReceiptIngredientId({ rawName: "Kantong Kresek Merah", unit: "pcs" }, candidates),
    ).toBeUndefined();
  });

  it("enrichReceiptItems melengkapi matchedIngredientId hanya bila ditemukan kecocokan valid", () => {
    const candidates = buildReceiptCandidates(ayamBakarRecipe, MARKET_PRICES_JOGJA);
    const enriched = enrichReceiptItems(
      [
        {
          rawName: "Ayam Karkas",
          unitPrice: 36000,
          unit: "kg",
          confidence: "HIGH",
          isBlurry: false,
        },
        {
          rawName: "Plastik Kresek",
          unitPrice: 5000,
          unit: "paket",
          confidence: "LOW",
          isBlurry: true,
        },
      ],
      candidates,
    );

    expect(enriched[0].matchedIngredientId).toBe("ayam-karkas");
    expect(enriched[1].matchedIngredientId).toBeUndefined();
  });
});
