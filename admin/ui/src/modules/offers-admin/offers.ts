import { offerWindow } from "../products-admin/domain/OfferWindow";
import { z } from "zod";
import type { ProtectedProduct } from "../products-admin/integrations/JungCoreProtectedProducts";
import { loadAdminProductPricing, replaceTestOfferPricing } from "../admin-auth/services/AdminAuthClient";
import { PRODUCT_EDIT_TEST_BRAND } from "../products-admin/domain/ProductEditAccess";

export type Item = Pick<ProtectedProduct, "id" | "code" | "name" | "pricing" | "offer" | "status" | "category">;
type Offer = NonNullable<Item["offer"]>;
export const baseOf = (item: Item) => item.pricing.tiers.find(t => t.minimumQuantity === 1)?.unitPrice ?? 0;
export const cents = (value: number) => Math.round(value * 100);
export const money = (price: number) => "S/ " + price.toFixed(2);
export const states = ["Vigente", "Programada", "Vencida", "Sin oferta", "Revisar"] as const;
export function stateOf(item: Item, now: number): typeof states[number] {
  const o = item.offer;
  if (!o) return "Sin oferta";
  if (o.status !== "ACTIVE" || !(o.unitPrice > 0 && o.unitPrice < baseOf(item))) return "Revisar";
  return offerWindow(o, now);
}

export type Mode = "Precio final" | "Porcentaje" | "Rebaja fija";
export function calculate(base: number, raw: string, mode: Mode) {
  if (!/^\d+([.,]\d{1,2})?$/.test(raw.trim())) return null;
  const input = cents(Number(raw.replace(",", ".")));
  const total = cents(base);
  if (!Number.isSafeInteger(input) || input <= 0 || total <= 0) return null;
  const result = mode === "Precio final" ? input : mode === "Porcentaje"
    ? Math.round(total * (10000 - input) / 10000) : total - input;
  return result > 0 && result < total ? result / 100 : null;
}

export function lima(iso: string | null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  return new Date(Date.parse(iso) - 5 * 3600000).toISOString().slice(0, 19);
}
export function utc(local: string) {
  if (!local) return null;
  const time = Date.parse(local + "-05:00");
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}
export function higherTiers(item: Item, price: number) {
  return item.pricing.tiers.filter(t => price > t.unitPrice);
}

const amount = z.number().positive().max(9999999999.99).refine(n => cents(n) / 100 === n);
const tier = z.object({ minimumQuantity: z.number().int().positive(), unitPrice: amount });
const instant = z.string().datetime({ offset: true }).nullable();
const pricing = z.object({
  success: z.literal(true),
  data: z.object({
    priceList: z.object({ id: z.literal("a8960b95-a2a6-4924-94d7-698059c6457e"),
      code: z.literal("WOOLY-PEN-TEST"), currency: z.literal("PEN") }),
    tiers: z.array(tier).nonempty(),
    offer: z.object({ unitPrice: amount, startsAt: instant, endsAt: instant, status: z.literal("ACTIVE") }).nullable(),
  }),
});
function matches(value: unknown, item: Item, expected: Offer | null) {
  const parsed = pricing.safeParse(value);
  if (!parsed.success) return false;
  const { tiers, offer } = parsed.data.data;
  const wanted = item.pricing.tiers;
  return new Set(wanted.map(t => t.minimumQuantity)).size === wanted.length &&
    new Set(tiers.map(t => t.minimumQuantity)).size === tiers.length &&
    tiers.length === wanted.length && wanted.every(t => tiers.some(other =>
      other.minimumQuantity === t.minimumQuantity && other.unitPrice === t.unitPrice)) &&
    (offer && expected ? offer.unitPrice === expected.unitPrice && offer.status === expected.status &&
      offer.startsAt === expected.startsAt && offer.endsAt === expected.endsAt : offer === expected);
}

// La comprobación previa reduce conflictos. CORE todavía no ofrece compare-and-set para ofertas.
export async function saveTestOffer(brand: string, item: Item, offer: Offer | null, allowed: () => boolean) {
  const base = baseOf(item);
  if (brand !== PRODUCT_EDIT_TEST_BRAND || !allowed() || item.pricing.currency !== "PEN" || !base ||
      (!offer && !item.offer) || (offer && (offer.status !== "ACTIVE" || !amount.safeParse(offer.unitPrice).success ||
      offer.unitPrice >= base || higherTiers(item, offer.unitPrice).length ||
      !instant.safeParse(offer.startsAt).success || !instant.safeParse(offer.endsAt).success ||
      (offer.endsAt && Date.parse(offer.endsAt) <= Math.max(Date.now(), Date.parse(offer.startsAt || "") || 0))))) {
    throw new Error("Revisa el precio, las fechas y los permisos.");
  }
  const previous = await loadAdminProductPricing(brand, item.id);
  if (!matches(previous, item, item.offer) || !allowed()) {
    throw new Error("La lista, las escalas, la oferta o los permisos cambiaron. Actualiza antes de continuar.");
  }
  const tiers = item.pricing.tiers.map(({ minimumQuantity, unitPrice }) => ({ minimumQuantity, unitPrice }));
  try {
    const result = await replaceTestOfferPricing(brand, item.id, {
      tiers, offer: offer && { unitPrice: offer.unitPrice, startsAt: offer.startsAt, endsAt: offer.endsAt },
    });
    const verified = await loadAdminProductPricing(brand, item.id);
    if (!matches(result, item, offer) || !matches(verified, item, offer)) throw new Error();
  } catch {
    throw new Error("No se pudo confirmar el resultado. Actualiza y verifica la oferta antes de volver a intentarlo.");
  }
}
