import { baseOf, calculate, higherTiers, money, saveTestOffer, utc, type Item, type Mode } from "./offers";

export const operations = ["Crear", "Actualizar", "Retirar"] as const;
export type Operation = typeof operations[number];
export type Rule = { operation: Operation; mode: Mode; raw: string; start: string; end: string };
type Proposal = { item: Item; offer: Item["offer"]; reason: string };
export type Result = { confirmed: number; stopped: boolean; failure?: string };

export function planOffers(items: Item[], rule: Rule, now = Date.now()) {
  const startsAt = utc(rule.start);
  const endsAt = utc(rule.end);
  const remove = rule.operation === "Retirar";
  const dateError = !remove && ((rule.start && !startsAt) || (rule.end && !endsAt) ||
    (endsAt && Date.parse(endsAt) <= Math.max(now, startsAt ? Date.parse(startsAt) : 0)));
  const ids = new Set<string>();
  const duplicates = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) duplicates.add(item.id);
    ids.add(item.id);
  }
  const rows = items.map((item): Proposal => {
    const skip = (reason: string) => ({ item, reason, offer: null });
    if (!item.id || duplicates.has(item.id)) return skip("Identificador duplicado o ausente");
    if (item.pricing.currency !== "PEN") return skip("Requiere lista en PEN");
    const tiers = item.pricing.tiers;
    const base = baseOf(item);
    if (!base) return skip("Sin precio base");
    if (new Set(tiers.map(t => t.minimumQuantity)).size !== tiers.length ||
        tiers.some(t => !Number.isInteger(t.minimumQuantity) || t.minimumQuantity < 1 ||
          !(t.unitPrice > 0) || Math.round(t.unitPrice * 100) / 100 !== t.unitPrice)) return skip("Revisar escalas");
    if (rule.operation === "Crear" && item.offer) return skip("Oferta existente protegida");
    if (rule.operation !== "Crear" && !item.offer) return skip("Sin oferta registrada");
    if (item.offer && item.offer.status !== "ACTIVE") return skip("Estado protegido");
    if (remove) return { item, offer: null, reason: "" };
    if (dateError) return skip("Vigencia inválida");
    const unitPrice = calculate(base, rule.raw, rule.mode);
    if (unitPrice === null) return skip("Descuento inválido para el precio base");
    if (higherTiers(item, unitPrice).length) return skip("Supera una escala · máximo " + money(Math.min(...tiers.map(t => t.unitPrice))));
    if (item.offer && unitPrice === item.offer.unitPrice && startsAt === item.offer.startsAt &&
        endsAt === item.offer.endsAt) return skip("Sin cambios");
    return { item, offer: { unitPrice, startsAt, endsAt, status: "ACTIVE" }, reason: "" };
  });
  return { rows, eligible: rows.filter(r => !r.reason), invalidDates: !!dateError };
}

export async function applyOffers(brand: string, rows: Proposal[], allowed: () => boolean,
  stop: () => boolean, progress: (completed: number, item: Item) => void): Promise<Result> {
  let confirmed = 0;
  for (const { item, offer, reason } of rows) {
    if (reason) continue;
    if (stop() || !allowed()) return { confirmed, stopped: true };
    progress(confirmed, item);
    try {
      await saveTestOffer(brand, item, offer, allowed);
      confirmed++;
    } catch {
      return { confirmed, stopped: true, failure: item.code || item.name };
    }
  }
  return { confirmed, stopped: false };
}
