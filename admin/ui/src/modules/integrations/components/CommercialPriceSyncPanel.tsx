import { useMemo,useState,useRef } from "react";
import { z } from "zod";
import { compareCommercial,readCommercialSnapshot,commercialReport,buildRecoveryPreview,revalidateRecoveryPreview,type RecoveryPreview,type TriangleSnapshot,readDirectSnapshot,compareDirectPrices,buildDirectPriceDataset,compareDirectMerchandising,buildDirectMerchandisingDataset,directMerchandisingRowSchema,type DirectSnapshot } from "../services/CommercialReconciliationService";

// Shared visual styles for this panel; no changes to sync operations.
const buttonBase = "inline-flex min-h-9 items-center justify-center rounded-md border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400";
const primaryButton = buttonBase + " border-teal-700 bg-teal-700 text-white enabled:hover:bg-teal-800";
const secondaryButton = buttonBase + " border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-50";
const productionButton = buttonBase + " border-emerald-700 bg-emerald-700 text-white enabled:hover:bg-emerald-800";
const fieldClass = "min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-teal-700 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400";
const labelClass = "flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-700";
const tableClass = "w-full border-collapse text-left text-sm [&_th]:sticky [&_th]:top-0 [&_th]:bg-slate-100 [&_th]:px-3 [&_th]:py-2 [&_th]:font-semibold [&_td]:border-b [&_td]:border-slate-200 [&_td]:px-3 [&_td]:py-2 [&_tbody_tr:hover]:bg-slate-50";
const tableFrame = "max-h-96 overflow-auto rounded-md border border-slate-200";
const statusClass = "break-words rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700";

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
  return <section aria-label="Sincronización directa CORE" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
    <h4 className="font-semibold text-slate-900">Sincronización directa CORE TEST → PRODUCCIÓN</h4>
    <p className="text-sm text-slate-600">Precios PEN · Bulk V2 · Sin Google Sheets · Solo altas de precios sin estado productivo previo</p>
    <button type="button" className={primaryButton} disabled={busy} onClick={()=>void inspect()}>Consultar TEST y PRODUCCIÓN</button>
    {message?<p role="status" className={statusClass}>{message}</p>:null}
    {direct?<><p className={statusClass}>{direct.test.catalog.products.length} productos TEST · {direct.production.catalog.products.length} productos PROD · {rows.filter(r=>r.status==="ADD").length} escalas candidatas</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><label className={labelClass}>Buscar código directo <input className={fieldClass} disabled={busy} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <label className={labelClass}>Categoría directa <select className={fieldClass} disabled={busy} value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas</option>{[...new Set(rows.map(r=>r.category).filter(Boolean))].sort().map(v=><option key={v}>{v}</option>)}</select></label>
      <label className={labelClass}>Estado directo <select className={fieldClass} disabled={busy} value={status} onChange={e=>setStatus(e.target.value)}>{["ADD","MATCH","PROTECTED","BLOCKED","PRODUCTION_ONLY",""].map(v=><option key={v} value={v}>{v||"Todos"}</option>)}</select></label></div>
      <label className={labelClass}>Revalidar lote histórico 151/450 <input className={fieldClass + " file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1"} type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void prioritize(f);}}/></label>
      <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} disabled={busy||!visible.some(r=>r.status==="ADD")} onClick={()=>selection([...new Set([...selected,...visible.filter(r=>r.status==="ADD").map(r=>r.key)])])}>Seleccionar escalas elegibles visibles</button>
      <button type="button" className={secondaryButton} disabled={busy} onClick={()=>selection([])}>Limpiar selección directa</button></div>
      <div className={tableFrame}><table className={tableClass}><thead><tr>{["Seleccionar","Código","Categoría","Cantidad","TEST PEN","PROD PEN","Estado"].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>
      {visible.map(r=><tr key={r.key}><td><input type="checkbox" className="accent-teal-700" aria-label={"Seleccionar escala "+r.code+" "+r.quantity} checked={selected.includes(r.key)} disabled={busy||r.status!=="ADD"} onChange={e=>selection(e.target.checked?[...selected,r.key]:selected.filter(k=>k!==r.key))}/></td><td>{r.code}</td><td>{r.category}</td><td>{r.quantity}</td><td>{showPrice(r.test)}</td><td>{showPrice(r.production)}</td><td>{r.status} {r.reason}</td></tr>)}
      </tbody></table></div>
      <p className={statusClass}>Selección: {new Set(chosen.map(r=>r.productId)).size} productos / {chosen.length} escalas</p>
      <button type="button" className={primaryButton} disabled={busy||!selected.length} onClick={()=>void preview()}>Validar lote en CORE</button>
    </>:null}
    {plan?<div className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50/40 p-3"><p className="break-words text-sm text-slate-700">ChangeSet: {plan.changeSetId} · {plan.summary.products} productos / {plan.summary.scales} escalas · Vigente hasta {new Date(plan.expiresAt).toLocaleTimeString()}</p>
      <div className={tableFrame}><table className={tableClass}><thead><tr><th>Código</th><th>Cantidad</th><th>Nuevo precio PEN</th></tr></thead><tbody>{plan.rows.map(r=><tr key={r.key}><td>{r.code}</td><td>{r.quantity}</td><td>{showPrice(r.test)}</td></tr>)}</tbody></table></div>
      <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1 accent-teal-700" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo exclusivamente las escalas mostradas para CORE PRODUCCIÓN.</label>
    </div>:null}
    <div className="border-t border-slate-200 pt-3"><button type="button" className={productionButton} disabled={busy||!plan||!confirmed||Date.parse(plan.expiresAt)<=Date.now()} onClick={()=>void apply()}>Aplicar lote directo a PRODUCCIÓN</button></div>
    {receipt?<p role="status" className={statusClass}>Verificado: {receipt.summary.products} productos / {receipt.summary.scales} escalas. Aplicación {receipt.receipt.applicationId}</p>:null}
  </section>;
}

