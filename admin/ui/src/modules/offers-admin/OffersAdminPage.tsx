import { useSearchParams } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { BadgePercent, CalendarClock, CircleCheck, Clock3, RefreshCw, Search } from "lucide-react";
import AdminShell from "../admin/components/AdminShell/AdminShell";
import { useAdminAuth } from "../admin-auth/context/AdminAuthContext";
import { resolveAdminCoreUrl } from "../admin-auth/services/AdminAuthClient";
import OfferProductPreview, { belongsToCampaign, OfferThumbnail } from "./OfferProductPreview";
import { loadProtectedBrandProducts, type ProtectedProduct } from "../products-admin/integrations/JungCoreProtectedProducts";
import { PRODUCT_EDIT_LOCAL_ORIGIN, PRODUCT_EDIT_TEST_BRAND, resolveProductEditAccess } from "../products-admin/domain/ProductEditAccess";
import { baseOf, higherTiers, lima, money, stateOf, states, type Item } from "./offers";
import BulkOffersDialog from "./BulkOffersDialog";
import OfferEditor from "./OfferEditor";
import "./Offers.css";

const metrics = [
  ["Todos", BadgePercent], ["Vigente", CircleCheck], ["Programada", CalendarClock], ["Vencida", Clock3],
] as const;
const pageSize = 20;
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const date = (s: string | null) => lima(s).replace("T", " ").slice(0, 16);

export default function OffersAdminPage() {
  const auth = useAdminAuth();
  const brand = auth.configuration?.brandId ?? "";
  const access = auth.session?.accesses.find(a => a.brand.id === brand && a.brand.slug === "wooly");
  if (!brand || !access || auth.status !== "authenticated") return <AdminShell title="Ofertas"><p>Sesión de WOOLY no disponible.</p></AdminShell>;
  return <Workspace key={brand + auth.session?.user.id} brand={brand}
    authorized={auth.session?.authenticated === true && ["OWNER", "ADMIN"].includes(access.role)} />;
}

