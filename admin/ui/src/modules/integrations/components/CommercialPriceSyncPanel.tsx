import { useMemo,useState,useRef } from "react";
import { z } from "zod";
import { readDirectSnapshot,compareDirectCommercial,buildDirectCommercialDataset,buildDirectCreationPlan,isDirectCommercialEligible,directCommercialRowSchema,type DirectSnapshot,type DirectCommercialField,type DirectCommercialRow } from "../services/CommercialReconciliationService";

const buttonBase = "inline-flex min-h-9 items-center justify-center rounded-md border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400";
const primaryButton = buttonBase + " border-teal-700 bg-teal-700 text-white enabled:hover:bg-teal-800";
const secondaryButton = buttonBase + " border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-50";
const productionButton = buttonBase + " border-emerald-700 bg-emerald-700 text-white enabled:hover:bg-emerald-800";
const fieldClass = "min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-teal-700 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400";
const labelClass = "flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-700";
const tableClass = "w-full border-collapse text-left text-sm [&_th]:sticky [&_th]:top-0 [&_th]:bg-slate-100 [&_th]:px-3 [&_th]:py-2 [&_th]:font-semibold [&_td]:border-b [&_td]:border-slate-200 [&_td]:px-3 [&_td]:py-2 [&_tbody_tr:hover]:bg-slate-50";
const tableFrame = "max-h-96 overflow-auto rounded-md border border-slate-200";
const statusClass = "break-words rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700";


