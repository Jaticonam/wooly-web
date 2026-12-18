export function offerWindow(offer: { startsAt: string | null; endsAt: string | null }, now = Date.now()) {
  const start = offer.startsAt === null ? -Infinity : Date.parse(offer.startsAt);
  const end = offer.endsAt === null ? Infinity : Date.parse(offer.endsAt);
  if (!(start <= end)) return "Revisar";
  return now < start ? "Programada" : now > end ? "Vencida" : "Vigente";
}
