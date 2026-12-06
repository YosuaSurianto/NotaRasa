/**
 * Penyimpanan workspace NotaRasa berbasis localStorage tanpa login (SCRUM-22).
 *
 * Seluruh tipe data dibuat kompatibel struktural 1:1 dengan kontrak di
 * `@/types/notarasa` agar siap disambungkan pada tahap integrasi (SCRUM-30).
 * Aman dipakai saat SSR, mode incognito/terbatas, maupun saat JSON rusak.
 */

import { todayWibIso } from './engine/validation';

export const STORAGE_PREFIX = 'notarasa:v1:';

export const STORAGE_KEYS = {
  orders: `${STORAGE_PREFIX}orders`,
  recipes: `${STORAGE_PREFIX}recipes`,
  marketPrices: `${STORAGE_PREFIX}market-prices`,
  draft: `${STORAGE_PREFIX}draft`,
  extractCache: `${STORAGE_PREFIX}extract-cache`,
} as const;

export type PriceLayer = 'PORTAL_RESMI' | 'NOTA_UMKM' | 'ESTIMASI';
export type MarketStall = 'AYAM_DAGING' | 'SAYUR_CABAI' | 'SEMBAKO' | 'KEMASAN' | 'LAINNYA';
export type UnitType = 'kg' | 'ons' | 'gram' | 'liter' | 'ml' | 'pcs' | 'paket';
export type PackagingType = 'BIASA' | 'PREMIUM';
export type BaseUnit = 'gram' | 'ml' | 'pcs' | 'paket';
export type OrderStatus = 'MENUNGGU_DP' | 'SIAP_MASAK' | 'SELESAI';

export interface QuotedField<T> {
  value: T;
  sourceQuote: string;
  needsReview: boolean;
  reviewReason?: string;
}

export interface CancelledRevision {
  field: string;
  oldValue: string;
  newValue: string;
  sourceQuote: string;
}

export interface OcrReceiptItem {
  rawName: string;
  matchedIngredientId?: string;
  unitPrice: number;
  unit: UnitType;
  confidence: 'HIGH' | 'LOW';
  isBlurry: boolean;
}

export interface Addon {
  name: string;
  costType: 'PER_BOX' | 'PER_ORDER';
  estimatedUnitCost: number;
  sourceQuote: string;
}

export interface BeforeRevisionBaseline {
  quantity: number;
  packagingType: PackagingType;
  hadAddons: boolean;
}

export interface SpecialNoteItem {
  text: string;
  sourceQuote: string;
  needsReview: boolean;
  reviewReason?: string;
}

export type StoredSpecialNote = string | SpecialNoteItem;

export function normalizeSpecialNote(note: StoredSpecialNote): SpecialNoteItem {
  if (typeof note === 'string') {
    return {
      text: note,
      sourceQuote: '',
      needsReview: false,
    };
  }
  return {
    text: typeof note.text === 'string' ? note.text : '',
    sourceQuote: typeof note.sourceQuote === 'string' ? note.sourceQuote : '',
    needsReview: Boolean(note.needsReview),
    reviewReason: typeof note.reviewReason === 'string' ? note.reviewReason : undefined,
  };
}

export interface StoredAIExtraction {
  customerName: QuotedField<string>;
  matchedRecipeId: string | null;
  menuName: QuotedField<string>;
  quantity: QuotedField<number>;
  deliveryDate: QuotedField<string>;
  deliveryTime: QuotedField<string>;
  packagingType: QuotedField<PackagingType>;
  packagingNote: QuotedField<string>;
  agreedUnitPrice: QuotedField<number | null>;
  addons: Addon[];
  specialNotes: StoredSpecialNote[];
  cancelledRevisions: CancelledRevision[];
  ocrReceiptItems: OcrReceiptItem[];
  beforeRevisionBaseline?: BeforeRevisionBaseline;
}

export interface StoredRecipeIngredient {
  ingredientId: string;
  name: string;
  quantityPerBase: number;
  unit: UnitType;
  stall: MarketStall;
  fixedPerOrder?: boolean;
}

export interface StoredRecipe {
  id: string;
  name: string;
  basePortions: number;
  defaultSellPrice: number;
  ingredients: StoredRecipeIngredient[];
}

