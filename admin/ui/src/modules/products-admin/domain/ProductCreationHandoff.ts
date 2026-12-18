import type { Product } from "@wooly/contracts/types/product";
import type { CreatedCanonicalProduct } from "../integrations/jungCore/JungCoreProductCreation";

/** No fabricar una ficha a partir de la respuesta parcial del alta. */
export function resolveCreatedProfile(
  snapshot: readonly Product[],
  created: CreatedCanonicalProduct,
  brandId: string | undefined,
): Product | null {
  if (!brandId || created.brandId !== brandId || created.status !== "DRAFT" || !created.id?.trim()) return null;
  const matches = snapshot.filter(item => item.id === created.id);
  if (matches.length !== 1) return null;
  const item = matches[0];
  const status = String(item.status ?? "").trim().toLowerCase();
  if (item.code !== created.code || item.title !== created.name ||
      !["draft", "borrador"].includes(status)) return null;
  if (created.barcode !== undefined && (item.barcode ?? null) !== (created.barcode ?? null)) return null;
  if (created.sunatCode !== undefined && (item.sunatCode ?? null) !== (created.sunatCode ?? null)) return null;
  return item;
}
