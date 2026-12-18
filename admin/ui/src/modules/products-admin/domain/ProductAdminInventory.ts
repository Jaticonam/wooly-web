import type { Product } from "@wooly/contracts/types/product";

type Balance = { onHand: number; reserved: number; available: number };
type Inventory = { balances: readonly Balance[]; error?: unknown };
export type AdminProduct = Product & {
  adminInventory?: { onHand: number; reserved: number } | "inconsistent" | "unavailable";
};

const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function readAdminInventory(inventory: Inventory): Pick<AdminProduct, "stock" | "adminInventory"> {
  if (inventory.error) return { stock: null, adminInventory: "unavailable" };
  if (!inventory.balances.length) return { stock: null };
  let onHand = 0, reserved = 0, stock = 0;
  for (const row of inventory.balances) {
    if (![row.onHand, row.reserved, row.available].every(valid) ||
        row.onHand - row.reserved !== row.available) {
      return { stock: null, adminInventory: "inconsistent" };
    }
    onHand += row.onHand;
    reserved += row.reserved;
    stock += row.available;
  }
  if (!valid(onHand)) return { stock: null, adminInventory: "inconsistent" };
  return { stock, adminInventory: { onHand, reserved } };
}

export const inventoryUnavailable = "Inventario no disponible";

export function resolveAdminInventory({ stock, adminInventory }: AdminProduct) {
  if (adminInventory === "unavailable") return { inventoryState: "unavailable", inventoryLabel: inventoryUnavailable } as const;
  if (adminInventory === "inconsistent" || (stock != null && !valid(stock))) {
    return { inventoryState: "inconsistent", inventoryLabel: "Stock inconsistente" } as const;
  }
  if (stock == null) return { inventoryState: "untracked", inventoryLabel: "Sin inventario" } as const;
  const totals = adminInventory;
  if (stock === 0) return { inventoryState: "out", inventoryLabel: "Sin stock · 0", totals } as const;
  if (stock <= 5) return { inventoryState: "low", inventoryLabel: `Stock bajo · ${stock}`, totals } as const;
  return { inventoryState: "available", inventoryLabel: `Disponible · ${stock}`, totals } as const;
}
