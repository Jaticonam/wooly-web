import { useEffect, useRef, useState } from "react";
import AdminModal from "../admin/components/AdminModal/AdminModal";
import { baseOf, lima, money, type Item, type Mode } from "./offers";
import { applyOffers, operations, planOffers, type Result, type Rule } from "./bulkOffers";

interface Props {
  items: Item[];
  campaignName?: string;
  brand: string;
  editable: boolean;
  close: () => void;
  refresh: () => void;
}

export default function BulkOffersDialog({ items, brand, editable, close, refresh, campaignName }: Props) {
  const [rule, setRule] = useState<Rule>({ operation: "Crear", mode: "Porcentaje", raw: "", start: "", end: "" });
  const [review, setReview] = useState<ReturnType<typeof planOffers> | null>(null);
  const [progress, setProgress] = useState<{ completed: number; item: Item } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [stopping, setStopping] = useState(false);
  const [ack, setAck] = useState(false);
  const lock = useRef(false);
  const permitted = useRef(false);
  const stop = useRef(false);
  useEffect(() => {
    permitted.current = editable;
    return () => { permitted.current = false; };
  }, [brand, editable]);

  const plan = review ?? planOffers(items, rule);
  const total = plan.eligible.length;
  const removing = rule.operation === "Retirar";
  const ready = removing || !!rule.raw.trim();
  const patch = (values: Partial<Rule>) => setRule(prev => ({ ...prev, ...values }));
  function exit() {
    if (lock.current) return;
    if (result) refresh();
    else close();
  }
  async function run() {
    if (!review || !total || lock.current || result || !ack || !permitted.current) return;
    lock.current = true;
    const outcome = await applyOffers(brand, review.eligible, () => permitted.current,
      () => stop.current, (completed, item) => setProgress({ completed, item }));
    setResult(outcome);
    setProgress(null);
    lock.current = false;
  }
  return <AdminModal open size="drawer-wide" title={result ? "Resultado del lote" : review ? "Confirmar ofertas" : "Ofertas masivas"} onClose={exit}>
    <div className="wo wo-bulk">
      {campaignName && <small>Campaña · <strong>{campaignName}</strong> · La oferta se aplica a los productos seleccionados y tiene vigencia propia.</small>}
      {progress ? <>
        <div role="status">
          <strong>{progress.completed} de {total} confirmadas · {progress.item.code} {progress.item.name}</strong>
          <progress max={total} value={progress.completed} aria-label="Ofertas verificadas" />
          <p>{stopping ? "Se detendrá al terminar este producto." : "Verificando en CORE TEST. Mantén esta pestaña abierta."}</p>
        </div>
        <button disabled={stopping} onClick={() => { stop.current = true; setStopping(true); }}>Detener después de este producto</button>
      </> : result ? <>
        <p role="status" className={result.stopped ? "wo-warn" : "wo-good"}>
          {result.stopped ? "Proceso detenido." : "Proceso completado."} {result.confirmed} de {total} operaciones verificadas en TEST.
          {result.failure && <> Sin confirmar · {result.failure}. Verifica el producto antes de reintentar.</>}
        </p>
        <p>{total - result.confirmed - Number(!!result.failure)} sin procesar · {items.length - total} excluidas</p>
        <div className="wo-scroll">{plan.eligible.map(({ item }, i) => <div key={item.id}>
          <span>{item.code} · {item.name}</span>
          <b>{i < result.confirmed ? "Confirmada" : result.failure && i === result.confirmed ? "Sin confirmar" : "Sin procesar"}</b>
        </div>)}</div>
        <button className="wo-main" onClick={exit}>Cerrar y actualizar</button>
      </> : <>
        {!review && <>
          <div className="wo-ops">{operations.map(operation => <button key={operation} aria-pressed={rule.operation === operation}
            onClick={() => patch({ operation })}>{operation}</button>)}</div>
          <small>{rule.operation === "Crear" ? "Solo productos sin oferta. Se respetan las ofertas existentes." :
            removing ? "Se eliminarán las ofertas seleccionadas y se conservarán los precios por cantidad." :
            "Reemplaza precio y vigencia de ofertas existentes, incluidas las programadas y vencidas."}</small>
          {!removing && <>
            <div className="wo-fields">
              <label>Calcular por<select value={rule.mode} onChange={e => patch({ mode: e.target.value as Mode, raw: "" })}>
                <option>Porcentaje</option><option>Rebaja fija</option><option>Precio final</option>
              </select></label>
              <label>{rule.mode === "Porcentaje" ? "Descuento (%)" : rule.mode + " (S/)"}<input value={rule.raw} placeholder="0.00"
                inputMode="decimal" onChange={e => patch({ raw: e.target.value })} /></label>
            </div>
            <div className="wo-fields">
              <label>Inicio<input type="datetime-local" value={rule.start} onChange={e => patch({ start: e.target.value })} /></label>
              <label>Fin<input type="datetime-local" value={rule.end} onChange={e => patch({ end: e.target.value })} /></label>
            </div>
            <small>Hora de Lima · Sin inicio se aplica al guardar. Sin fin queda sin vencimiento.</small>
            {plan.invalidDates && <p className="wo-warn" role="alert">El fin debe ser posterior al inicio y a la hora actual.</p>}
          </>}
        </>}
        {review && <strong>{rule.operation} · {total} ofertas {removing ? "" :
          `· ${rule.mode} ${rule.raw} ${rule.mode === "Porcentaje" ? "%" : "PEN"} · ${rule.start.replace("T"," ") || "Al guardar"} → ${rule.end.replace("T"," ") || "Sin vencimiento"} (Lima)`}</strong>}
        <p className="wo-summary" role="status">{items.length} seleccionados {ready && `· ${total} elegibles · ${items.length - total} excluidos`}</p>
        <div className="wo-scroll">
          {plan.rows.map(({item, reason, offer}) => <div key={item.id}>
            <span><strong>{item.code} · {item.name}</strong>
              <small>{item.status === "DRAFT" ? "Borrador" : item.status === "PUBLISHED" ? "Publicado" : item.status}
                {item.pricing.currency === "PEN" && baseOf(item) > 0 && " · Regular " + money(baseOf(item))}
                {item.offer && " · Oferta " + money(item.offer.unitPrice)}
                {item.offer?.startsAt && " · Desde " + lima(item.offer.startsAt).replace("T"," ")}
                {item.offer?.endsAt && " · Hasta " + lima(item.offer.endsAt).replace("T"," ")}</small>
            </span>
            <b className={ready && reason ? "wo-risk" : ""}>{!ready ? "—" : reason || (offer ? money(offer.unitPrice) : "Retirar")}</b>
          </div>)}
        </div>
        {!editable && <small>Solo simulación. El guardado requiere permisos de edición en CORE TEST local.</small>}
        {review && <>
          <p className="wo-warn">CORE TEST recreará las escalas con sus importes actuales. Evita ediciones simultáneas. Si una operación falla, el lote se detiene y los cambios anteriores se conservan. No se publica ningún producto.</p>
          <label className="wo-ack"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} />
            Confirmo la operación sobre {total} productos en TEST.</label>
        </>}
        <div className="wo-actions">
          <button onClick={() => { if (!review) return exit(); setAck(false); setReview(null); }}>{review ? "Volver" : "Cerrar"}</button>
          {editable && (review ? <button className="wo-main" disabled={!ack} onClick={run}>{rule.operation} {total} en TEST</button> :
            <button className="wo-main" disabled={!ready || !total} onClick={() => setReview(plan)}>Revisar lote</button>)}
        </div>
      </>}
    </div>
  </AdminModal>;
}
