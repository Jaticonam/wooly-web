import {
  describe,
  expect,
  it,
} from "vitest";

import type {
  Product,
} from "@wooly/contracts/types/product";
import {
  resolveProductAdminOperationalState,
  summarizeProductAdminOperations,
} from "./ProductAdminOperationalState";

const product = (changes: Partial<Product> = {}): Product => ({
  id: "FL-001",
  title: "Ramo premium",
  description: "Producto",
  category: "flores",
  price_1: 10,
  stock: 20,
  img: "/ramo.jpg",
  status: "publicado",
  ...changes,
});

describe("ProductAdminOperationalState", () => {
  it("mantiene la observación comercial separada del cero físico", () => {
    const state = resolveProductAdminOperationalState(product({ stock: 0 }));

    expect(state.inventoryState).toBe("out");
    expect(state.inventoryLabel).toBe("Sin stock · 0");
    expect(state.observations).toContain("Publicado sin stock");
  });

  it("deriva métricas operativas desde la política comercial", () => {
    const summary = summarizeProductAdminOperations([
      product(),
      product({ id: "FL-002", status: "preventa" }),
      product({ id: "FL-003", status: "oculto" }),
      product({ id: "FL-004", stock: 0 }),
    ]);

    expect(summary).toEqual({
      total: 4,
      visible: 2,
      sellable: 1,
      observed: 1,
    });
  });
});

it.each(["borrador", "oculto", "preventa", "agotado", "publicado"])(
  "clasifica saldos independientemente de %s", status => {
    for (const [stock, label] of [
      [undefined, "Sin inventario"], [null, "Sin inventario"], [0, "Sin stock · 0"],
      [1, "Stock bajo · 1"], [5, "Stock bajo · 5"], [6, "Disponible · 6"],
      [200, "Disponible · 200"], [-1, "Stock inconsistente"], [NaN, "Stock inconsistente"],
      [Infinity, "Stock inconsistente"], [1.5, "Stock inconsistente"],
    ] as const) {
      const state = resolveProductAdminOperationalState(product({ status, stock }));
      expect(state.inventoryLabel).toBe(label);
      expect(state.policy.status).toBe(status);
      if (["borrador", "oculto", "agotado"].includes(status)) expect(state.policy.isPurchasable).toBe(false);
    }
  },
);
