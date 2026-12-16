import { describe, expect, it } from "vitest";
import { paginateAdminProducts, PRODUCT_ADMIN_PAGE_SIZES } from "./ProductAdminPagination";

const catalog = Object.freeze(Array.from({ length: 286 }, (_, i) => i + 1));

describe("ProductAdminPagination", () => {
  it.each(PRODUCT_ADMIN_PAGE_SIZES)("pagina sin perder ni duplicar elementos con tamaño %i", size => {
    const first = paginateAdminProducts(catalog, 1, size);
    expect(first.items.length).toBe(size);
    expect(first.start).toBe(1);
    const items = Array.from({ length: first.pageCount }, (_, i) =>
      paginateAdminProducts(catalog, i + 1, size).items).flat();
    expect(items).toEqual(catalog);
  });

  it("recorta la última página y corrige límites", () => {
    expect(paginateAdminProducts(catalog, 99, 50)).toMatchObject({
      page: 6, pageCount: 6, start: 251, end: 286, total: 286,
    });
    expect(paginateAdminProducts(catalog, 99, 50).items).toHaveLength(36);
    for (const invalid of [-1, 0, NaN, Infinity, 1.5]) {
      expect(paginateAdminProducts(catalog, invalid, 50).page).toBe(1);
    }
  });

  it("representa un resultado vacío sin rangos ficticios", () => {
    expect(paginateAdminProducts([], 5, 50)).toEqual({
      items: [], page: 1, pageCount: 1, total: 0, start: 0, end: 0,
    });
  });
});