export interface StoredShoppingLineItem {
  ingredientId: string;
  name: string;
  stall: MarketStall;
  normalizedBaseQty: number;
  baseUnit: BaseUnit;
  displayQty: string;
  unitPrice: number;
  priceUnit: UnitType;
  subtotal: number;
  priceLayer: PriceLayer;
  sourceLabel: string;
  needsConfirmation: boolean;
  alreadyInStock: boolean;
}

export interface StoredApprovedOrder {
  orderId: string;
  createdAt: string;
  extraction: StoredAIExtraction;
  quantity?: number;
  packagingType?: PackagingType;
  sellPricePerBox: number;
  overheadOptional: number;
  totalRevenue: number;
  totalHppBahan: number;
  totalMarketCashNeeded: number;
  grossMarginPct: number;
  netMarginPct: number;
  shoppingItems: StoredShoppingLineItem[];
  status: OrderStatus;
}

export interface StoredMarketPrice {
  ingredientId: string;
  name: string;
  unit: UnitType;
  pricePerUnit: number;
  priceLayer: PriceLayer;
  source: string;
  market: string;
  sourceDate: string;
  sourceLabel: string;
}

export interface StoredOwnerPrice {
  pricePerUnit: number;
  unit: UnitType;
}

export interface WorkspaceDraft {
  step: 1 | 2 | 3;
  rawChat: string;
  activePresetId: string | null;
  extraction: StoredAIExtraction | null;
  sellPricePerBox: number | null;
  overheadOptional: number;
  targetMarginPct: number;
  inStockIngredientIds: string[];
  confirmedKeys: string[];
  /** Override harga satuan per ingredientId saat pemilik mengedit nota/harga langsung di langkah review. */
  priceOverrides: Record<string, number>;
  draftOrderId?: string | null;
  publishedOrderId?: string | null;
  overheadEnabled?: boolean;
  ownerPrices?: Record<string, StoredOwnerPrice>;
  ownerAddonCosts?: Record<string, number>;
  hasEditedNumbers?: boolean;
  postEditConfirmed?: boolean;
  fallbackNotice?: string | null;
  updatedAt: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export type StorageWriteResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'UNAVAILABLE' | 'QUOTA_EXCEEDED' | 'SERIALIZE_ERROR';
      message: string;
    };

export interface ResetWorkspaceOptions {
  /** Hapus juga resep yang dikustomisasi pemilik. Default: false. */
  includeCustomRecipes?: boolean;
  /** Hapus juga harga pasar yang diubah pemilik. Default: false. */
  includeCustomMarketPrices?: boolean;
  /** Hapus juga cache ekstraksi klien. Default: false. */
  includeExtractCache?: boolean;
}

