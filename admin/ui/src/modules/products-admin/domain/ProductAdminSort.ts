import type { Product } from "@wooly/contracts/types/product";

export const PRODUCT_ADMIN_SORT_OPTIONS = [
  { value: "relevance", label: "Relevancia" },
  { value: "name-asc", label: "Nombre A–Z" },
  { value: "name-desc", label: "Nombre Z–A" },
  { value: "code-asc", label: "Código ascendente" },
  { value: "code-desc", label: "Código descendente" },
  { value: "price-asc", label: "Precio unitario menor" },
  { value: "price-desc", label: "Precio unitario mayor" },
  { value: "stock-asc", label: "Stock menor" },
  { value: "stock-desc", label: "Stock mayor" },
  { value: "priority-asc", label: "Prioridad ascendente" },
  { value: "priority-desc", label: "Prioridad descendente" },
] as const;

export type ProductAdminSort = typeof PRODUCT_ADMIN_SORT_OPTIONS[number]["value"];
export const DEFAULT_PRODUCT_ADMIN_SORT: ProductAdminSort = "relevance";

const collator = new Intl.Collator("es-PE", { sensitivity: "base", numeric: true });
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const number = (value: unknown, valid: (n: number) => boolean): number | null =>
  typeof value === "number" && Number.isFinite(value) && valid(value) ? value : null;

type SortValue = string | number | null;

function compareValues(a: SortValue, b: SortValue, direction: number): number {
  // Los datos ausentes quedan al final en AMBAS direcciones.
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  const comparison = typeof a === "number" && typeof b === "number"
    ? a < b ? -1 : a > b ? 1 : 0
    : collator.compare(String(a), String(b));
  return comparison * direction;
}

/** Recibe resultados ya filtrados y ordenados por relevancia; no muta el catálogo. */
export function sortAdminProducts(
  products: readonly Product[],
  sort: ProductAdminSort,
): Product[] {
  if (sort === "relevance") return [...products];

  const direction = sort.endsWith("-desc") ? -1 : 1;
  const value = (product: Product): SortValue => {
    switch (sort) {
      case "name-asc": case "name-desc": return text(product.title);
      case "code-asc": case "code-desc": return text(product.code);
      case "price-asc": case "price-desc": return number(product.price_1, n => n > 0);
      case "stock-asc": case "stock-desc": return number(product.stock, n => n >= 0);
      case "priority-asc": case "priority-desc": return number(product.priority, () => true);
      default: return null;
    }
  };

  // Desempate estable: conserva la relevancia/orden previo para valores iguales.
  return products.map((product, index) => ({ product, index, value: value(product) }))
    .sort((a, b) => compareValues(a.value, b.value, direction) || a.index - b.index)
    .map(entry => entry.product);
}
