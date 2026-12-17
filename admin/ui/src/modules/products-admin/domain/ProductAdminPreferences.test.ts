import { describe, expect, it, vi } from "vitest";
import {
  defaultProductAdminPreferences, loadProductAdminPreferences, normalizeProductAdminPreferences,
  PRODUCT_ADMIN_PREFERENCES_KEY, saveProductAdminPreferences,
} from "./ProductAdminPreferences";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
  };
}

describe("ProductAdminPreferences", () => {
  it("restores all five validated display preferences", () => {
    const storage = memoryStorage();
    const preferences = { ...defaultProductAdminPreferences(), viewMode: "table" as const,
      density: "compact" as const, sort: "price-desc" as const, pageSize: 100 as const,
      columns: { ...defaultProductAdminPreferences().columns, image: false, priority: false } };
    expect(saveProductAdminPreferences(preferences, storage)).toBe(true);
    expect(loadProductAdminPreferences(storage)).toEqual(preferences);
    expect(storage.setItem).toHaveBeenCalledWith(PRODUCT_ADMIN_PREFERENCES_KEY, expect.any(String));
  });

  it("validates each field independently and drops commercial or unknown fields", () => {
    const preferences = normalizeProductAdminPreferences({
      viewMode: "unsupported", density: "compact", sort: "wrong", pageSize: "200",
      columns: { image: false, stock: "false", unexpected: false },
      filters: { search: "private" }, selectedProductIds: ["sku"], requestedPage: 9,
    });
    expect(preferences).toEqual({ ...defaultProductAdminPreferences(), density: "compact",
      columns: { ...defaultProductAdminPreferences().columns, image: false } });
    const storage = memoryStorage();
    expect(saveProductAdminPreferences({ ...preferences, filters: "private", selectedProductIds: ["sku"] } as typeof preferences, storage)).toBe(true);
    const raw = storage.getItem(PRODUCT_ADMIN_PREFERENCES_KEY);
    expect(raw).not.toContain("private");
    expect(raw).not.toContain("selectedProductIds");
    expect(raw).not.toContain("requestedPage");
  });

  it.each(["broken json", "null", "[]", '{"version":2,"preferences":{"viewMode":"table"}}'])("falls back safely for %s", raw => {
    const storage = memoryStorage();
    storage.setItem(PRODUCT_ADMIN_PREFERENCES_KEY, raw);
    expect(loadProductAdminPreferences(storage)).toEqual(defaultProductAdminPreferences());
  });

  it("does not block presentation when browser storage is unavailable", () => {
    const storage = { getItem: vi.fn(() => { throw new Error("denied"); }),
      setItem: vi.fn(() => { throw new Error("quota"); }) };
    expect(loadProductAdminPreferences(storage)).toEqual(defaultProductAdminPreferences());
    expect(saveProductAdminPreferences(defaultProductAdminPreferences(), storage)).toBe(false);
  });
});