function resolveStorage(customStorage?: StorageLike | null): StorageLike | null {
  if (customStorage) {
    return customStorage;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function resolveSessionStorage(customStorage?: StorageLike | null): StorageLike | null {
  if (customStorage) {
    return customStorage;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { name?: string; code?: number };
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneData<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Cek apakah localStorage tersedia dan bisa ditulis di browser saat ini. */
export function isStorageAvailable(customStorage?: StorageLike | null): boolean {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    return false;
  }
  const probeKey = `${STORAGE_PREFIX}__probe__`;
  try {
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

const SYNCED_STORAGE_KEYS = new Set<string>([
  STORAGE_KEYS.orders,
  STORAGE_KEYS.recipes,
  STORAGE_KEYS.marketPrices,
]);

let storageRevision = 0;
const storageListeners = new Set<() => void>();

function isDefaultLocalStorage(storage: StorageLike): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return storage === window.localStorage;
  } catch {
    return false;
  }
}

function notifyStorageListeners(): void {
  storageRevision += 1;
  for (const listener of storageListeners) {
    listener();
  }
}

/**
 * Langganan perubahan `localStorage` NotaRasa (lintas tab maupun navigasi Next.js `<Activity>`).
 * Dipakai oleh `useSyncExternalStore` di komponen klien.
 */
export function subscribeStorage(listener: () => void): () => void {
  storageListeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      storageListeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(STORAGE_PREFIX)) {
      storageRevision += 1;
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    storageListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function getStorageSnapshot(): number {
  return storageRevision;
}

export function getServerStorageSnapshot(): number {
  return -1;
}

/** Baca dan parse nilai JSON dari storage dengan validator agar data korup tidak memecah UI. */
export function readStorageJson<T>(
  key: string,
  validator: (raw: unknown) => raw is T,
  fallback: T,
  customStorage?: StorageLike | null,
): T {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    return fallback;
  }

  try {
    const rawText = storage.getItem(key);
    if (!rawText) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(rawText);
    return validator(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/** Simpan nilai JSON ke storage tanpa melempar exception ke UI. */
export function writeStorageJson(
  key: string,
  value: unknown,
  customStorage?: StorageLike | null,
): StorageWriteResult {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    return {
      ok: false,
      reason: 'UNAVAILABLE',
      message: 'Penyimpanan lokal browser tidak tersedia (misalnya mode privat/SSR).',
    };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return {
      ok: false,
      reason: 'SERIALIZE_ERROR',
      message: 'Gagal menyiapkan data untuk disimpan ke browser.',
    };
  }

  try {
    storage.setItem(key, serialized);
    if (!customStorage && SYNCED_STORAGE_KEYS.has(key) && isDefaultLocalStorage(storage)) {
      notifyStorageListeners();
    }
    return { ok: true };
  } catch (error) {
    if (isQuotaError(error)) {
      return {
        ok: false,
        reason: 'QUOTA_EXCEEDED',
        message: 'Memori penyimpanan browser penuh. Hapus sebagian riwayat pesanan lama.',
      };
    }
    return {
      ok: false,
      reason: 'UNAVAILABLE',
      message: 'Gagal menulis ke penyimpanan lokal browser.',
    };
  }
}

function hasStorageKey(key: string, customStorage?: StorageLike | null): boolean {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(key) !== null;
  } catch {
    return false;
  }
}

export function removeStorageKey(key: string, customStorage?: StorageLike | null): void {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(key);
    if (!customStorage && SYNCED_STORAGE_KEYS.has(key) && isDefaultLocalStorage(storage)) {
      notifyStorageListeners();
    }
  } catch {
    // Abaikan jika browser memblokir akses storage.
  }
}

export function readSessionJson<T>(
  key: string,
  validator: (raw: unknown) => raw is T,
  fallback: T,
  customSessionStorage?: StorageLike | null,
): T {
  const session = resolveSessionStorage(customSessionStorage);
  if (!session) {
    return fallback;
  }
  return readStorageJson(key, validator, fallback, session);
}

export function writeSessionJson(
  key: string,
  value: unknown,
  customSessionStorage?: StorageLike | null,
): StorageWriteResult {
  const session = resolveSessionStorage(customSessionStorage);
  if (!session) {
    return {
      ok: false,
      reason: 'UNAVAILABLE',
      message: 'Penyimpanan sesi browser tidak tersedia.',
    };
  }
  return writeStorageJson(key, value, session);
}

export function removeSessionKey(key: string, customSessionStorage?: StorageLike | null): void {
  const session = resolveSessionStorage(customSessionStorage);
  if (!session) {
    return;
  }
  removeStorageKey(key, session);
}

function removePrefixedKeys(storage: StorageLike | null): void {
  if (!storage || typeof storage.length !== 'number' || typeof storage.key !== 'function') {
    return;
  }
  const keysToDelete: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith(STORAGE_PREFIX)) {
      keysToDelete.push(k);
    }
  }
  let removedSynced = false;
  for (const k of keysToDelete) {
    try {
      storage.removeItem(k);
      if (SYNCED_STORAGE_KEYS.has(k)) {
        removedSynced = true;
      }
    } catch {
      // Abaikan jika storage memblokir penghapusan.
    }
  }
  if (removedSynced && isDefaultLocalStorage(storage)) {
    notifyStorageListeners();
  }
}

// ---------------------------------------------------------------------------
// Validator runtime ringan untuk mencegah error dari data lokal usang/korup
// ---------------------------------------------------------------------------

function isExtractionObject(raw: unknown): raw is StoredAIExtraction {
  if (!isPlainObject(raw)) {
    return false;
  }
  return (
    isPlainObject(raw.customerName) &&
    isPlainObject(raw.menuName) &&
    isPlainObject(raw.quantity) &&
    isPlainObject(raw.deliveryDate) &&
    isPlainObject(raw.deliveryTime) &&
    isPlainObject(raw.packagingType) &&
    isPlainObject(raw.packagingNote) &&
    isPlainObject(raw.agreedUnitPrice) &&
    Array.isArray(raw.addons) &&
    Array.isArray(raw.specialNotes) &&
    Array.isArray(raw.cancelledRevisions) &&
    Array.isArray(raw.ocrReceiptItems)
  );
}

function isOrderArray(raw: unknown): raw is StoredApprovedOrder[] {
  if (!Array.isArray(raw)) {
    return false;
  }
  return raw.every(
    (item) =>
      isPlainObject(item) &&
      typeof item.orderId === 'string' &&
      isExtractionObject(item.extraction) &&
      Array.isArray(item.shoppingItems) &&
      typeof item.totalHppBahan === 'number',
  );
}

function isRecipeArray(raw: unknown): raw is StoredRecipe[] {
  if (!Array.isArray(raw)) {
    return false;
  }
  return raw.every(
    (item) =>
      isPlainObject(item) &&
      typeof item.id === 'string' &&
      typeof item.name === 'string' &&
      typeof item.basePortions === 'number' &&
      Array.isArray(item.ingredients),
  );
}

function isMarketPriceArray(raw: unknown): raw is StoredMarketPrice[] {
  if (!Array.isArray(raw)) {
    return false;
  }
  return raw.every(
    (item) =>
      isPlainObject(item) &&
      typeof item.ingredientId === 'string' &&
      typeof item.name === 'string' &&
      typeof item.pricePerUnit === 'number',
  );
}

function isWorkspaceDraft(raw: unknown): raw is WorkspaceDraft {
  if (!isPlainObject(raw)) {
    return false;
  }
  return (
    (raw.step === 1 || raw.step === 2 || raw.step === 3) &&
    typeof raw.rawChat === 'string' &&
    (raw.extraction === null || isExtractionObject(raw.extraction)) &&
    typeof raw.overheadOptional === 'number' &&
    typeof raw.targetMarginPct === 'number' &&
    Array.isArray(raw.inStockIngredientIds) &&
    Array.isArray(raw.confirmedKeys) &&
    isPlainObject(raw.priceOverrides)
  );
}

// ---------------------------------------------------------------------------
// Pesanan Disetujui (ApprovedOrder[])
// ---------------------------------------------------------------------------

export function loadOrders(customStorage?: StorageLike | null): StoredApprovedOrder[] {
  return readStorageJson(STORAGE_KEYS.orders, isOrderArray, [], customStorage);
}

export function saveOrders(
  orders: readonly StoredApprovedOrder[],
  customStorage?: StorageLike | null,
): StorageWriteResult {
  return writeStorageJson(STORAGE_KEYS.orders, orders, customStorage);
}

/** Tambah pesanan baru di paling atas atau perbarui pesanan dengan orderId yang sama. */
export function upsertOrder(
  order: StoredApprovedOrder,
  customStorage?: StorageLike | null,
): { orders: StoredApprovedOrder[]; result: StorageWriteResult } {
  const existing = loadOrders(customStorage);
  const filtered = existing.filter((item) => item.orderId !== order.orderId);
  const nextOrders = [cloneData(order), ...filtered];
  const result = saveOrders(nextOrders, customStorage);
  return { orders: result.ok ? nextOrders : existing, result };
}

export function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  customStorage?: StorageLike | null,
): { orders: StoredApprovedOrder[]; result: StorageWriteResult } {
  const existing = loadOrders(customStorage);
  const nextOrders = existing.map((order) =>
    order.orderId === orderId ? { ...order, status } : order,
  );
  const result = saveOrders(nextOrders, customStorage);
  return { orders: result.ok ? nextOrders : existing, result };
}