function Workspace({ brand, authorized }: { brand: string; authorized: boolean }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get("producto");
  const { configuration } = useAdminAuth();
  const campaigns = configuration?.campaigns ?? [];
  const [campaignId, setCampaignId] = useState("");
  const [preview, setPreview] = useState<ProtectedProduct | null>(null);
  const [items, setItems] = useState<ProtectedProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("Todos");
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState<Item | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState<Item[] | null>(null);
  const [limit, setLimit] = useState(pageSize);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let current = true;
    loadProtectedBrandProducts(brand).then(data => {
      if (current) { setItems(data); setNow(Date.now()); }
    }).catch(() => { if (current) setFailed(true); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [brand, version]);

  function refresh(message: string) {
    setBatch(null); setChecked(new Set());
    setSelected(null); setNotice(message); setItems([]); setFailed(false);
    setLoading(true); setVersion(v => v + 1);
    if (message) setFilter("Todos");
  }
  const editable = resolveProductEditAccess({
    authenticated: true, development: import.meta.env.DEV,
    protectedMode: import.meta.env.VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS === "true",
    testBrand: brand === PRODUCT_EDIT_TEST_BRAND, authorizedRole: authorized,
    localOrigin: window.location.origin === PRODUCT_EDIT_LOCAL_ORIGIN,
    protectedProxy: resolveAdminCoreUrl("/admin-auth/me") === "/jung-core/admin-auth/me",
    catalogReady: !failed && !loading, refreshing: loading, productAvailable: !!items.length,
  }).allowed;
  useEffect(() => {
    if (loading || failed || !requested) return;
    const product = items.find(item => item.id === requested);
    if (product && baseOf(product) > 0 && product.pricing.currency === "PEN") setSelected(product);
    else setNotice("El producto no está disponible o no tiene precio base en PEN.");
    setParams({}, { replace: true });
  }, [requested, items, loading, failed, setParams]);
  const categories = useMemo(() => [...new Set(items.map(i => i.category?.name).filter((n): n is string => !!n))].sort(), [items]);
  const campaign = campaigns.find(c => c.id === campaignId);
  const members = campaignId ? items.filter(item => belongsToCampaign(item, campaignId)) : items;
  const matches = members.filter(i => (!category || i.category?.name === category) &&
    fold([i.name, i.code].join(" ")).includes(fold(query.trim())));
  const rows = matches.filter(i => filter === "Todos" || stateOf(i, now) === filter)
    .sort((a,b) => Number(!!b.offer) - Number(!!a.offer) || a.name.localeCompare(b.name, "es"));
  const visible = rows.slice(0, limit);
  const chosen = members.filter(item => checked.has(item.id));
  const hiddenCount = chosen.length - visible.filter(item => checked.has(item.id)).length;
  function toggle(group: Item[], selected: boolean) {
    setChecked(previous => {
      const next = new Set(previous);
      for (const item of group) {
        if (selected) next.add(item.id);
        else next.delete(item.id);
      }
      return next;
    });
  }
  function choose(s: string) { setFilter(s); setLimit(pageSize); }

  return <AdminShell title="Ofertas" subtitle="Gestión comercial">
    <main className="wo wo-page">
      <header><div><h1>Ofertas</h1><small>{editable ? "Edición · CORE TEST" : "Consulta y simulación"} · Hora de Lima</small></div>
        <button disabled={loading} onClick={() => refresh("")}><RefreshCw size={14} />Actualizar</button>
      </header>
      {notice && <p role="status" className="wo-good">{notice}</p>}
      {loading ? <p role="status">Consultando ofertas en CORE…</p> : failed ?
        <p className="wo-warn" role="alert">No se pudo consultar el catálogo. Usa Actualizar para reintentar.</p> : <>
        <section className="wo-metrics" aria-label="Resumen de ofertas">
          {metrics.map(([label, Icon]) => <button key={label} aria-pressed={filter === label} onClick={() => choose(label)}>
            <Icon size={20} /><span>{label === "Todos" ? "Productos" : label + "s"}</span>
            <strong>{label === "Todos" ? matches.length : matches.filter(i => stateOf(i, now) === label).length}</strong>
          </button>)}
        </section>
        <section className="wo-list" aria-label="Ofertas por producto">
          <div className="wo-tools">
            <label><Search size={16} /><input type="search" aria-label="Buscar producto" placeholder="Buscar por código o nombre"
              value={query} onChange={e => { setQuery(e.target.value); setLimit(pageSize); }} /></label>
            <select aria-label="Categoría" value={category} onChange={e => { setCategory(e.target.value); setLimit(pageSize); }}>
              <option value="">Categorías</option>{categories.map(c => <option key={c}>{c}</option>)}
            </select>
            <select aria-label="Campaña" value={campaignId} onChange={e => {
              setCampaignId(e.target.value); setChecked(new Set()); setLimit(pageSize); setNotice("");
            }}>
              <option value="">Todas las campañas</option>
              {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label="Estado de oferta" value={filter} onChange={e => choose(e.target.value)}>
              <option value="Todos">Estados</option>{states.map(s => <option key={s}>{s}</option>)}
            </select>
          </div>
          {campaign && <div className="wo-campaign">
            <span><strong>{campaign.name}</strong> · {members.length} productos asociados</span>
            <button disabled={!members.length} onClick={() => {
              setQuery(""); setCategory(""); choose("Todos");
              setChecked(new Set(members.map(item => item.id)));
            }}>Seleccionar campaña completa ({members.length})</button>
          </div>}
          <div className="wo-selection">
            <label><input type="checkbox" disabled={!visible.length}
              ref={el => { if (el) el.indeterminate = visible.some(i => checked.has(i.id)) && !visible.every(i => checked.has(i.id)); }}
              checked={!!visible.length && visible.every(i => checked.has(i.id))}
              onChange={e => toggle(visible, e.target.checked)} /> Visibles ({visible.length})</label>
            <button disabled={!rows.length || rows.every(i => checked.has(i.id))} onClick={() => toggle(rows, true)}>
              Seleccionar resultados ({rows.length})
            </button>
            <span>{chosen.length} seleccionados{hiddenCount > 0 && ` · ${hiddenCount} fuera de la vista`}</span>
            {!!chosen.length && <button onClick={() => setChecked(new Set())}>Limpiar</button>}
            <button className="wo-main" disabled={!chosen.length} onClick={() => setBatch(chosen)}>Ofertas masivas</button>
          </div>
          <div className="wo-row wo-head"><span>Producto · Publicación</span><span>Regular</span><span>Oferta</span><span>Vigencia</span><span>Estado</span><span>Acción</span></div>
          {visible.map(item => {
            const state = stateOf(item, now);
            const base = baseOf(item);
            const offer = item.offer;
            const pen = item.pricing.currency === "PEN";
            const fmt = (v: number) => pen ? money(v) : [item.pricing.currency, v.toFixed(2)].join(" ");
            return <article className="wo-row" data-selected={checked.has(item.id)} key={item.id}>
              <div className="wo-pick">
                <label className="wo-hit"><input type="checkbox" aria-label={`Seleccionar ${item.code || item.name}`} checked={checked.has(item.id)}
                  onChange={e => toggle([item], e.target.checked)} /></label>
                <button type="button" className="wo-thumb" title="Vista rápida" aria-label={`Ver producto ${item.code || item.name}`}
                  onClick={() => setPreview(item)}><OfferThumbnail item={item} /></button>
                <span><strong>{item.name}</strong><small>{item.code} · {item.status === "PUBLISHED" ? "Publicado" : item.status === "DRAFT" ? "Borrador" : item.status}</small></span></div>
              <div><small className="wo-mobile">Regular</small>{base ? fmt(base) : "Sin precio"}</div>
              <div><small className="wo-mobile">Oferta</small><b>{offer ? fmt(offer.unitPrice) : "—"}</b>
                {offer && base > offer.unitPrice && <small>−{((base-offer.unitPrice)*100/base).toFixed(1)}%</small>}</div>
              <div>{offer ? <><small>{date(offer.startsAt) || "Sin inicio fijo"}</small><small>{date(offer.endsAt) || "Sin vencimiento"}</small></> : "—"}</div>
              <div><span className="wo-chip" data-state={state}>{state}</span>
                {offer && !!higherTiers(item, offer.unitPrice).length && <small className="wo-risk">Supera una escala</small>}</div>
              <button disabled={!base || !pen} title={!base ? "Requiere precio unitario" : !pen ? "Requiere lista en PEN" : item.name}
                onClick={() => setSelected(item)}>{!base ? "Sin base" : !pen ? "Sin PEN" : !editable ? "Simular" : offer ? "Editar" : "Crear oferta"}</button>
            </article>;
          })}
          {!rows.length && <p className="wo-empty">No hay productos que coincidan con estos filtros.</p>}
          {rows.length > limit && <button className="wo-more" onClick={() => setLimit(v => v + pageSize)}>Ver más · {limit} de {rows.length}</button>}
        </section>
      </>}
      {preview && <OfferProductPreview item={preview} close={() => setPreview(null)}
        campaigns={campaigns.filter(c => belongsToCampaign(preview, c.id)).map(c => c.name)} />}
      {batch && <BulkOffersDialog campaignName={campaign?.name} brand={brand} items={batch} editable={editable}
        close={() => setBatch(null)} refresh={() => refresh("")} />}
      {selected && <OfferEditor item={selected} brand={brand} editable={editable} close={() => setSelected(null)} refresh={refresh} />}
    </main>
  </AdminShell>;
}
