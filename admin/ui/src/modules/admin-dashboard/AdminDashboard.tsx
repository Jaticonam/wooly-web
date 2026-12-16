import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle, ArrowRight, Boxes, ClipboardList, Database, Files, Images,
  LayoutDashboard, Megaphone, RefreshCw, Settings2, Sheet, Store, Workflow,
} from "lucide-react";
import AdminShell from "@/modules/admin/components/AdminShell/AdminShell";
import { useAdminAuth } from "@/modules/admin-auth/context/AdminAuthContext";
import { useAdminProducts } from "@/modules/products-admin/hooks/useAdminProducts";
import { resolveProductAdminOperationalState } from "@/modules/products-admin/domain/ProductAdminOperationalState";
import { getCampaignComputedStatus } from "@wooly/contracts/catalog/domain/CampaignRules";
import { getCommercialDashboard } from "@/modules/commercial/services/getCommercialDashboard";
import "./AdminDashboard.css";

const shortcuts = [
  { label: "Productos", to: "/admin", icon: Boxes },
  { label: "Pedidos", to: "/admin/pedidos", icon: ClipboardList },
  { label: "Campañas", to: "/admin/campanas", icon: Megaphone },
  { label: "Catálogos", to: "/admin/catalogos", icon: Files },
  { label: "Integraciones", to: "/admin/integrations", icon: Workflow },
  { label: "Configuración", to: "/admin/configuracion/catalogo", icon: Settings2 },
] as const;

function Status({ children, tone = "neutral" }: { children: string; tone?: "neutral" | "success" | "warning" | "danger" }) {
  return <span className={"wooly-dashboard__status is-" + tone}>{children}</span>;
}

function Metric({ label, value, detail, icon: Icon }: {
  label: string; value: number | null; detail: string; icon: typeof Boxes;
}) {
  return <article className="wooly-dashboard__metric">
    <div><span>{label}</span><Icon size={20} aria-hidden="true" /></div>
    <strong aria-label={value === null ? "Dato no disponible" : undefined}>{value ?? "—"}</strong>
    <small>{detail}</small>
  </article>;
}

function historicCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export default function AdminDashboard() {
  const auth = useAdminAuth();
  const brandId = auth.configuration?.brandId;
  const catalog = useAdminProducts(brandId);
  const history = useQuery({
    queryKey: ["wooly-admin-dashboard-history", brandId],
    queryFn: getCommercialDashboard,
    enabled: !!brandId,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [refreshing, setRefreshing] = useState(false);
  const refreshLock = useRef(false);

  const ready = !!brandId && catalog.isFullCatalogLoaded && !catalog.error;
  const summary = useMemo(() => {
    const products = catalog.data.filter(product =>
      !["archived", "archivado"].includes(String(product.status ?? "").trim().toLowerCase()));
    const states = products.map(product => resolveProductAdminOperationalState(product));
    const counts = new Map<string, number>();
    for (const product of products) {
      const key = product.category || "";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return {
      total: products.length,
      published: states.filter(state => state.policy.status === "publicado").length,
      preparing: states.filter(state => state.policy.status === "borrador").length,
      out: states.filter(state => state.inventoryState === "out").length,
      categories: Array.from(counts, ([key, count]) => ({
        key, count, label: catalog.categories.find(category => category.id === key)?.name || key || "Sin categoría",
      })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    };
  }, [catalog.data, catalog.categories]);

  const campaigns = auth.configuration?.campaigns;
  const activeCampaigns = campaigns ? campaigns.filter(campaign => getCampaignComputedStatus({
    startDate: campaign.startsAt ?? "",
    endDate: campaign.endsAt ?? "",
    publicationStatus: campaign.publicationStatus,
  }) === "activa").length : null;
  const publicationCount = history.isSuccess && !history.error ? historicCount(history.data?.publication?.total) : null;
  const last = history.isSuccess && !history.error ? history.data?.publication?.last : null;
  const lastDate = typeof last?.executedAt === "string" && Number.isFinite(Date.parse(last.executedAt))
    ? new Date(last.executedAt).toLocaleString("es-PE") : null;
  const catalogStatus = catalog.error ? "No disponible" : ready ? (summary.total ? "Lectura disponible" : "Catálogo vacío") : catalog.isLoading ? "Cargando" : "Sin verificar";

  async function refresh() {
    if (refreshLock.current || !brandId) return;
    refreshLock.current = true;
    setRefreshing(true);
    try {
      await Promise.allSettled([catalog.reload(), history.refetch()]);
    } finally {
      refreshLock.current = false;
      setRefreshing(false);
    }
  }

  return <AdminShell title="Dashboard">
    <main className="wooly-dashboard">
      <header className="wooly-dashboard__heading">
        <div>
          <span className="wooly-dashboard__eyebrow"><LayoutDashboard size={15} aria-hidden="true" /> RESUMEN OPERATIVO</span>
          <h1>Dashboard general</h1>
          <p>Catálogo, campañas, integraciones y actividad comercial.</p>
        </div>
        <button type="button" className="wooly-dashboard__refresh" disabled={refreshing || !brandId} onClick={() => void refresh()}>
          <RefreshCw size={16} aria-hidden="true" /> {refreshing ? "Actualizando…" : "Actualizar datos"}
        </button>
      </header>
      <section className="wooly-dashboard__metrics" aria-label="Indicadores generales">
        <Metric label="Productos registrados" value={ready ? summary.total : null} detail={catalogStatus} icon={Boxes} />
        <Metric label="Pedidos pendientes" value={null} detail="Fuente pendiente de integración" icon={ClipboardList} />
        <Metric label="Publicaciones" value={publicationCount} detail={history.isLoading ? "Cargando historial" : publicationCount === null ? "Historial no disponible" : "Historial del archivo comercial"} icon={Files} />
        <Metric label="Campañas activas" value={activeCampaigns} detail={campaigns ? "Según configuración de marca" : "Sin verificar"} icon={Megaphone} />
      </section>
      <div className="wooly-dashboard__columns">
        <section className="wooly-dashboard__panel" aria-label="Estado del catálogo">
          <div className="wooly-dashboard__panelHead"><h2>Estado del catálogo</h2><Status tone={catalog.error ? "danger" : ready ? "success" : "neutral"}>{catalogStatus}</Status></div>
          <div role="status" aria-live="polite">
            {!ready && <p className="wooly-dashboard__notice">{catalog.error ? "No se pudo consultar el catálogo. Reintenta sin salir del dashboard." : catalog.isLoading ? "Consultando catálogo de la marca…" : "La lectura del catálogo no está verificada."}</p>}
            {ready && summary.total === 0 && <p className="wooly-dashboard__notice">No hay productos registrados en el catálogo consultado.</p>}
          </div>
          <div className="wooly-dashboard__catalogStats">
            {([{ label: "Publicados", value: summary.published, tone: "success" }, { label: "Preparación", value: summary.preparing, tone: "warning" }, { label: "Agotados", value: summary.out, tone: "danger" }] as const).map(item =>
              <div key={item.label}><span className={"wooly-dashboard__dot is-" + item.tone} aria-hidden="true" /><span>{item.label}</span><strong>{ready ? item.value : "—"}</strong></div>)}
          </div>
          <div className="wooly-dashboard__distribution">
            <h3>Distribución por categorías</h3>
            {!ready || !summary.categories.length ? <p className="wooly-dashboard__muted">{ready ? "Sin categorías con productos." : "Datos no disponibles."}</p> : summary.categories.map(category =>
              <div className="wooly-dashboard__category" key={category.key}>
                <span title={category.label}>{category.label}</span>
                <div className="wooly-dashboard__track" aria-hidden="true"><span style={{ width: (category.count / summary.total * 100) + "%" }} /></div>
                <strong>{category.count}</strong>
              </div>)}
          </div>
          <Link className="wooly-dashboard__link" to="/admin">Abrir explorador <ArrowRight size={15} aria-hidden="true" /></Link>
        </section>
        <section className="wooly-dashboard__panel" aria-label="Estado de integraciones">
          <div className="wooly-dashboard__panelHead"><h2>Integraciones</h2><Workflow size={19} aria-hidden="true" /></div>
          <div className="wooly-dashboard__services">
            <Link to="/admin/integrations/jung-core"><Database size={18} aria-hidden="true" /><span>JUNG CORE</span><Status tone={catalog.error ? "danger" : ready ? "success" : "neutral"}>{catalog.error ? "Lectura fallida" : ready ? "Catálogo consultado" : "Sin verificar"}</Status></Link>
            <Link to="/admin/integrations/google-sheets"><Sheet size={18} aria-hidden="true" /><span>Google Sheets</span><Status>Sin verificar</Status></Link>
            <Link to="/admin/integrations/cloudflare-r2"><Images size={18} aria-hidden="true" /><span>Cloudflare R2</span><Status tone="warning">Pendiente</Status></Link>
            <Link to="/admin/integrations"><Store size={18} aria-hidden="true" /><span>Meta Commerce</span><Status>Sin verificar</Status></Link>
          </div>
          <p className="wooly-dashboard__muted">La lectura de productos no certifica la disponibilidad integral de CORE.</p>
          <Link className="wooly-dashboard__link" to="/admin/integrations">Centro de Integraciones <ArrowRight size={15} aria-hidden="true" /></Link>
        </section>
        <section className="wooly-dashboard__panel" aria-label="Atención requerida">
          <div className="wooly-dashboard__panelHead"><h2>Atención requerida</h2><AlertCircle size={19} aria-hidden="true" /></div>
          <div className="wooly-dashboard__attention">
            <Link to="/admin"><span className="wooly-dashboard__dot is-danger" aria-hidden="true" /><span>Productos agotados</span><strong>{ready ? summary.out : "—"}</strong></Link>
            <Link to="/admin"><span className="wooly-dashboard__dot is-warning" aria-hidden="true" /><span>Productos en preparación</span><strong>{ready ? summary.preparing : "—"}</strong></Link>
            <Link to="/admin/pedidos"><span className="wooly-dashboard__dot is-neutral" aria-hidden="true" /><span>Consulta de pedidos</span><Status tone="warning">Pendiente</Status></Link>
          </div>
        </section>
        <section className="wooly-dashboard__panel" aria-label="Actividad comercial">
          <div className="wooly-dashboard__panelHead"><h2>Última publicación registrada</h2><Files size={19} aria-hidden="true" /></div>
          {last && typeof last.planName === "string" && lastDate ? <div className="wooly-dashboard__history">
            <strong>{last.planName}</strong><span>{lastDate} · Historial, no estado en vivo</span>
            <span>Exportados: {historicCount(last.exportedItems) ?? "—"} · Omitidos: {historicCount(last.omittedItems) ?? "—"}</span>
          </div> : <p className="wooly-dashboard__notice">{history.isLoading ? "Consultando historial…" : history.error ? "No se pudo consultar el historial." : "No hay una publicación verificable en el archivo consultado."}</p>}
          <Link className="wooly-dashboard__link" to="/admin/commercial">Centro comercial operativo <ArrowRight size={15} aria-hidden="true" /></Link>
        </section>
      </div>
      <section className="wooly-dashboard__panel" aria-label="Accesos rápidos">
        <div className="wooly-dashboard__panelHead"><h2>Accesos rápidos</h2></div>
        <div className="wooly-dashboard__shortcuts">{shortcuts.map(({ label, to, icon: Icon }) =>
          <Link key={to} to={to}><Icon size={21} aria-hidden="true" /><span>{label}</span><ArrowRight size={14} aria-hidden="true" /></Link>)}</div>
      </section>
    </main>
  </AdminShell>;
}