/**
 * Toggle checkbox "Sudah Ada di Rumah" pada satu item belanja pesanan tersimpan.
 * Total HPP bahan TIDAK berubah; hanya `totalMarketCashNeeded` yang dihitung ulang.
 */
export function toggleOrderItemStock(
  orderId: string,
  ingredientId: string,
  alreadyInStock: boolean,
  customStorage?: StorageLike | null,
): { orders: StoredApprovedOrder[]; result: StorageWriteResult } {
  const existing = loadOrders(customStorage);
  const nextOrders = existing.map((order) => {
    if (order.orderId !== orderId) {
      return order;
    }
    const shoppingItems = order.shoppingItems.map((item) =>
      item.ingredientId === ingredientId ? { ...item, alreadyInStock } : item,
    );
    const totalMarketCashNeeded = shoppingItems.reduce(
      (sum, item) => sum + (item.alreadyInStock ? 0 : item.subtotal),
      0,
    );
    return {
      ...order,
      shoppingItems,
      totalMarketCashNeeded,
    };
  });
  const result = saveOrders(nextOrders, customStorage);
  return { orders: result.ok ? nextOrders : existing, result };
}

export function deleteOrder(
  orderId: string,
  customStorage?: StorageLike | null,
): { orders: StoredApprovedOrder[]; result: StorageWriteResult } {
  const existing = loadOrders(customStorage);
  const nextOrders = existing.filter((order) => order.orderId !== orderId);
  const result = saveOrders(nextOrders, customStorage);
  return { orders: result.ok ? nextOrders : existing, result };
}

