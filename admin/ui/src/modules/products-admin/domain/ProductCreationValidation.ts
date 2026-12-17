/** Reglas de identidad del alta protegida, alineadas a ProductCatalogAdminValidation de CORE.
 * La autorización y unicidad definitivas permanecen en CORE.
 */
import { VOLUME_PRICES } from "@wooly/contracts/domain/volumePricing/VolumePricingConfig";
import type { CreateCanonicalProductInput } from "../integrations/jungCore/JungCoreProductCreation";
export const normalizeCreationName = (value: string) => value.trim().replace(/\s+/g, " ");
const hasControl = (value: string) => /[\u0000-\u001f\u007f-\u009f]/.test(value);
type Identity = Pick<CreateCanonicalProductInput, "code" | "barcode" | "sunatCode" | "name" | "description" | "categoryId">;
export function validateCreationIdentity(input: Identity) {
  const code = input.code.trim(), name = normalizeCreationName(input.name);
  const description = (input.description ?? "").trim();
  return {
    code: !code || code.length > 64 || hasControl(input.code) ? "Código obligatorio: 1–64 caracteres, sin caracteres de control." : "",
    name: name.length < 2 || name.length > 160 ? "Nombre comercial: 2–160 caracteres." : "",
    description: description.length > 4000 ? "Descripción: máximo 4000 caracteres." : "",
    barcode: hasControl(input.barcode ?? "") ? "Código de barras: no admite caracteres de control." : "",
    sunatCode: hasControl(input.sunatCode ?? "") ? "Código SUNAT: no admite caracteres de control." : "",
    categoryId: !input.categoryId.trim() ? "Selecciona una categoría de CORE." : "",
  };
}
export function validCreationTiers(tiers: CreateCanonicalProductInput["tiers"]) {
  if (!tiers?.length) return true;
  const ids = tiers.map(tier => tier.minimumQuantity);
  return ids.includes(1) && new Set(ids).size === ids.length &&
    tiers.every(tier => VOLUME_PRICES.some(definition => definition.qty === tier.minimumQuantity) &&
      Number.isFinite(tier.unitPrice) && tier.unitPrice > 0 && tier.unitPrice <= 9999999999.99 &&
      /^\d+(?:\.\d{1,2})?$/.test(String(tier.unitPrice)));
}
