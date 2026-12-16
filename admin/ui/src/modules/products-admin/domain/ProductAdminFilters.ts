import {
  normalizeCampaignLookupKey,
} from "@wooly/contracts/catalog/domain/CampaignRules";
import {
  resolveProductCommercialPolicy,
} from "@wooly/contracts/catalog/domain/ProductCommercialPolicy";
import {
  resolveProductAdminOperationalState,
} from "@/modules/products-admin/domain/ProductAdminOperationalState";
import type {
  Product,
} from "@wooly/contracts/types/product";

export type ProductStockFilter =
  | "all"
  | "available"
  | "low"
  | "out"
  | "inconsistent";

export type ProductStatusFilter =
  | "all"
  | "publicado"
  | "preventa"
  | "agotado"
  | "oculto"
  | "borrador"
  | "invalid";

export interface ProductAdminFilterState {
  search: string;
  categoryId: string;
  campaignId: string;
  stock: ProductStockFilter;
  status: ProductStatusFilter;
}

export const EMPTY_PRODUCT_ADMIN_FILTERS:
  ProductAdminFilterState = {
    search: "",
    categoryId: "",
    campaignId: "",
    stock: "all",
    status: "all",
  };

const normalizeSearch = (
  value: unknown,
) => String(value ?? "")
  .trim()
  .toLocaleLowerCase("es")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "");

const matchesStock = (
  product: Product,
  filter: ProductStockFilter,
) => {
  if (filter === "all") {
    return true;
  }

  const inventoryState = resolveProductAdminOperationalState(product).inventoryState;

  return inventoryState === filter;
};

/** Metadatos de la misma marca autenticada; no generan asociaciones nuevas. */
export interface ProductAdminSearchMetadata {
  categories?: readonly { id: string; name: string }[];
  campaigns?: readonly { id: string; name: string; code?: string; slug?: string }[];
  badges?: readonly { code: string; label: string }[];
}

// WPM-01B.1 — SEARCH PRO V2
export function filterAdminProducts(
  products: readonly Product[],
  filters: ProductAdminFilterState,
  metadata: ProductAdminSearchMetadata = {},
): Product[] {
  const search = normalizeSearch(filters.search);
  const terms = search.split(/\s+/).filter(Boolean);
  const categoryId = normalizeSearch(filters.categoryId);
  const campaignId = normalizeCampaignLookupKey(filters.campaignId);

  // Construir índices una sola vez por consulta, no por producto.
  const categoryNames = new Map((metadata.categories ?? []).map(
    (category) => [normalizeSearch(category.id), normalizeSearch(category.name)],
  ));
  const campaignNames = new Map((metadata.campaigns ?? []).map(
    (campaign) => [normalizeCampaignLookupKey(campaign.id),
      [campaign.name, campaign.code, campaign.slug].map(normalizeSearch).join(" ")],
  ));
  const badgeNames = new Map((metadata.badges ?? []).map(
    (badge) => [normalizeSearch(badge.code), normalizeSearch(badge.label)],
  ));

  const matches = products.flatMap((product, index) => {
    const policy = resolveProductCommercialPolicy(product);

    const code = normalizeSearch(product.code);
    const barcode = normalizeSearch(product.barcode);
    const sku = normalizeSearch(product.sku);
    const title = normalizeSearch(product.title);
    const description = normalizeSearch(product.description);

    const category = normalizeSearch(product.category);
    const campaignTerms = (product.campaigns ?? []).flatMap((id) => [
      normalizeSearch(id),
      campaignNames.get(normalizeCampaignLookupKey(id)) ?? "",
    ]);
    const badgeTerms = (product.badges ?? []).flatMap((badge) => [
      normalizeSearch(badge),
      badgeNames.get(normalizeSearch(badge)) ?? "",
    ]);

    const searchableText = [
      code,
      barcode,
      sku,
      title,
      description,
      category,
      categoryNames.get(category) ?? "",
      ...campaignTerms,
      ...badgeTerms,
    ].join(" ");

    // Cada termino debe aparecer; su orden no importa.
    const matchesSearch = terms.every((term) =>
      searchableText.includes(term)
    );

    const matchesCategory =
      !categoryId ||
      normalizeSearch(product.category) === categoryId;

    const matchesCampaign =
      !campaignId ||
      (product.campaigns ?? []).some(
        (id) => normalizeCampaignLookupKey(id) === campaignId,
      );

    const matchesStatus =
      filters.status === "all" ||
      policy.status === filters.status;

    if (
      !matchesSearch ||
      !matchesCategory ||
      !matchesCampaign ||
      !matchesStock(product, filters.stock) ||
      !matchesStatus
    ) {
      return [];
    }

    // El codigo comercial tiene prioridad sobre nombres.
    // Sin busqueda se conserva el orden original.
    let rank = 0;

    if (search) {
      if (code && code === search) {
        rank = 0;
      } else if (code && code.startsWith(search)) {
        rank = 1;
      } else if (code && code.includes(search)) {
        rank = 2;
      } else if (barcode && barcode === search) {
        rank = 3;
      } else if (barcode && barcode.startsWith(search)) {
        rank = 4;
      } else if (title && title === search) {
        rank = 5;
      } else if (title && terms.every((term) => title.includes(term))) {
        rank = 6;
      } else {
        rank = 7;
      }
    }

    return [{ product, index, rank }];
  });

  matches.sort((a, b) =>
    a.rank - b.rank || a.index - b.index
  );

  return matches.map(({ product }) => product);
}

export const hasActiveProductAdminFilters = (
  filters: ProductAdminFilterState,
) => filters.search.trim().length > 0 ||
  filters.categoryId.length > 0 ||
  filters.campaignId.length > 0 ||
  filters.stock !== "all" ||
  filters.status !== "all";