const merchandisingSummary=z.object({products:z.number().int().positive(),fields:z.number().int().positive()});
const merchandisingPreview=directPreviewSchema.omit({rows:true,summary:true}).extend({rows:z.array(directMerchandisingRowSchema),summary:merchandisingSummary});
const merchandisingReceipt=directReceiptSchema.omit({summary:true}).extend({summary:merchandisingSummary});
function DirectMerchandisingControls(){
  const [snapshot,setSnapshot]=useState<DirectSnapshot|null>(null),[selected,setSelected]=useState<string[]>([]);
  const [query,setQuery]=useState(""),[field,setField]=useState(""),[filter,setFilter]=useState("UPDATE");
  const [plan,setPlan]=useState<z.infer<typeof merchandisingPreview>|null>(null),[confirmed,setConfirmed]=useState(false);
  const [receipt,setReceipt]=useState<z.infer<typeof merchandisingReceipt>|null>(null);
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const rows=useMemo(()=>snapshot?compareDirectMerchandising(snapshot):[],[snapshot]);
  const visible=rows.filter(r=>(!field||r.field===field)&&(!filter||r.status===filter)&&r.code.toLowerCase().includes(query.trim().toLowerCase()));
  const label=(v:string)=>v==="PRIORITY"?"Prioridad":"Badges manuales";
  const show=(v:number|string[]|null)=>v===null?"Sin registro":Array.isArray(v)?v.join(", ")||"Sin badges":String(v);
  function invalidate(){setPlan(null);setConfirmed(false);setReceipt(null);}
  function select(keys:string[]){setSelected(keys);invalidate();setMessage("");}
  async function run(fn:()=>Promise<void>){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setMessage("");
    try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"MERCHANDISING_OPERATION_FAILED");}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function inspect(){await run(async()=>{setSnapshot(null);select([]);setSnapshot(await readDirectSnapshot());});}
  async function preview(){await run(async()=>{
    invalidate();
    if(!snapshot)throw Error("DIRECT_SNAPSHOT_REQUIRED");
    const expected=buildDirectMerchandisingDataset(snapshot,selected);
    const result=merchandisingPreview.parse(await directPost("preview",{domain:"MERCHANDISING",selection:selected}));
    if(result.rows.some(r=>r.status!=="UPDATE")||JSON.stringify(result.rows)!==JSON.stringify(expected.rows)||JSON.stringify(result.summary)!==JSON.stringify(expected.summary)||Date.parse(result.expiresAt)<=Date.now())throw Error("MERCHANDISING_PREVIEW_MISMATCH");
    setPlan(result);setMessage("CORE validó prioridad y badges. Revise exclusivamente los campos seleccionados.");
  });}
  async function apply(){
    if(!plan||!confirmed||Date.parse(plan.expiresAt)<=Date.now())return;
    const pending=plan;
    await run(async()=>{
      invalidate();setSnapshot(null);setSelected([]);
      try{
        const result=merchandisingReceipt.parse(await directPost("apply",{planId:pending.planId,confirmed:true}));
        if(result.receipt.changeSetId!==pending.changeSetId||result.receipt.appliedUnits!==pending.summary.products||JSON.stringify(result.summary)!==JSON.stringify(pending.summary))throw Error("MERCHANDISING_RECEIPT_MISMATCH");
        setReceipt(result);setMessage("Aplicación y lectura posterior verificadas. Precios preservados.");
      }catch(e){throw Error("Aplicación no confirmada. Consulte ambos ambientes antes de repetir. "+(e instanceof Error?e.message:""));}
    });
  }
  return <section aria-label="Sincronización prioridad y badges" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
    <h4 className="font-semibold text-slate-900">Prioridad y badges · TEST → PRODUCCIÓN</h4>
    <p className="text-sm text-slate-600">Insignias manuales homologadas por código, no calculadas. Si no existe una unidad de merchandising, seleccione ambos campos. Los precios y las demás secciones no se modifican.</p>
    <button type="button" className={primaryButton} disabled={busy} onClick={()=>void inspect()}>Consultar prioridad y badges</button>
    {message?<p role="status" className={statusClass}>{message}</p>:null}
    {snapshot?<><p className={statusClass}>{rows.filter(r=>r.field==="PRIORITY"&&r.status==="UPDATE").length} prioridades candidatas · {rows.filter(r=>r.field==="BADGE"&&r.status==="UPDATE").length} badges candidatos · {rows.filter(r=>r.status==="BLOCKED").length} campos bloqueados</p>
      <div className="grid gap-3 sm:grid-cols-3"><label className={labelClass}>Código <input className={fieldClass} value={query} disabled={busy} onChange={e=>setQuery(e.target.value)}/></label>
      <label className={labelClass}>Campo <select className={fieldClass} value={field} disabled={busy} onChange={e=>setField(e.target.value)}><option value="">Todos</option><option value="PRIORITY">Prioridad</option><option value="BADGE">Badges manuales</option></select></label>
      <label className={labelClass}>Estado <select className={fieldClass} value={filter} disabled={busy} onChange={e=>setFilter(e.target.value)}>{["UPDATE","MATCH","BLOCKED",""].map(v=><option key={v} value={v}>{v||"Todos"}</option>)}</select></label></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} disabled={busy||!visible.some(r=>r.status==="UPDATE")} onClick={()=>select([...new Set([...selected,...visible.filter(r=>r.status==="UPDATE").map(r=>r.key)])])}>Seleccionar campos elegibles visibles</button><button type="button" className={secondaryButton} disabled={busy} onClick={()=>select([])}>Limpiar selección comercial</button></div>
      <div className={tableFrame}><table className={tableClass}><thead><tr>{["Seleccionar","Código","Campo","TEST","PRODUCCIÓN","Estado"].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.key}><td><input type="checkbox" aria-label={"Seleccionar "+r.code+" "+label(r.field)} checked={selected.includes(r.key)} disabled={busy||r.status!=="UPDATE"} onChange={e=>select(e.target.checked?[...selected,r.key]:selected.filter(k=>k!==r.key))}/></td><td>{r.code}</td><td>{label(r.field)}</td><td>{show(r.test)}</td><td>{show(r.production)}</td><td>{r.status} {r.reason}</td></tr>)}</tbody></table></div>
      <p className={statusClass}>Selección: {selected.length} campos de merchandising</p>
      <button type="button" className={primaryButton} disabled={busy||!selected.length} onClick={()=>void preview()}>Validar prioridad y badges en CORE</button>
    </>:null}
    {plan?<div className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50/40 p-3"><p className="break-words text-sm">ChangeSet: {plan.changeSetId} · {plan.summary.products} productos / {plan.summary.fields} campos · Vigente hasta {new Date(plan.expiresAt).toLocaleTimeString()}</p>
      <div className={tableFrame}><table className={tableClass}><thead><tr><th>Código</th><th>Campo</th><th>Actual PROD</th><th>Nuevo valor</th></tr></thead><tbody>{plan.rows.map(r=><tr key={r.key}><td>{r.code}</td><td>{label(r.field)}</td><td>{show(r.production)}</td><td>{show(r.test)}</td></tr>)}</tbody></table></div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo exclusivamente los campos de merchandising mostrados, incluyendo cambios o retiro de insignias manuales.</label>
    </div>:null}
    <button type="button" className={productionButton} disabled={busy||!plan||!confirmed||Date.parse(plan.expiresAt)<=Date.now()} onClick={()=>void apply()}>Aplicar prioridad y badges a PRODUCCIÓN</button>
    {receipt?<p role="status" className={statusClass}>Verificado: {receipt.summary.products} productos / {receipt.summary.fields} campos. Aplicación {receipt.receipt.applicationId}</p>:null}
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
  return <section aria-label="Sincronización comercial" className="mt-5 space-y-4 border-t border-slate-200 pt-4">
    <h3 className="font-semibold">Sincronización comercial</h3><DirectCommercialControls/><DirectMerchandisingControls/><h4 className="border-t border-slate-200 pt-4 font-semibold">Revisión histórica (solo lectura)</h4><p className="text-sm text-slate-600">READ_ONLY · DENY_ONLY · Catálogo Maestro original · TEST · PRODUCCIÓN</p>
    <button type="button" className={secondaryButton} disabled={busy} onClick={()=>void inspect()}>{busy?"Consultando…":"Consultar las tres fuentes"}</button>
    {error?<p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>:null}
    {snapshot?<><p role="status" className={statusClass}>{snapshot.sheet.tabs.length} pestañas · {snapshot.test.products.length} productos TEST · {snapshot.production.products.length} productos PROD · {rows.length} registros de revisión</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><label className={labelClass}>Dominio <select className={fieldClass} value={domain} onChange={e=>setDomain(e.target.value)}><option value="">Todos</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label className={labelClass}>Buscar código <input className={fieldClass} value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label className={labelClass}>Categoría <select className={fieldClass} value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas</option>{[...new Set(rows.map(r=>r.category).filter(Boolean))].sort().map(v=><option key={v}>{v}</option>)}</select></label>
    <label className={labelClass}>Estado <select className={fieldClass} value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos</option>{[...new Set(rows.map(r=>r.status))].sort().map(v=><option key={v}>{v}</option>)}</select></label></div>
    <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} onClick={()=>select([...new Set([...selected,...visible.map(r=>r.key)])])}>Seleccionar visibles para revisión</button> <button type="button" className={secondaryButton} onClick={()=>select([])}>Limpiar selección</button></div>
    <div className={tableFrame}><table className={tableClass}><thead><tr>{["Revisión","Código","Dominio / campo","Sheet","TEST","PROD","Estado"].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.key}><td><input type="checkbox" className="accent-teal-700" aria-label={"Revisar "+r.code+" "+r.domain+" "+r.field} checked={selected.includes(r.key)} onChange={e=>select(e.target.checked?[...selected,r.key]:selected.filter(k=>k!==r.key))}/></td><td>{r.code}</td><td>{labels[r.domain]} / {r.field}</td>{[r.sheet,r.test,r.production].map((v,i)=><td key={i}>{v.state==="PRESENT"?JSON.stringify(v.value):v.state}</td>)}<td>{r.status} {r.reasons.join(", ")}</td></tr>)}</tbody></table></div>
    <button type="button" className={secondaryButton} disabled={!selected.length} onClick={()=>setPreview(JSON.stringify(commercialReport(snapshot,selected),null,2))}>Generar vista previa de revisión ({selected.length})</button>
    {preview?<label>Reporte JSON de solo lectura<textarea readOnly rows={12} value={preview} className={fieldClass + " block w-full font-mono"}/></label>:null}</>:null}
    <section aria-label="Recuperación productiva" className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <h4 className="font-semibold">Recuperación productiva — previsualización READ_ONLY</h4>
      <button type="button" className={secondaryButton} disabled={!snapshot||busy} onClick={()=>void generateRecovery()}>Generar lote de recuperación</button>
      {recoveryState?<p role="status" className={statusClass}>{recoveryState}</p>:null}
      {recovery?<><p>Productos: {recovery.summary.products} · Escalas: {recovery.summary.scales} · Unitarias: {recovery.summary.unitScales} · Mayoristas: {recovery.summary.wholesaleScales}</p>
      <p>Productos con precios: {recovery.simulation.currentPricedProducts} → {recovery.simulation.projectedPricedProducts} de {recovery.simulation.totalProducts} · Escalas: {recovery.simulation.currentTiers} → {recovery.simulation.projectedTiers}</p>
      <p className="break-all">SHA-256: {recovery.integrity.fingerprint}</p>
      <details className="space-y-2"><summary className="cursor-pointer text-sm font-medium text-slate-700">Exclusiones ({recovery.exclusions.length})</summary><div className={tableFrame}><table className={tableClass}><thead><tr><th>Código</th><th>Campo</th><th>Motivo</th></tr></thead><tbody>{recovery.exclusions.map((e,i)=><tr key={i}><td>{e.code}</td><td>{e.field}</td><td>{e.reasons.join(", ")}</td></tr>)}</tbody></table></div></details>
      <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} disabled={busy} onClick={()=>void verifyRecovery()}>Revalidar fuentes</button>
      <button type="button" className={secondaryButton} disabled={busy} onClick={downloadRecovery}>Descargar JSON de previsualización</button></div></>:null}
    </section>
    <button type="button" className={productionButton} disabled>Aplicar precios a PRODUCCIÓN</button>
  </section>;
}
