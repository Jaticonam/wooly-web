import { describe, expect, it } from "vitest";
import type { Product } from "@wooly/contracts/types/product";
import { sortAdminProducts, type ProductAdminSort } from "./ProductAdminSort";

const a: Product = { id: "a", title: "Árbol 2", code: "P-2", description: "", category: "flores", price_1: 12, stock: 0, priority: 5, img: "" };
const b: Product = { ...a, id: "b", title: "Árbol 10", code: "P-10", price_1: 4, stock: 8, priority: 0 };
const c: Product = { ...a, id: "c", title: "Zorro", code: null, price_1: 0, stock: null };
const d: Product = { id: "d", title: " ", description: "", category: "flores", price_1: NaN, stock: -1, img: "" };
const catalog = Object.freeze([c, b, d, a]);

describe("ProductAdminSort", () => {
  const cases: [ProductAdminSort, string[]][] = [
    ["relevance", ["c", "b", "d", "a"]],
    ["name-asc", ["a", "b", "c", "d"]],
    ["name-desc", ["c", "b", "a", "d"]],
    ["code-asc", ["a", "b", "c", "d"]],
    ["code-desc", ["b", "a", "c", "d"]],
    ["price-asc", ["b", "a", "c", "d"]],
    ["price-desc", ["a", "b", "c", "d"]],
    ["stock-asc", ["a", "b", "c", "d"]],
    ["stock-desc", ["b", "a", "c", "d"]],
    ["priority-asc", ["b", "c", "a", "d"]],
    ["priority-desc", ["c", "a", "b", "d"]],
  ];
  it.each(cases)("ordena %s sin mutar el origen", (sort, expected) => {
    expect(sortAdminProducts(catalog, sort).map(p => p.id)).toEqual(expected);
    expect(catalog.map(p => p.id)).toEqual(["c", "b", "d", "a"]);
  });

  it("distingue stock cero de stock desconocido y excluye números no finitos", () => {
    const invalid = { ...a, id: "invalid", stock: Infinity, price_1: Infinity, priority: NaN };
    expect(sortAdminProducts([invalid, a, b], "stock-asc").map(p => p.id)).toEqual(["a", "b", "invalid"]);
    expect(sortAdminProducts([invalid, a, b], "price-desc").map(p => p.id)).toEqual(["a", "b", "invalid"]);
    expect(sortAdminProducts([invalid, a, b], "priority-desc").map(p => p.id)).toEqual(["a", "b", "invalid"]);
  });

  it("mantiene el orden previo en empates y tolera catálogo vacío", () => {
    expect(sortAdminProducts([c, a], "priority-desc")).toEqual([c, a]);
    expect(sortAdminProducts([], "price-asc")).toEqual([]);
  });
});