/** Buat nomor nota berurutan per tanggal WIB (UTC+7) dengan format "NR-YYMMDD-NN". */
export function generateNextOrderId(
  date: Date = new Date(),
  existingOrders?: readonly StoredApprovedOrder[],
  customStorage?: StorageLike | null,
): string {
  const wib = todayWibIso(date); // YYYY-MM-DD
  const datePrefix = `NR-${wib.slice(2, 4)}${wib.slice(5, 7)}${wib.slice(8, 10)}-`;

  const orders = existingOrders ?? loadOrders(customStorage);
  let maxSeq = 0;
  for (const order of orders) {
    if (!order.orderId.startsWith(datePrefix)) {
      continue;
    }
    const suffix = order.orderId.slice(datePrefix.length);
    if (!/^\d+$/.test(suffix)) {
      continue;
    }
    const seqPart = Number.parseInt(suffix, 10);
    if (seqPart > maxSeq) {
      maxSeq = seqPart;
    }
  }

  return `${datePrefix}${String(maxSeq + 1).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Resep Lokal (halaman /resep & dropdown menu)
// ---------------------------------------------------------------------------

export function hasCustomRecipes(customStorage?: StorageLike | null): boolean {
  return hasStorageKey(STORAGE_KEYS.recipes, customStorage);
}

export function loadRecipes(
  defaultRecipes: readonly StoredRecipe[] = [],
  customStorage?: StorageLike | null,
): StoredRecipe[] {
  const sentinel: StoredRecipe[] = [];
  const stored = readStorageJson(STORAGE_KEYS.recipes, isRecipeArray, sentinel, customStorage);
  if (stored !== sentinel) {
    return stored;
  }
  return cloneData([...defaultRecipes]);
}

export function saveRecipes(
  recipes: readonly StoredRecipe[],
  customStorage?: StorageLike | null,
): StorageWriteResult {
  return writeStorageJson(STORAGE_KEYS.recipes, recipes, customStorage);
}

export function upsertRecipe(
  recipe: StoredRecipe,
  defaultRecipes: readonly StoredRecipe[] = [],
  customStorage?: StorageLike | null,
): { recipes: StoredRecipe[]; result: StorageWriteResult } {
  const current = loadRecipes(defaultRecipes, customStorage);
  const index = current.findIndex((item) => item.id === recipe.id);
  const nextRecipes =
    index >= 0
      ? current.map((item, i) => (i === index ? cloneData(recipe) : item))
      : [...current, cloneData(recipe)];
  const result = saveRecipes(nextRecipes, customStorage);
  return { recipes: result.ok ? nextRecipes : current, result };
}

export function deleteRecipe(
  recipeId: string,
  defaultRecipes: readonly StoredRecipe[] = [],
  customStorage?: StorageLike | null,
): { recipes: StoredRecipe[]; result: StorageWriteResult } {
  const current = loadRecipes(defaultRecipes, customStorage);
  const nextRecipes = current.filter((item) => item.id !== recipeId);
  const result = saveRecipes(nextRecipes, customStorage);
  return { recipes: result.ok ? nextRecipes : current, result };
}

export function resetRecipes(customStorage?: StorageLike | null): void {
  removeStorageKey(STORAGE_KEYS.recipes, customStorage);
}

// ---------------------------------------------------------------------------
// Harga Pasar Lokal (halaman /harga-pasar & sumber kalkulasi HPP)
// ---------------------------------------------------------------------------

export function hasCustomMarketPrices(customStorage?: StorageLike | null): boolean {
  return hasStorageKey(STORAGE_KEYS.marketPrices, customStorage);
}

export function loadMarketPrices(
  defaultPrices: readonly StoredMarketPrice[] = [],
  customStorage?: StorageLike | null,
): StoredMarketPrice[] {
  const sentinel: StoredMarketPrice[] = [];
  const stored = readStorageJson(
    STORAGE_KEYS.marketPrices,
    isMarketPriceArray,
    sentinel,
    customStorage,
  );
  if (stored !== sentinel) {
    return stored;
  }
  return cloneData([...defaultPrices]);
}

export function saveMarketPrices(
  prices: readonly StoredMarketPrice[],
  customStorage?: StorageLike | null,
): StorageWriteResult {
  return writeStorageJson(STORAGE_KEYS.marketPrices, prices, customStorage);
}

export function updateMarketPrice(
  ingredientId: string,
  patch: Partial<Omit<StoredMarketPrice, 'ingredientId'>>,
  defaultPrices: readonly StoredMarketPrice[] = [],
  customStorage?: StorageLike | null,
): { prices: StoredMarketPrice[]; result: StorageWriteResult } {
  const current = loadMarketPrices(defaultPrices, customStorage);
  const nextPrices = current.map((item) =>
    item.ingredientId === ingredientId ? { ...item, ...patch } : item,
  );
  const result = saveMarketPrices(nextPrices, customStorage);
  return { prices: result.ok ? nextPrices : current, result };
}

export function resetMarketPrices(customStorage?: StorageLike | null): void {
  removeStorageKey(STORAGE_KEYS.marketPrices, customStorage);
}

// ---------------------------------------------------------------------------
// Draft Alur Kerja Aktif & Reset Demo Workspace
// ---------------------------------------------------------------------------

export function createEmptyDraft(targetMarginPct = 50): WorkspaceDraft {
  return {
    step: 1,
    rawChat: '',
    activePresetId: null,
    extraction: null,
    sellPricePerBox: null,
    overheadOptional: 0,
    targetMarginPct,
    inStockIngredientIds: [],
    confirmedKeys: [],
    priceOverrides: {},
    draftOrderId: null,
    publishedOrderId: null,
    overheadEnabled: false,
    ownerPrices: {},
    ownerAddonCosts: {},
    hasEditedNumbers: false,
    postEditConfirmed: false,
    fallbackNotice: null,
    updatedAt: new Date().toISOString(),
  };
}

export function loadDraft(customStorage?: StorageLike | null): WorkspaceDraft | null {
  return readStorageJson(STORAGE_KEYS.draft, isWorkspaceDraft, null, customStorage);
}

export function saveDraft(
  draft: WorkspaceDraft,
  customStorage?: StorageLike | null,
): StorageWriteResult {
  return writeStorageJson(
    STORAGE_KEYS.draft,
    { ...draft, updatedAt: new Date().toISOString() },
    customStorage,
  );
}

export function clearDraft(customStorage?: StorageLike | null): void {
  removeStorageKey(STORAGE_KEYS.draft, customStorage);
}

/** Bersihkan data demo/workspace aktif di localStorage dan cache ekstraksi di sessionStorage (Audit fix U-05). */
export function resetWorkspace(
  options: ResetWorkspaceOptions = {},
  customStorage?: StorageLike | null,
  customSessionStorage?: StorageLike | null,
): void {
  removeStorageKey(STORAGE_KEYS.draft, customStorage);
  removeStorageKey(STORAGE_KEYS.orders, customStorage);
  // Bersihkan juga kunci cache lama di localStorage bila masih tersisa.
  removeStorageKey(STORAGE_KEYS.extractCache, customStorage);

  if (options.includeCustomRecipes) {
    removeStorageKey(STORAGE_KEYS.recipes, customStorage);
  }
  if (options.includeCustomMarketPrices) {
    removeStorageKey(STORAGE_KEYS.marketPrices, customStorage);
  }
  if (options.includeExtractCache ?? true) {
    removeSessionKey(STORAGE_KEYS.extractCache, customSessionStorage);
  }
}

/** Hapus seluruh kunci NotaRasa dari localStorage maupun sessionStorage (untuk Reset Demo). */
export function clearAllNotaRasaStorage(
  customStorage?: StorageLike | null,
  customSessionStorage?: StorageLike | null,
): void {
  resetWorkspace(
    {
      includeCustomRecipes: true,
      includeCustomMarketPrices: true,
      includeExtractCache: true,
    },
    customStorage,
    customSessionStorage,
  );
  removePrefixedKeys(resolveStorage(customStorage));
  removePrefixedKeys(resolveSessionStorage(customSessionStorage));
}

/** Dengarkan perubahan storage lintas tab (misal /harga-pasar atau /resep ke halaman utama). */
export function subscribeWorkspaceStorage(onChange: (key: string) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handler = (event: StorageEvent) => {
    if (event.key && event.key.startsWith(STORAGE_PREFIX)) {
      onChange(event.key);
    }
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
