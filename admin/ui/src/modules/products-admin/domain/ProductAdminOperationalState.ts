import {
  resolveProductCommercialPolicy,
  type ProductCommercialIssue,
} from "@wooly/contracts/catalog/domain/ProductCommercialPolicy";
import type {
  Product,
} from "@wooly/contracts/types/product";

import { resolveAdminInventory, type AdminProduct } from "./ProductAdminInventory";

export type ProductAdminInventoryState = ReturnType<typeof resolveAdminInventory>["inventoryState"];

const STATUS_LABELS = {
  borrador: "Borrador",
  oculto: "Oculto",
  preventa: "Preventa",
  publicado: "Publicado",
  agotado: "Agotado",
  invalid: "Estado inválido",
} as const;

const ISSUE_LABELS: Partial<Record<ProductCommercialIssue, string>> = {
  "invalid-status": "Estado inválido",
  "missing-id": "Sin identidad técnica",
  "missing-title": "Sin nombre",
  "missing-image": "Sin imagen",
  "missing-description": "Sin descripción",
  "invalid-base-price": "Precio inválido",
  "invalid-stock": "Sin saldo válido para la venta",
  "stock-status-mismatch": "Publicado sin stock",
};

export function resolveProductAdminOperationalState(
  product: AdminProduct,
  options: { imageLoadFailed?: boolean } = {},
) {
  const policy = resolveProductCommercialPolicy(product);
  const inventory = resolveAdminInventory(product);

  const observations = policy.issues
    .map((issue) => ISSUE_LABELS[issue])
    .filter((label): label is string => Boolean(label));

  if (options.imageLoadFailed && !observations.includes("Imagen no disponible")) {
    observations.push("Imagen no disponible");
  }

  return {
    policy,
    statusLabel: STATUS_LABELS[policy.status],
    ...inventory,
    observations,
  };
}

export function summarizeProductAdminOperations(
  products: readonly Product[],
) {
  return products.reduce(
    (summary, product) => {
      const state = resolveProductAdminOperationalState(product);

      if (state.policy.isPubliclyVisible) {
        summary.visible += 1;
      }

      if (state.policy.isPurchasable) {
        summary.sellable += 1;
      }

      if (state.observations.length > 0) {
        summary.observed += 1;
      }

      return summary;
    },
    {
      total: products.length,
      visible: 0,
      sellable: 0,
      observed: 0,
    },
  );
}
