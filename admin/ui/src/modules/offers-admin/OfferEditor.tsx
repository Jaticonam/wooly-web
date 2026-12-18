import { useEffect, useRef, useState } from "react";
import { BadgePercent, LoaderCircle } from "lucide-react";
import AdminModal from "../admin/components/AdminModal/AdminModal";
import { baseOf, calculate, higherTiers, lima, money, saveTestOffer, utc, type Item, type Mode } from "./offers";

type Props = {
  item: Item;
  brand: string;
  editable: boolean;
  close: () => void;
  refresh: (message: string) => void;
};

export default function OfferEditor({ item, brand, editable, close, refresh }: Props) {
  const existing = item.offer;
  const base = baseOf(item);
  const [mode, setMode] = useState<Mode>("Precio final");
  const [raw, setRaw] = useState(existing?.unitPrice.toFixed(2) ?? "");
  const [start, setStart] = useState(lima(existing?.startsAt ?? null));
  const [end, setEnd] = useState(lima(existing?.endsAt ?? null));
  const [review, setReview] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const allowed = useRef(false);
  useEffect(() => {
    allowed.current = editable;
    return () => { allowed.current = false; };
  }, [editable, brand, item.id]);

  const price = calculate(base, raw, mode);
  const higher = price ? higherTiers(item, price) : [];
  const startsAt = start && start === lima(existing?.startsAt ?? null) ? existing!.startsAt : utc(start);
  const endsAt = end && end === lima(existing?.endsAt ?? null) ? existing!.endsAt : utc(end);
  const invalidDates = (!!start && !startsAt) || (!!end && !endsAt) ||
    (!!endsAt && Date.parse(endsAt) <= Math.max(Date.now(), startsAt ? Date.parse(startsAt) : 0));
  const unchanged = price === existing?.unitPrice && startsAt === existing?.startsAt && endsAt === existing?.endsAt;
  const valid = !!price && !invalidDates && !higher.length && !unchanged;
  const removing = review === "remove";

  async function confirm() {
    if (!review || lock.current || !editable || error || (!removing && (!valid || !price))) return;
    lock.current = true;
    setBusy(true);
    try {
      await saveTestOffer(brand, item, removing ? null : {
        status: "ACTIVE", unitPrice: price!, startsAt, endsAt,
      }, () => allowed.current);
      if (allowed.current) refresh(removing ? "Oferta retirada en CORE TEST." : "Oferta guardada y verificada en CORE TEST.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Actualiza los datos de CORE.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return <AdminModal open size="drawer" onClose={() => { if (!lock.current) close(); }}
    title={removing ? "Retirar oferta" : review ? "Confirmar oferta" : !editable ? "Simular oferta" : existing ? "Editar oferta" : "Nueva oferta"}
    >
    <div className="wo">
      <strong className="wo-identity">{[item.code, item.name].filter(Boolean).join(" · ")}</strong>
      <div className="wo-preview">
        <BadgePercent size={24} aria-hidden="true" />
        <div><small>{removing ? "Precio al retirar" : "Precio de oferta"}</small>
          <strong>{removing ? money(base) : price ? money(price) : "S/ —"}</strong></div>
        {price && !removing && <b>−{((base - price) * 100 / base).toFixed(1)}%</b>}
        <div><small>Precio regular</small><strong>{money(base)}</strong></div>
      </div>
      {!review && <>
        <div className="wo-fields">
          <label>Calcular por<select value={mode} onChange={e => { setMode(e.target.value as Mode); setRaw(""); }}>
            <option>Precio final</option><option>Porcentaje</option><option>Rebaja fija</option>
          </select></label>
          <label>{mode === "Porcentaje" ? "Descuento (%)" : mode + " (S/)"}<input autoFocus inputMode="decimal"
            placeholder="0.00" value={raw} onChange={e => setRaw(e.target.value)} /></label>
        </div>
        {raw && !price && <p className="wo-warn" role="alert">El precio final debe ser positivo e inferior a {money(base)}. Usa hasta dos decimales.</p>}
        <div className="wo-fields">
          <label>Inicio<input type="datetime-local" step="1" value={start} onChange={e => setStart(e.target.value)} /></label>
          <label>Fin<input type="datetime-local" step="1" value={end} onChange={e => setEnd(e.target.value)} /></label>
        </div>
        <small>Hora de Lima · Deja el inicio vacío para empezar al guardar y el fin vacío para mantener la oferta sin vencimiento.</small>
        {invalidDates && <p role="alert" className="wo-warn">El fin debe ser posterior al inicio y a la hora actual.</p>}
      </>}
      {review && !removing && <p>Hora de Lima · {start.replace("T", " ") || "Al guardar"} → {end.replace("T", " ") || "Sin vencimiento"}</p>}
      {removing && <p>Se eliminará la oferta de {money(existing!.unitPrice)}. Volverán a aplicarse los precios por cantidad.</p>}
      <table><caption>Impacto por unidad</caption>
        <thead><tr><th>Cantidad</th><th>Regular</th><th>{removing ? "Al retirar" : "Con oferta"}</th><th>Ahorro</th></tr></thead>
        <tbody>{[...item.pricing.tiers].sort((a,b) => a.minimumQuantity - b.minimumQuantity).map(t =>
          <tr key={t.minimumQuantity} className={!removing && price && price > t.unitPrice ? "wo-risk" : ""}>
            <td>{t.minimumQuantity}+</td><td>{money(t.unitPrice)}</td>
            <td>{removing ? money(t.unitPrice) : price ? money(price) : "—"}</td>
            <td>{price && !removing ? money(t.unitPrice - price) : "—"}</td>
          </tr>)}</tbody>
      </table>
      {!removing && (higher.length ? <p className="wo-warn" role="alert">La oferta encarecería {higher.length} escala(s). Usa como máximo {money(Math.min(...item.pricing.tiers.map(t => t.unitPrice)))}.</p>
        : <small>La tienda aplica el mismo precio de oferta a todas las cantidades durante la vigencia.</small>)}
      {review && <p className="wo-warn">Solo CORE TEST. CORE reemplazará la oferta y volverá a crear las escalas con los importes mostrados. Evita ediciones simultáneas. El estado de publicación se conserva.</p>}
      {!editable && <p>Simulación sin guardado. La edición requiere una sesión autorizada en CORE TEST local.</p>}
      {error && <p className="wo-warn" role="alert">{error}</p>}
      <div className="wo-actions">
        {error ? <button onClick={() => refresh("")}>Cerrar y actualizar</button> : <>
          <button disabled={busy} onClick={() => review ? setReview(null) : close()}>{review ? "Volver" : "Cerrar"}</button>
          {editable && !review && existing && <button className="wo-remove" onClick={() => setReview("remove")}>Retirar oferta</button>}
          {editable && (review ? <button className="wo-main" disabled={busy} onClick={confirm}>
            {busy && <LoaderCircle size={15} className="motion-safe:animate-spin" />}{busy ? "Verificando…" : removing ? "Confirmar retiro" : "Guardar en TEST"}
          </button> : <button className="wo-main" disabled={!valid} onClick={() => setReview("save")}>Revisar oferta</button>)}
        </>}
      </div>
    </div>
  </AdminModal>;
}
