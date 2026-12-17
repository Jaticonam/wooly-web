import { DEFAULT_PRODUCT_ADMIN_COLUMNS, PRODUCT_ADMIN_COLUMN_OPTIONS, type ProductAdminColumnVisibility, type ProductAdminDensity } from "./ProductAdminDisplay";
import type { ProductAdminViewMode } from "./ProductAdminViewMode";
import { DEFAULT_PRODUCT_ADMIN_SORT, PRODUCT_ADMIN_SORT_OPTIONS, type ProductAdminSort } from "./ProductAdminSort";
import { DEFAULT_PRODUCT_ADMIN_PAGE_SIZE, PRODUCT_ADMIN_PAGE_SIZES, type ProductAdminPageSize } from "./ProductAdminPagination";

export const PRODUCT_ADMIN_PREFERENCES_KEY = "wooly.admin.products.display.v1";

export interface ProductAdminPreferences {
  viewMode: ProductAdminViewMode;
  density: ProductAdminDensity;
  columns: ProductAdminColumnVisibility;
  sort: ProductAdminSort;
  pageSize: ProductAdminPageSize;
}

export function defaultProductAdminPreferences(): ProductAdminPreferences {
  return { viewMode: "grid", density: "comfortable", columns: { ...DEFAULT_PRODUCT_ADMIN_COLUMNS },
    sort: DEFAULT_PRODUCT_ADMIN_SORT, pageSize: DEFAULT_PRODUCT_ADMIN_PAGE_SIZE };
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

/** Valida exclusivamente preferencias visuales; ignora claves adicionales y datos comerciales. */
export function normalizeProductAdminPreferences(value: unknown): ProductAdminPreferences {
  const source = record(value);
  const defaults = defaultProductAdminPreferences();
  const savedColumns = record(source.columns);
  const columns = { ...defaults.columns };
  for (const { key } of PRODUCT_ADMIN_COLUMN_OPTIONS) {
    const visible = savedColumns[key];
    if (typeof visible === "boolean") columns[key] = visible;
  }
  return {
    viewMode: source.viewMode === "grid" || source.viewMode === "list" || source.viewMode === "table" ? source.viewMode : defaults.viewMode,
    density: source.density === "comfortable" || source.density === "compact" ? source.density : defaults.density,
    columns,
    sort: PRODUCT_ADMIN_SORT_OPTIONS.find(option => option.value === source.sort)?.value ?? defaults.sort,
    pageSize: PRODUCT_ADMIN_PAGE_SIZES.find(size => size === source.pageSize) ?? defaults.pageSize,
  };
}

type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

export function loadProductAdminPreferences(storage?: PreferenceStorage): ProductAdminPreferences {
  try {
    const raw = (storage ?? window.localStorage).getItem(PRODUCT_ADMIN_PREFERENCES_KEY);
    if (!raw) return defaultProductAdminPreferences();
    const envelope = record(JSON.parse(raw));
    return envelope.version === 1 ? normalizeProductAdminPreferences(envelope.preferences) : defaultProductAdminPreferences();
  } catch {
    return defaultProductAdminPreferences();
  }
}

export function saveProductAdminPreferences(preferences: ProductAdminPreferences, storage?: PreferenceStorage): boolean {
  try {
    (storage ?? window.localStorage).setItem(PRODUCT_ADMIN_PREFERENCES_KEY, JSON.stringify({
      version: 1, preferences: normalizeProductAdminPreferences(preferences),
    }));
    return true;
  } catch {
    // La interfaz sigue operativa cuando el navegador bloquea o agota el almacenamiento.
    return false;
  }
}
