import { isSameFamily } from "./engine/unitConverter";
import type {
  OcrReceiptItem,
  StoredMarketPrice,
  StoredRecipe,
  UnitType,
} from "./storage";

export interface ReceiptMatchCandidate {
  ingredientId: string;
  name: string;
  unit: UnitType;
  inActiveRecipe: boolean;
}

const TOKEN_ALIASES: Readonly<Record<string, string>> = {
  aym: "ayam",
  broiler: "ayam",
  negeri: "ayam",
  potong: "ayam",
  brs: "beras",
  c4: "beras",
  bwg: "bawang",
  brambang: "bawang merah",
  cabe: "cabai",
  cengek: "cabai rawit",
  lombok: "cabai",
  rawit: "rawit",
  setan: "rawit",
  teropong: "merah besar",
  keriting: "merah besar",
  myk: "minyak",
  goreng: "goreng",
  minyakita: "minyakita",
  bimoli: "minyak goreng kemasan premium",
  tropical: "minyak goreng kemasan premium",
  sania: "minyak goreng kemasan premium",
  filma: "minyak goreng kemasan premium",
  sunco: "minyak goreng kemasan premium",
  tlr: "telur",
  telor: "telur",
  gulaku: "gula pasir",
  terigu: "tepung terigu",
  segitiga: "tepung terigu",
  cakra: "tepung terigu",
  kara: "santan",
  kunir: "kunyit",
  mentega: "margarin",
  blueband: "margarin",
  cokelat: "coklat",
  dcc: "coklat batang",
  prochiz: "keju cheddar",
  dus: "box",
  kotak: "box",
  kraft: "box kraft premium",
  mika: "box mika biasa",
  aqua: "air mineral gelas",
};

const STOP_WORDS = new Set([
  "segar",
  "fresh",
  "super",
  "kualitas",
  "bagus",
  "lokal",
  "curah",
  "isi",
  "per",
  "dan",
  "yang",
  "dll",
  "cap",
  "ras",
]);

const MODIFIER_ONLY_TOKENS = new Set([
  "merah",
  "putih",
  "besar",
  "biasa",
  "premium",
  "kemasan",
  "paket",
  "gelas",
  "batang",
]);

function normalizeReceiptText(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!cleaned) {
    return [];
  }
  const expanded: string[] = [];
  for (const raw of cleaned.split(/\s+/)) {
    const mapped = TOKEN_ALIASES[raw] ?? raw;
    for (const part of mapped.split(/\s+/)) {
      if (part && !STOP_WORDS.has(part)) {
        expanded.push(part);
      }
    }
  }
  return Array.from(new Set(expanded));
}

/** Susun daftar kandidat bahan dari resep aktif (prioritas) dan katalog pasar. */
export function buildReceiptCandidates(
  recipe: StoredRecipe | undefined,
  marketPrices: Iterable<StoredMarketPrice>,
): ReceiptMatchCandidate[] {
  const seen = new Set<string>();
  const out: ReceiptMatchCandidate[] = [];

  for (const ing of recipe?.ingredients ?? []) {
    if (seen.has(ing.ingredientId)) continue;
    seen.add(ing.ingredientId);
    out.push({
      ingredientId: ing.ingredientId,
      name: ing.name,
      unit: ing.unit,
      inActiveRecipe: true,
    });
  }

  for (const price of marketPrices) {
    if (seen.has(price.ingredientId)) continue;
    seen.add(price.ingredientId);
    out.push({
      ingredientId: price.ingredientId,
      name: price.name,
      unit: price.unit,
      inActiveRecipe: false,
    });
  }

  return out;
}

function scoreCandidate(
  rawTokens: readonly string[],
  candidate: ReceiptMatchCandidate,
): number {
  if (rawTokens.length === 0) return 0;
  const candTokens = normalizeReceiptText(
    `${candidate.name} ${candidate.ingredientId.replace(/-/g, " ")}`,
  );
  if (candTokens.length === 0) return 0;

  const candSet = new Set(candTokens);
  let overlap = 0;
  let nonModifierOverlap = 0;
  for (const token of rawTokens) {
    if (candSet.has(token)) {
      overlap += 1;
      if (!MODIFIER_ONLY_TOKENS.has(token)) {
        nonModifierOverlap += 1;
      }
    }
  }
  if (overlap === 0 || nonModifierOverlap === 0) return 0;

  // Skor presisi + cakupan supaya kata generik (mis. "merah") tidak salah mencocokkan bahan lain.
  const recall = overlap / candTokens.length;
  const precision = overlap / rawTokens.length;
  let score = overlap * 2 + recall + precision;
  if (candidate.inActiveRecipe) {
    score += 0.35;
  }
  return score;
}

/**
 * Cocokkan satu baris hasil OCR nota belanja ke `ingredientId` katalog/resep yang satu keluarga satuan.
 * Mengembalikan `undefined` bila tidak ada kecocokan yang cukup meyakinkan.
 */
export function matchReceiptIngredientId(
  item: Pick<OcrReceiptItem, "rawName" | "matchedIngredientId" | "unit">,
  candidates: readonly ReceiptMatchCandidate[],
): string | undefined {
  if (item.matchedIngredientId) {
    const existing = candidates.find((c) => c.ingredientId === item.matchedIngredientId);
    if (existing && isSameFamily(item.unit, existing.unit)) {
      return existing.ingredientId;
    }
  }

  const compatible = candidates.filter((c) => isSameFamily(item.unit, c.unit));
  const rawTokens = normalizeReceiptText(item.rawName);
  if (rawTokens.length === 0) return undefined;

  let bestId: string | undefined;
  let bestScore = 0;
  for (const candidate of compatible) {
    const score = scoreCandidate(rawTokens, candidate);
    if (score > bestScore) {
      bestScore = score;
      bestId = candidate.ingredientId;
    }
  }

  // Ambang minimal 2.5 menghindari kecocokan kebetulan dari 1 kata sifat saja tanpa kata utama.
  return bestScore >= 2.5 ? bestId : undefined;
}

/** Lengkapi `matchedIngredientId` pada item nota bila AI mengosongkannya atau beda satuan. */
export function enrichReceiptItems(
  items: readonly OcrReceiptItem[],
  candidates: readonly ReceiptMatchCandidate[],
): OcrReceiptItem[] {
  return items.map((item) => {
    const matchedIngredientId = matchReceiptIngredientId(item, candidates);
    return matchedIngredientId === item.matchedIngredientId
      ? item
      : { ...item, matchedIngredientId };
  });
}