const summarySchema=z.object({products:z.number().int().positive(),fields:z.number().int().positive(),units:z.number().int().positive(),scales:z.number().int().nonnegative()});
const previewBase=z.object({success:z.literal(true),writeAuthorized:z.literal(true),planId:z.string().uuid(),expiresAt:z.string().datetime(),rows:z.array(directCommercialRowSchema),summary:summarySchema});
const previewSchema=z.union([previewBase.extend({kind:z.literal("CREATE")}),previewBase.extend({kind:z.undefined().optional(),changeSetId:z.string().uuid()})]);
const receiptSchema=z.union([z.object({success:z.literal(true),verified:z.literal(true),kind:z.literal("CREATE"),operationId:z.string().uuid(),created:z.array(z.string()),summary:summarySchema}),z.object({success:z.literal(true),verified:z.literal(true),kind:z.undefined().optional(),receipt:z.object({applicationId:z.string().uuid(),changeSetId:z.string().uuid(),appliedUnits:z.number().int().positive()}),summary:summarySchema})]);
const fields:Record<DirectCommercialField,string>={PRODUCT_CREATE:"Alta de producto",PRICE:"Precios",PRIORITY:"Prioridad",BADGE:"Badges manuales",NAME:"Nombre",DESCRIPTION:"Descripción",TRACKED:"Control de inventario",AVAILABILITY:"Disponibilidad",OFFER:"Ofertas",INVENTORY_BALANCE:"Existencias / reservas",BARCODE:"Código de barras",SUNAT:"Código SUNAT",CATEGORY:"Categorías",IDENTITY:"Identidad"};
const states:Record<DirectCommercialRow["status"],string>={MATCH:"Coincidente",ADD:"Alta elegible",UPDATE:"Cambio elegible",PROTECTED:"Protegido",BLOCKED:"Bloqueado",PRODUCTION_ONLY:"Solo producción"};
async function post(path:string,body:unknown){
  const response=await fetch("/wooly-core-sync/"+path,{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"X-Wooly-Sync":"1",Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(600000)});
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw Error(typeof data?.code==="string"?data.code:"DIRECT_HTTP_"+response.status);
  return data;
}
function show(value:DirectCommercialRow["test"],field:DirectCommercialField){
  if(value===null)return "Sin valor";
  if(Array.isArray(value))return value.join(", ")||"Sin badges";
  if(typeof value==="boolean")return value?"Sí":"No";
  if(field==="PRICE"&&typeof value==="number")return "S/ "+value.toFixed(2);
  return String(value);
}
export default function CommercialPriceSyncPanel(){
  const [snapshot,setSnapshot]=useState<DirectSnapshot|null>(null),[selected,setSelected]=useState<string[]>([]);
  const [query,setQuery]=useState(""),[category,setCategory]=useState(""),[field,setField]=useState(""),[filter,setFilter]=useState("DIFFERENCES");
  const [plan,setPlan]=useState<z.infer<typeof previewSchema>|null>(null),[confirmed,setConfirmed]=useState(false);
  const [receipt,setReceipt]=useState<z.infer<typeof receiptSchema>|null>(null);
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const [showLogin,setShowLogin]=useState(false),[dni,setDni]=useState(""),[password,setPassword]=useState("");
  const inFlight=useRef(false);
  const rows=useMemo(()=>snapshot?compareDirectCommercial(snapshot):[],[snapshot]);
  const visible=rows.filter(r=>(!field||r.field===field)&&(!category||r.category===category)&&(!filter||(filter==="DIFFERENCES"?r.status!=="MATCH":r.status===filter))&&r.code.toLowerCase().includes(query.trim().toLowerCase()));
  function invalidate(){setPlan(null);setConfirmed(false);setReceipt(null);}
  function select(keys:string[]){setSelected(keys);invalidate();setMessage("");}
  async function run(fn:()=>Promise<void>){
    if(inFlight.current)return;inFlight.current=true;setBusy(true);setMessage("");
    try{await fn();}catch(e){const error=e instanceof Error?e.message:"DIRECT_OPERATION_FAILED";if(error==="DIRECT_READ_HTTP_401")setShowLogin(true);setMessage(error);}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function refresh(){setSnapshot(null);select([]);setSnapshot(await readDirectSnapshot());setShowLogin(false);}
  async function inspect(){await run(refresh);}
  async function login(){await run(async()=>{try{z.object({success:z.literal(true)}).parse(await post("login",{documentNumber:dni,password}));await refresh();}finally{setPassword("");}});}
  async function preview(){await run(async()=>{
    invalidate();if(!snapshot)throw Error("DIRECT_SNAPSHOT_REQUIRED");
    const chosen=compareDirectCommercial(snapshot).filter(r=>selected.includes(r.key));
    const creation=chosen.some(r=>r.field==="PRODUCT_CREATE");
    if(creation&&chosen.some(r=>r.field!=="PRODUCT_CREATE"))throw Error("Seleccione solo altas de producto o solo actualizaciones en cada lote.");
    const expected=creation?buildDirectCreationPlan(snapshot,selected):buildDirectCommercialDataset(snapshot,selected);
    const result=previewSchema.parse(await post("direct/preview",{domain:"COMMERCIAL",selection:selected}));
    if((result.kind==="CREATE")!==creation||JSON.stringify(result.rows)!==JSON.stringify(z.array(directCommercialRowSchema).parse(expected.rows))||JSON.stringify(result.summary)!==JSON.stringify(expected.summary)||Date.parse(result.expiresAt)<=Date.now())throw Error("DIRECT_PREVIEW_MISMATCH");
    setPlan(result);setMessage(result.kind==="CREATE"?"Alta DRAFT con precios validada localmente. Revise el lote antes de confirmar.":"CORE validó el ChangeSet. Revise los valores seleccionados y confirme.");
  });}
  async function apply(){
    if(!plan||!confirmed||Date.parse(plan.expiresAt)<=Date.now())return;
    const pending=plan;
    await run(async()=>{
      invalidate();setSnapshot(null);setSelected([]);
      try{
        const result=receiptSchema.parse(await post("direct/apply",{planId:pending.planId,confirmed:true}));
        if(JSON.stringify(result.summary)!==JSON.stringify(pending.summary))throw Error("DIRECT_RECEIPT_MISMATCH");
        if(result.kind==="CREATE"){
          if(pending.kind!=="CREATE"||result.operationId!==pending.planId||JSON.stringify([...result.created].sort())!==JSON.stringify(pending.rows.map(r=>r.code).sort()))throw Error("DIRECT_RECEIPT_MISMATCH");
        }else if(pending.kind==="CREATE"||result.receipt.changeSetId!==pending.changeSetId||result.receipt.appliedUnits!==pending.summary.units)throw Error("DIRECT_RECEIPT_MISMATCH");
        setReceipt(result);setMessage("Aplicación y lectura posterior verificadas.");
      }catch(e){throw Error("Aplicación no confirmada. Consulte ambos ambientes antes de repetir. "+(e instanceof Error?e.message:""));}
    });
  }
  const eligible=visible.filter(isDirectCommercialEligible);
  const chosen=rows.filter(r=>selected.includes(r.key));
  const displayRows=plan?plan.rows:visible;
  return <section aria-label="Sincronización comercial" className="mt-5 space-y-4 border-t border-slate-200 pt-4">
    <h3 className="text-lg font-semibold text-slate-900">Sincronización comercial · CORE TEST → PRODUCCIÓN</h3>
    <p className="text-sm text-slate-600">Una consulta y una selección. Altas DRAFT con precios o actualizaciones Bulk V2, con confirmación y lectura posterior. Sin Google Sheets.</p>
    <button type="button" className={primaryButton} disabled={busy} onClick={()=>void inspect()}>Consultar TEST y PRODUCCIÓN</button>
    {showLogin?<form className="grid gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();void login();}}><label className={labelClass}>DNI producción<input className={fieldClass} required pattern="[0-9]{8}" autoComplete="username" value={dni} disabled={busy} onChange={e=>setDni(e.target.value)}/></label><label className={labelClass}>Contraseña producción<input className={fieldClass} required type="password" autoComplete="current-password" value={password} disabled={busy} onChange={e=>setPassword(e.target.value)}/></label><button type="submit" className={primaryButton} disabled={busy}>Conectar CORE PRODUCCIÓN</button></form>:null}
    {message?<p role="status" className={statusClass}>{message}</p>:null}
    {snapshot?<><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Productos TEST",snapshot.test.catalog.products.length],["Productos PROD",snapshot.production.catalog.products.length],["Cambios elegibles",rows.filter(isDirectCommercialEligible).length],["Bloqueados / protegidos",rows.filter(r=>r.status==="BLOCKED"||r.status==="PROTECTED").length]].map(([label,n])=><div className={statusClass} key={label}><span className="block text-xs">{label}</span><strong className="text-xl">{n}</strong></div>)}</div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><label className={labelClass}>Campo comercial<select className={fieldClass} value={field} disabled={busy||!!plan} onChange={e=>setField(e.target.value)}><option value="">Todos los campos</option>{Object.entries(fields).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label className={labelClass}>Buscar código<input className={fieldClass} value={query} disabled={busy||!!plan} onChange={e=>setQuery(e.target.value)}/></label>
    <label className={labelClass}>Categoría<select className={fieldClass} value={category} disabled={busy||!!plan} onChange={e=>setCategory(e.target.value)}><option value="">Todas</option>{[...new Set(rows.map(r=>r.category).filter(Boolean))].sort().map(v=><option key={v}>{v}</option>)}</select></label>
    <label className={labelClass}>Estado<select className={fieldClass} value={filter} disabled={busy||!!plan} onChange={e=>setFilter(e.target.value)}><option value="DIFFERENCES">Todas las diferencias</option><option value="">Todos los estados</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div>
    <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} disabled={busy||!!plan||!eligible.length} onClick={()=>{const altas=eligible.filter(r=>r.field==="PRODUCT_CREATE");if(altas.length){select(altas.slice(0,100).map(r=>r.key));setMessage("Primero altas de producto con precios; vuelva a consultar para actualizar los demás campos.");}else select([...new Set([...selected.filter(k=>!rows.some(r=>r.key===k&&r.field==="PRODUCT_CREATE")),...eligible.map(r=>r.key)])]);}}>Seleccionar cambios elegibles visibles</button><button type="button" className={secondaryButton} disabled={busy} onClick={()=>select([])}>Limpiar selección</button>{plan?<button type="button" className={secondaryButton} disabled={busy} onClick={()=>{invalidate();setMessage("");}}>Editar selección</button>:null}</div>
    <p className={statusClass}>Selección: {new Set(chosen.map(r=>r.productId)).size} productos / {chosen.length} campos o escalas{plan?" · Vista del lote validado":""}</p>
    <div className={tableFrame}><table className={tableClass}><thead><tr>{["Selección","Código","Categoría","Campo","TEST","PRODUCCIÓN","Estado"].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>{displayRows.map(r=><tr key={r.key}><td><input type="checkbox" aria-label={"Seleccionar "+r.code+" "+fields[r.field]+" "+r.detail} checked={selected.includes(r.key)} disabled={busy||!!plan||!isDirectCommercialEligible(r)} onChange={e=>select(e.target.checked?[...selected,r.key]:selected.filter(k=>k!==r.key))}/></td><td>{r.code}</td><td>{r.category}</td><td>{fields[r.field]} {r.detail}</td><td className="break-all">{show(r.test,r.field)}</td><td className="break-all">{show(r.production,r.field)}</td><td>{states[r.status]} {r.reason}</td></tr>)}</tbody></table>{!displayRows.length?<p className="p-3 text-sm">No hay registros para este filtro.</p>:null}</div>
    <button type="button" className={primaryButton} disabled={busy||!!plan||!selected.length} onClick={()=>void preview()}>Validar selección en CORE</button>
    </>:null}
    {plan?<div className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50/40 p-3"><p className="break-words text-sm">{plan.kind==="CREATE"?"Lote de altas: "+plan.planId:"ChangeSet: "+plan.changeSetId} · {plan.summary.products} productos · {plan.summary.fields} campos / escalas · {plan.summary.units} unidades transaccionales · Vigente hasta {new Date(plan.expiresAt).toLocaleTimeString()}</p><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo exclusivamente los cambios mostrados para CORE PRODUCCIÓN, incluyendo los retiros explícitos de badges.</label></div>:null}
    <button type="button" className={productionButton} disabled={busy||!plan||!confirmed||Date.parse(plan.expiresAt)<=Date.now()} onClick={()=>void apply()}>Aplicar cambios a PRODUCCIÓN</button>
    {receipt?<p role="status" className={statusClass}>Verificado: {receipt.summary.products} productos / {receipt.summary.fields} campos o escalas / {receipt.summary.units} unidades. {receipt.kind==="CREATE"?"Lote de altas "+receipt.operationId:"Aplicación "+receipt.receipt.applicationId}</p>:null}
    <p className="text-xs text-slate-500">Las altas crean productos DRAFT con precios (una transacción por producto); no publican. Los cambios de precios conservan escalas no seleccionadas; las unidades con ofertas vigentes o históricas quedan protegidas. Ofertas, existencias, identificadores y categorías siguen en diagnóstico hasta homologar sus escrituras.</p>
  </section>;
}
