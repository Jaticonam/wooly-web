import { useMemo,useState } from "react";
import { compareCommercial,readCommercialSnapshot,commercialReport,type TriangleSnapshot } from "../services/CommercialReconciliationService";
const labels={PRICE:"Precios",PRODUCT:"Productos",CATEGORY:"Categorías",OFFER:"Ofertas",INVENTORY:"Inventario",PRIORITY:"Prioridades",BADGE:"Insignias"};
export default function CommercialPriceSyncPanel(){
  const [snapshot,setSnapshot]=useState<TriangleSnapshot|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [query,setQuery]=useState(""),[category,setCategory]=useState(""),[status,setStatus]=useState(""),[domain,setDomain]=useState("PRICE");
  const [selected,setSelected]=useState<string[]>([]),[preview,setPreview]=useState("");
  const rows=useMemo(()=>snapshot?compareCommercial(snapshot):[],[snapshot]);
  const visible=rows.filter(r=>(!domain||r.domain===domain)&&(!category||r.category===category)&&(!status||r.status===status)&&r.code.toLowerCase().includes(query.trim().toLowerCase()));
  async function inspect(){if(busy)return;setBusy(true);setSnapshot(null);setSelected([]);setPreview("");setError("");try{setSnapshot(await readCommercialSnapshot());}catch{setError("Lectura comercial no verificada. Conecta ambos ambientes y revisa la disponibilidad del Catálogo Maestro original.");}finally{setBusy(false);}}
  function select(keys:string[]){setSelected(keys);setPreview("");}
  return <section aria-label="Sincronización comercial" className="mt-5 space-y-3 border-t border-slate-200 pt-4">
    <h3 className="font-semibold">Sincronización comercial</h3><p>READ_ONLY · DENY_ONLY · Catálogo Maestro original · TEST · PRODUCCIÓN</p>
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
    <button type="button" disabled>Aplicar precios a PRODUCCIÓN</button>
  </section>;
}
