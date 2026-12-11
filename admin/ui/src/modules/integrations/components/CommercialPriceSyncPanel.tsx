import { useMemo,useState,useRef } from "react";
import { z } from "zod";
import { compareCommercial,readCommercialSnapshot,commercialReport,buildRecoveryPreview,revalidateRecoveryPreview,type RecoveryPreview,type TriangleSnapshot,readDirectSnapshot,compareDirectPrices,buildDirectPriceDataset,type DirectSnapshot,type DirectPriceRow } from "../services/CommercialReconciliationService";

const directPreviewSchema=z.object({success:z.literal(true),writeAuthorized:z.literal(true),planId:z.string().uuid(),changeSetId:z.string().uuid(),expiresAt:z.string().datetime(),rows:z.array(z.object({key:z.string(),code:z.string(),productId:z.string().uuid(),category:z.string(),quantity:z.number().int().positive(),test:z.number(),production:z.null(),status:z.literal("ADD"),reason:z.string()})),summary:z.object({products:z.number().int().positive(),scales:z.number().int().positive()})});
const directReceiptSchema=z.object({success:z.literal(true),verified:z.literal(true),receipt:z.object({applicationId:z.string().uuid(),changeSetId:z.string().uuid(),appliedUnits:z.number().int().nonnegative()}),summary:z.object({products:z.number().int().positive(),scales:z.number().int().positive()})});
const historySchema=z.object({contract:z.literal("wooly-price-recovery.preview.v1"),destination:z.object({brandId:z.literal("0bf6aa4e-0c5b-4010-8f7c-f8f0df477c5f"),priceList:z.literal("WOOLY-DEFAULT"),currency:z.literal("PEN")}),items:z.array(z.object({code:z.string(),productId:z.string().uuid(),minimumQuantity:z.number().int().positive(),unitPriceMinor:z.number().int().positive()})).length(450)});
async function directPost(path:string,body:unknown){
  const response=await fetch("/wooly-core-sync/direct/"+path,{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"X-Wooly-Sync":"1",Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});
  if(!response.ok){const error=await response.json().catch(()=>null);throw Error(typeof error?.code==="string"?error.code:"DIRECT_HTTP_"+response.status);}
  return response.json();
}
function DirectCommercialControls(){
  const [direct,setDirect]=useState<DirectSnapshot|null>(null);
  const [selected,setSelected]=useState<string[]>([]);
  const [query,setQuery]=useState("");
  const [category,setCategory]=useState("");
  const [status,setStatus]=useState("ADD");
  const [plan,setPlan]=useState<z.infer<typeof directPreviewSchema>|null>(null);
  const [receipt,setReceipt]=useState<z.infer<typeof directReceiptSchema>|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const inFlight=useRef(false);
  const rows=useMemo(()=>direct?compareDirectPrices(direct):[],[direct]);
  const visible=rows.filter(r=>(!status||r.status===status)&&(!category||r.category===category)&&r.code.toLowerCase().includes(query.trim().toLowerCase()));
  function invalidate(){setPlan(null);setConfirmed(false);setReceipt(null);}
  function selection(keys:string[]){setSelected(keys);invalidate();setMessage("");}
  async function run(operation:()=>Promise<void>){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setMessage("");
    try{await operation();}catch(e){setMessage(e instanceof Error?e.message:"DIRECT_OPERATION_FAILED");}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function inspect(){
    await run(async()=>{setDirect(null);selection([]);setDirect(await readDirectSnapshot());});
  }
  async function prioritize(file:File){
    await run(async()=>{
      invalidate();setSelected([]);
      if(!direct||file.size>2*1024*1024)throw Error("DIRECT_HISTORY_INVALID");
      const raw=JSON.parse(await file.text());
      const historical=historySchema.parse(raw);
      if(new Set(historical.items.map(x=>x.productId)).size!==151)throw Error("DIRECT_HISTORY_PRODUCT_COUNT");
      const match=historical.items.map(x=>rows.find(r=>r.code===x.code&&r.productId===x.productId&&r.quantity===x.minimumQuantity&&r.status==="ADD"&&r.test!==null&&Math.round(r.test*100)===x.unitPriceMinor));
      if(match.some(r=>!r)||new Set(match.map(r=>r?.key)).size!==450)throw Error("DIRECT_HISTORY_STALE_OR_EXCLUDED");
      const keys=match.map(r=>r!.key);buildDirectPriceDataset(direct,keys);setSelected(keys);setMessage("Lote histórico revalidado localmente: 151 productos / 450 escalas. Pendiente validación CORE.");
    });
  }
  async function preview(){
    await run(async()=>{
      invalidate();
      if(!direct)throw Error("DIRECT_SNAPSHOT_REQUIRED");
      buildDirectPriceDataset(direct,selected);
      const result=directPreviewSchema.parse(await directPost("preview",{selection:selected}));
      if(result.rows.length!==selected.length||new Set(result.rows.map(r=>r.key)).size!==selected.length||result.rows.some(r=>!selected.includes(r.key))||result.summary.scales!==selected.length||result.summary.products!==new Set(result.rows.map(r=>r.productId)).size||Date.parse(result.expiresAt)<=Date.now())throw Error("DIRECT_PREVIEW_MISMATCH");
      setPlan(result);setMessage("CORE validó el ChangeSet. Revise los valores y confirme.");
    });
  }
  async function apply(){
    if(!plan||!confirmed||Date.parse(plan.expiresAt)<=Date.now())return;
    const pending=plan;
    await run(async()=>{
      invalidate();setDirect(null);setSelected([]);
      try{
        const result=directReceiptSchema.parse(await directPost("apply",{planId:pending.planId,confirmed:true}));
        if(result.receipt.changeSetId!==pending.changeSetId||result.summary.products!==pending.summary.products||result.summary.scales!==pending.summary.scales||result.receipt.appliedUnits!==pending.summary.products)throw Error("DIRECT_RECEIPT_MISMATCH");
        setReceipt(result);setMessage("Aplicación y lectura posterior verificadas por CORE.");
      }catch(e){throw Error("Aplicación no confirmada. Consulte los ambientes antes de repetir. "+(e instanceof Error?e.message:""));}
    });
  }
  const showPrice=(v:number|null)=>v===null?"Sin escala":v.toFixed(2);
  const chosen=rows.filter(r=>selected.includes(r.key));
  return <section aria-label="Sincronización directa CORE" className="space-y-3 rounded border border-slate-200 p-3">
    <h4 className="font-semibold">Sincronización directa CORE TEST → PRODUCCIÓN</h4>
    <p>Precios PEN · Bulk V2 · Sin Google Sheets · Solo altas de precios sin estado productivo previo</p>
    <button type="button" disabled={busy} onClick={()=>void inspect()}>Consultar TEST y PRODUCCIÓN</button>
    {message?<p role="status">{message}</p>:null}
    {direct?<><p>{direct.test.catalog.products.length} productos TEST · {direct.production.catalog.products.length} productos PROD · {rows.filter(r=>r.status==="ADD").length} escalas candidatas</p>
      <label>Buscar código directo <input disabled={busy} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <label>Categoría directa <select disabled={busy} value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas</option>{[...new Set(rows.map(r=>r.category).filter(Boolean))].sort().map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Estado directo <select disabled={busy} value={status} onChange={e=>setStatus(e.target.value)}>{["ADD","MATCH","PROTECTED","BLOCKED","PRODUCTION_ONLY",""].map(v=><option key={v} value={v}>{v||"Todos"}</option>)}</select></label>
      <label className="block">Revalidar lote histórico 151/450 <input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void prioritize(f);}}/></label>
      <button type="button" disabled={busy||!visible.some(r=>r.status==="ADD")} onClick={()=>selection([...new Set([...selected,...visible.filter(r=>r.status==="ADD").map(r=>r.key)])])}>Seleccionar escalas elegibles visibles</button>
      <button type="button" disabled={busy} onClick={()=>selection([])}>Limpiar selección directa</button>
      <div className="overflow-auto"><table><thead><tr>{["Seleccionar","Código","Categoría","Cantidad","TEST PEN","PROD PEN","Estado"].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>
      {visible.map(r=><tr key={r.key}><td><input type="checkbox" aria-label={"Seleccionar escala "+r.code+" "+r.quantity} checked={selected.includes(r.key)} disabled={busy||r.status!=="ADD"} onChange={e=>selection(e.target.checked?[...selected,r.key]:selected.filter(k=>k!==r.key))}/></td><td>{r.code}</td><td>{r.category}</td><td>{r.quantity}</td><td>{showPrice(r.test)}</td><td>{showPrice(r.production)}</td><td>{r.status} {r.reason}</td></tr>)}
      </tbody></table></div>
      <p>Selección: {new Set(chosen.map(r=>r.productId)).size} productos / {chosen.length} escalas</p>
      <button type="button" disabled={busy||!selected.length} onClick={()=>void preview()}>Validar lote en CORE</button>
    </>:null}
    {plan?<div className="space-y-2 border-t pt-3"><p>ChangeSet: {plan.changeSetId} · {plan.summary.products} productos / {plan.summary.scales} escalas · Vigente hasta {new Date(plan.expiresAt).toLocaleTimeString()}</p>
      <div className="overflow-auto"><table><thead><tr><th>Código</th><th>Cantidad</th><th>Nuevo precio PEN</th></tr></thead><tbody>{plan.rows.map(r=><tr key={r.key}><td>{r.code}</td><td>{r.quantity}</td><td>{showPrice(r.test)}</td></tr>)}</tbody></table></div>
      <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo exclusivamente las escalas mostradas para CORE PRODUCCIÓN.</label>
    </div>:null}
    <button type="button" disabled={busy||!plan||!confirmed||Date.parse(plan.expiresAt)<=Date.now()} onClick={()=>void apply()}>Aplicar lote directo a PRODUCCIÓN</button>
    {receipt?<p role="status">Verificado: {receipt.summary.products} productos / {receipt.summary.scales} escalas. Aplicación {receipt.receipt.applicationId}</p>:null}
  </section>;
}

const labels={PRICE:"Precios",PRODUCT:"Productos",CATEGORY:"Categorías",OFFER:"Ofertas",INVENTORY:"Inventario",PRIORITY:"Prioridades",BADGE:"Insignias"};
export default function CommercialPriceSyncPanel(){
  const [snapshot,setSnapshot]=useState<TriangleSnapshot|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [query,setQuery]=useState(""),[category,setCategory]=useState(""),[status,setStatus]=useState(""),[domain,setDomain]=useState("PRICE");
  const [selected,setSelected]=useState<string[]>([]),[preview,setPreview]=useState("");
  const [recovery,setRecovery]=useState<RecoveryPreview|null>(null);
  const [recoveryState,setRecoveryState]=useState("");
  const rows=useMemo(()=>snapshot?compareCommercial(snapshot):[],[snapshot]);
  const visible=rows.filter(r=>(!domain||r.domain===domain)&&(!category||r.category===category)&&(!status||r.status===status)&&r.code.toLowerCase().includes(query.trim().toLowerCase()));
  async function inspect(){if(busy)return;setBusy(true);setSnapshot(null);setRecovery(null);setRecoveryState("");setSelected([]);setPreview("");setError("");try{setSnapshot(await readCommercialSnapshot());}catch{setError("Lectura comercial no verificada. Conecta ambos ambientes y revisa la disponibilidad del Catálogo Maestro original.");}finally{setBusy(false);}}
  async function generateRecovery(){
    if(!snapshot||busy)return;
    setBusy(true);setRecovery(null);setRecoveryState("");
    try{setRecovery(await buildRecoveryPreview(snapshot));setRecoveryState("Previsualización generada; revalidación pendiente.");}
    catch{setRecoveryState("Previsualización bloqueada.");}finally{setBusy(false);}
  }
  async function verifyRecovery(){
    if(!recovery||busy)return;
    setBusy(true);setRecoveryState("");
    try{const fresh=await readCommercialSnapshot();if(await revalidateRecoveryPreview(recovery,fresh)){setRecoveryState("Fuentes revalidadas; lote sin cambios.");}else{setRecovery(null);setSnapshot(fresh);setRecoveryState("Lote invalidado: fuentes cambiaron. Genera una nueva previsualización.");}}
    catch{setRecovery(null);setRecoveryState("Revalidación fallida; lote invalidado.");}finally{setBusy(false);}
  }
  function downloadRecovery(){
    if(!recovery||busy)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(recovery,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="WOOLY-PRICE-RECOVERY-02D-PREVIEW.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function select(keys:string[]){setSelected(keys);setPreview("");}
  return <section aria-label="Sincronización comercial" className="mt-5 space-y-3 border-t border-slate-200 pt-4">
    <h3 className="font-semibold">Sincronización comercial</h3><DirectCommercialControls/><h4 className="font-semibold">Revisión histórica (solo lectura)</h4><p>READ_ONLY · DENY_ONLY · Catálogo Maestro original · TEST · PRODUCCIÓN</p>
    <button type="button" disabled={busy} onClick={()=>void inspect()}>{busy?"Consultando…":"Consultar las tres fuentes"}</button>
    {error?<p role="alert">{error}</p>:null}
    {snapshot?<><p role="status">{snapshot.sheet.tabs.length} pestañas · {snapshot.test.products.length} productos TEST · {snapshot.production.products.length} productos PROD · {rows.length} registros de revisión</p>
    <label>Dominio <select value={domain} onChange={e=>setDomain(e.target.value)}><option value="">Todos</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label>Buscar código <input value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label>Categoría <select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas</option>{[...new Set(rows.map(r=>r.category).filter(Boolean))].sort().map(v=><option key={v}>{v}</option>)}</select></label>
    <label>Estado <select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos</option>{[...new Set(rows.map(r=>r.status))].sort().map(v=><option key={v}>{v}</option>)}</select></label>
    <button type="button" onClick={()=>select([...new Set([...selected,...visible.map(r=>r.key)])])}>Seleccionar visibles para revisión</button> <button type="button" onClick={()=>select([])}>Limpiar selección</button>
    <div className="overflow-auto"><table><thead><tr>{["Revisión","Código","Dominio / campo","Sheet","TEST","PROD","Estado"].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.key}><td><input type="checkbox" aria-label={"Revisar "+r.code+" "+r.domain+" "+r.field} checked={selected.includes(r.key)} onChange={e=>select(e.target.checked?[...selected,r.key]:selected.filter(k=>k!==r.key))}/></td><td>{r.code}</td><td>{labels[r.domain]} / {r.field}</td>{[r.sheet,r.test,r.production].map((v,i)=><td key={i}>{v.state==="PRESENT"?JSON.stringify(v.value):v.state}</td>)}<td>{r.status} {r.reasons.join(", ")}</td></tr>)}</tbody></table></div>
    <button type="button" disabled={!selected.length} onClick={()=>setPreview(JSON.stringify(commercialReport(snapshot,selected),null,2))}>Generar vista previa de revisión ({selected.length})</button>
    {preview?<label>Reporte JSON de solo lectura<textarea readOnly rows={12} value={preview} className="block w-full"/></label>:null}</>:null}
    <section aria-label="Recuperación productiva" className="space-y-2 border-t pt-4">
      <h4 className="font-semibold">Recuperación productiva — previsualización READ_ONLY</h4>
      <button type="button" disabled={!snapshot||busy} onClick={()=>void generateRecovery()}>Generar lote de recuperación</button>
      {recoveryState?<p role="status">{recoveryState}</p>:null}
      {recovery?<><p>Productos: {recovery.summary.products} · Escalas: {recovery.summary.scales} · Unitarias: {recovery.summary.unitScales} · Mayoristas: {recovery.summary.wholesaleScales}</p>
      <p>Productos con precios: {recovery.simulation.currentPricedProducts} → {recovery.simulation.projectedPricedProducts} de {recovery.simulation.totalProducts} · Escalas: {recovery.simulation.currentTiers} → {recovery.simulation.projectedTiers}</p>
      <p className="break-all">SHA-256: {recovery.integrity.fingerprint}</p>
      <details><summary>Exclusiones ({recovery.exclusions.length})</summary><table><thead><tr><th>Código</th><th>Campo</th><th>Motivo</th></tr></thead><tbody>{recovery.exclusions.map((e,i)=><tr key={i}><td>{e.code}</td><td>{e.field}</td><td>{e.reasons.join(", ")}</td></tr>)}</tbody></table></details>
      <button type="button" disabled={busy} onClick={()=>void verifyRecovery()}>Revalidar fuentes</button>
      <button type="button" disabled={busy} onClick={downloadRecovery}>Descargar JSON de previsualización</button></>:null}
    </section>
    <button type="button" disabled>Aplicar precios a PRODUCCIÓN</button>
  </section>;
}
