import { NavLink, useLocation } from "react-router-dom";
import { useState } from "react";
import CommercialPriceSyncPanel from "../components/CommercialPriceSyncPanel";
import { z } from "zod";
import { Database, ExternalLink, Images, Sheet, Workflow } from "lucide-react";

import AdminShell from "@/modules/admin/components/AdminShell/AdminShell";
import SheetsMasterPanel from "@/modules/products-admin/components/SheetsMasterPanel/SheetsMasterPanel";
import { useQueryClient } from "@tanstack/react-query";

const basePath = "/admin/integrations";

const syncCategorySchema = z.object({
  id: z.string(), code: z.string().min(1), name: z.string(), slug: z.string(), status: z.string(),
});
const syncProductSchema = z.object({
  id: z.string(), code: z.string().nullable(), name: z.string(), slug: z.string(),
  description: z.string().nullable(), status: z.string(),
  category: z.object({ id: z.string(), code: z.string() }).nullable(),
});
const syncBrandSchema = z.object({
  categories: z.array(syncCategorySchema), products: z.array(syncProductSchema),
});
const syncSnapshotSchema = z.object({
  success: z.literal(true),
  contract: z.literal("wooly-core-sync.read.v1"),
  readOnly: z.literal(true),
  brand: z.literal("wooly"),
  test: syncBrandSchema,
  production: syncBrandSchema,
});
type SyncSnapshot = z.infer<typeof syncSnapshotSchema>;

type SyncStatus = "NEW" | "MODIFIED" | "SYNCED" | "PROD_ONLY" | "BLOCKED";
type SyncRow = {
  key: string; entity: "Categoría" | "Producto"; code: string;
  name: string; status: SyncStatus; differences: string[];
  targetCode?: string; candidate?: { code: string; name: string; slug: string };
};
type Comparable = { id: string; code: string | null; name: string; slug: string; };

function compareEntities<T extends Comparable>(
  entity: SyncRow["entity"], source: T[], target: T[],
  fields: (row: T) => Record<string, unknown>,
): SyncRow[] {
  const counts = (rows: T[]) => {
    const map = new Map<string, number>();
    for (const row of rows) if (row.code) map.set(row.code, (map.get(row.code) ?? 0) + 1);
    return map;
  };
  const sc = counts(source), tc = counts(target);
  const targetByCode = new Map(target.filter(row => row.code).map(row => [row.code, row]));
  const out: SyncRow[] = [];
  for (const row of source) {
    const existing = targetByCode.get(row.code);
    const slugMatches = target.filter(other => other.slug === row.slug && other.code !== row.code);
    const reasons: string[] = [];
    if (!row.code || row.code.trim() !== row.code) reasons.push("Código de origen ausente o inválido");
    if ((sc.get(row.code ?? "") ?? 0) > 1) reasons.push("Código duplicado en TEST");
    if ((tc.get(row.code ?? "") ?? 0) > 1) reasons.push("Código duplicado en PRODUCCIÓN");
    if (source.filter(other => other.slug === row.slug).length > 1) reasons.push("Slug duplicado en TEST");
    for (const other of slugMatches) reasons.push("Slug ocupado en PRODUCCIÓN: " + (other.code ?? "Sin código") + " (" + other.name + ")");
    const candidate = entity === "Categoría" && !existing && reasons.length === 1 &&
      slugMatches.length === 1 && slugMatches[0].code &&
      slugMatches[0].name.trim().toLowerCase() === row.name.trim().toLowerCase()
      ? { code: slugMatches[0].code, name: slugMatches[0].name, slug: slugMatches[0].slug } : undefined;
    const a = fields(row), b = existing ? fields(existing) : {};
    const differences = existing ? Object.keys(a).filter(key => a[key] !== b[key]) : [];
    out.push({ key: entity + ":TEST:" + row.id, entity, code: row.code ?? "Sin código",
      name: row.name, status: reasons.length ? "BLOCKED" : !existing ? "NEW" : differences.length ? "MODIFIED" : "SYNCED",
      targetCode: existing?.code ?? candidate?.code ?? undefined, candidate,
      differences: reasons.length ? reasons : differences });
  }
  for (const row of target) {
    if (row.code && sc.has(row.code)) continue;
    out.push({ key: entity + ":PROD:" + row.id, entity, code: row.code ?? "Sin código",
      name: row.name, status: "PROD_ONLY", differences: [] });
  }
  return out;
}

export function compareCoreSyncSnapshot(snapshot: SyncSnapshot, approved: Readonly<Record<string, string>> = {}): SyncRow[] {
  const categories = compareEntities("Categoría", snapshot.test.categories, snapshot.production.categories,
    row => ({ nombre: row.name, slug: row.slug, estado: row.status }));
  for (const row of categories) {
    if (!row.candidate || approved[row.key] !== row.candidate.code) continue;
    const target = snapshot.production.categories.find(item => item.code === row.candidate?.code);
    if (!target || snapshot.production.categories.filter(item => item.code === target.code).length !== 1 ||
        categories.filter(item => item.candidate?.code === target.code).length !== 1 ||
        snapshot.test.categories.some(item => item.code === target.code)) continue;
    row.status = "SYNCED";
    row.differences = ["Equivalencia aprobada para esta revisión; no modifica CORE"];
    row.targetCode = target.code;
  }
  const products = compareEntities("Producto", snapshot.test.products, snapshot.production.products,
    row => ({ nombre: row.name, slug: row.slug, descripción: row.description, categoría: row.category?.code ?? null }));
  for (const row of products) {
    if (row.status !== "NEW") continue;
    const product = snapshot.test.products.find(item => "Producto:TEST:" + item.id === row.key);
    const categoryCode = product?.category?.code;
    if (!categoryCode || !snapshot.test.categories.some(item => item.code === categoryCode) ||
        !categories.some(item => item.code === categoryCode && item.status !== "BLOCKED" && item.status !== "PROD_ONLY")) {
      row.status = "BLOCKED";
      row.differences.push("Dependencia de categoría bloqueada: " + (categoryCode ?? "Sin categoría"));
    } else if (categories.some(item => item.code === categoryCode && item.status === "SYNCED" && item.candidate && approved[item.key] === item.targetCode)) {
      const match = categories.find(item => item.code === categoryCode);
      row.differences.push("Utilizar categoría productiva: " + match?.targetCode);
    } else if (!snapshot.production.categories.some(item => item.code === categoryCode)) {
      row.differences.push("Crear categoría antes del producto");
    }
  }
  return [...categories, ...products];
}

const syncLabels: Record<SyncStatus, string> = {
  NEW: "Nuevo", MODIFIED: "Modificado", SYNCED: "Coincidente",
  PROD_ONLY: "Solo producción", BLOCKED: "Bloqueado",
};

function CoreSyncComparison({ snapshot, onRefresh }: { snapshot: SyncSnapshot; onRefresh: () => Promise<void> }) {
  const [approved, setApproved] = useState<Record<string, string>>({});
  const rows = compareCoreSyncSnapshot(snapshot, approved);
  const [filter, setFilter] = useState<SyncStatus | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [applying, setApplying] = useState(false);
  const [applyMessage, setApplyMessage] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const visible = rows.filter(row => (filter === "ALL" || row.status === filter) &&
    (row.code + " " + row.name).toLowerCase().includes(query.trim().toLowerCase()));
  const eligible = visible.filter(row => row.status === "NEW");
  const allSelected = eligible.length > 0 && eligible.every(row => selected.includes(row.key));
  async function applySelection() {
    if (applying || requiresRefresh || !confirmed || !selected.length) return;
    const selection = rows.filter(row => row.status === "NEW" && selected.includes(row.key))
      .map(row => ({ entity: row.entity === "Categoría" ? "CATEGORY" : "PRODUCT", code: row.code }));
    if (selection.length !== selected.length) return;
    setApplying(true); setApplyMessage(""); setConfirmed(false);
    try {
      const response = await fetch("/wooly-core-sync/apply", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "X-Wooly-Sync": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true, selection }),
        signal: AbortSignal.timeout(900000),
      });
      const result = z.object({ success: z.boolean(), code: z.string().optional(),
        completed: z.array(z.string()).optional(), current: z.string().optional() }).parse(await response.json());
      if (!response.ok || !result.success) {
        setRequiresRefresh(true);
        setApplyMessage((result.code ?? "CORE_SYNC_APPLY_FAILED") + " · Verificados: " +
          (result.completed?.length ?? 0) + (result.current ? " · Revisar: " + result.current : "") +
          ". Consulta ambos entornos antes de reintentar.");
        return;
      }
      setSelected([]);
      await onRefresh();
    } catch {
      setRequiresRefresh(true);
      setApplyMessage("Resultado no confirmado. Consulta ambos entornos antes de reintentar.");
    } finally { setApplying(false); }
  }

  return (
    <section className="space-y-3 border-t border-slate-200 pt-4">
      <h3 className="font-semibold">Cambios comerciales detectados</h3>
      <p className="text-sm text-slate-600">Comparación por código. No incluye precios, inventario, multimedia ni publicación de productos.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {(Object.keys(syncLabels) as SyncStatus[]).map(status => (
          <button key={status} type="button" onClick={() => setFilter(filter === status ? "ALL" : status)}
            aria-pressed={filter === status} className="rounded border border-slate-200 p-2 text-left">
            <span className="block text-xs">{syncLabels[status]}</span>
            <strong className="text-xl">{rows.filter(row => row.status === status).length}</strong>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input aria-label="Buscar cambios" placeholder="Buscar código o nombre" value={query}
          onChange={event => setQuery(event.target.value)} className="rounded border p-2 text-sm"/>
        <button type="button" onClick={() => { setFilter("ALL"); setQuery(""); }} className="text-sm underline">Mostrar todos</button>
        <span className="text-sm">{selected.length} seleccionados</span>
      </div>
      <div className="max-h-96 overflow-auto rounded border">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-slate-100"><tr>
            <th className="p-2"><input type="checkbox" aria-label="Seleccionar nuevos visibles"
              checked={allSelected} disabled={applying || !eligible.length} onChange={() => {
                const keys = eligible.map(row => row.key);
                setSelected(old => allSelected ? old.filter(key => !keys.includes(key)) : [...new Set([...old, ...keys])]);
              }}/></th>
            {["Entidad", "Código TEST / origen", "Código PROD", "Nombre", "Estado", "Diferencias"].map(label => <th className="p-2" key={label}>{label}</th>)}
          </tr></thead>
          <tbody>{visible.map(row => <tr key={row.key} className="border-t">
            <td className="p-2"><input type="checkbox" aria-label={"Seleccionar " + row.code}
              disabled={applying || row.status !== "NEW"} checked={selected.includes(row.key)}
              onChange={event => setSelected(old => event.target.checked ? [...old, row.key] : old.filter(key => key !== row.key))}/></td>
            <td className="p-2">{row.entity}</td><td className="p-2">{row.status === "PROD_ONLY" ? "—" : row.code}</td><td className="p-2">{row.status === "PROD_ONLY" ? row.code : row.targetCode ?? "—"}</td><td className="p-2">{row.name}</td>
            <td className="p-2">{row.candidate && row.status === "SYNCED" ? "Equivalencia aprobada" : syncLabels[row.status]}</td><td className="p-2">{row.differences.join(", ") || "—"}{row.candidate ? <button type="button" className="block text-cyan-700 underline mt-1" disabled={applying} onClick={() => { setSelected([]); setApproved(old => { const next = { ...old }; if (next[row.key]) delete next[row.key]; else next[row.key] = row.candidate!.code; return next; }); }}>{approved[row.key] ? "Revocar equivalencia" : "Confirmar uso de " + row.candidate.code}</button> : null}</td>
          </tr>)}</tbody>
        </table>
        {!visible.length ? <p className="p-3 text-sm">No hay registros para este filtro.</p> : null}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={confirmed} disabled={applying || requiresRefresh || !selected.length}
          onChange={event => setConfirmed(event.target.checked)} />
        Autorizo crear los registros seleccionados en CORE PRODUCCIÓN. Los productos se registrarán como DRAFT.
      </label>
      <button type="button" disabled={applying || requiresRefresh || !confirmed || !selected.length}
        onClick={() => void applySelection()} className="rounded bg-cyan-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {applying ? "Sincronizando…" : "Sincronizar selección"}
      </button>
      {applyMessage ? <p role="alert" className="text-sm text-red-700">{applyMessage}</p> : null}
      <p className="text-xs text-slate-500">Selecciona también las categorías nuevas requeridas. No modifica registros existentes, precios, inventario ni multimedia.</p>
    </section>
  );
}


function CoreSyncReadPanel() {
  const [snapshot, setSnapshot] = useState<SyncSnapshot | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [documentNumber, setDocumentNumber] = useState("");
  const [password, setPassword] = useState("");
  async function inspect() {
    setBusy(true);
    setSnapshot(null);
    setError("");
    try {
      const response = await fetch("/wooly-core-sync/snapshot", {
        method: "GET", credentials: "same-origin", cache: "no-store",
        headers: { "X-Wooly-Sync": "1", Accept: "application/json" },
        signal: AbortSignal.timeout(60000),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const failure = z.object({ code: z.string().regex(/^[A-Z0-9_]+$/) }).safeParse(data);
        throw new Error(failure.success ? failure.data.code : "CORE_SYNC_HTTP_" + response.status);
      }
      setSnapshot(syncSnapshotSchema.parse(data));
    } catch (failure) {
      if (failure instanceof Error && ["CORE_PROD_LOGIN_REQUIRED", "CORE_READ_HTTP_401"].includes(failure.message)) setShowLogin(true);
      setError(failure instanceof Error && /^[A-Z0-9_]+$/.test(failure.message)
        ? failure.message : "CORE_SYNC_READ_FAILED");
    } finally {
      setBusy(false);
    }
  }
  async function connectProduction() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/wooly-core-sync/login", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "X-Wooly-Sync": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ documentNumber, password }),
        signal: AbortSignal.timeout(60000),
      });
      const result = z.object({ success: z.boolean(), code: z.string().optional() }).parse(await response.json());
      if (!response.ok || !result.success) throw new Error(result.code ?? "CORE_PROD_LOGIN_FAILED");
      setShowLogin(false);
      await inspect();
    } catch (failure) {
      setError(failure instanceof Error && /^[A-Z0-9_]+$/.test(failure.message)
        ? failure.message : "CORE_PROD_LOGIN_FAILED");
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  return (
    <div className="mt-5 space-y-4 border-t border-slate-200 pt-4">
      <h3 className="font-semibold text-slate-900">CORE TEST → PRODUCCIÓN</h3>
      <p className="text-sm text-slate-600">
        Consulta de ambos entornos. Las altas requieren selección y autorización explícita.
      </p>
      <button type="button" disabled={busy} onClick={() => void inspect()}
        className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? "Consultando…" : "Consultar ambos entornos"}
      </button>
      {showLogin ? (
        <form className="space-y-3 rounded-lg border border-slate-200 p-4"
          onSubmit={event => { event.preventDefault(); void connectProduction(); }}>
          <h4 className="font-semibold">Conectar CORE PRODUCCIÓN</h4>
          <p className="text-sm text-slate-600">Usa tu cuenta administrativa existente de producción. La sesión de TEST se conserva.</p>
          <label className="block text-sm">DNI
            <input className="block w-full rounded border p-2" required pattern="[0-9]{8}"
              autoComplete="username" inputMode="numeric" value={documentNumber}
              onChange={event => setDocumentNumber(event.target.value)} />
          </label>
          <label className="block text-sm">Contraseña
            <input className="block w-full rounded border p-2" required type="password"
              autoComplete="current-password" value={password}
              onChange={event => setPassword(event.target.value)} />
          </label>
          <button type="submit" disabled={busy} className="rounded-lg bg-cyan-700 px-4 py-2 text-white disabled:opacity-50">Conectar</button>
        </form>
      ) : null}
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      {snapshot ? (
        <div role="status" className="grid gap-3 sm:grid-cols-2">
          {([["CORE TEST", snapshot.test], ["CORE PRODUCCIÓN", snapshot.production]] as const).map(([label, data]) => (
            <div key={label} className="rounded-lg border border-slate-200 p-3">
              <h4 className="font-semibold text-slate-900">{label}</h4>
              <p className="text-sm text-slate-600">Productos recibidos: {data.products.length}</p>
              <p className="text-sm text-slate-600">Categorías recibidas: {data.categories.length}</p>
            </div>
          ))}
        </div>
      ) : null}
      {snapshot ? <CoreSyncComparison snapshot={snapshot} onRefresh={inspect} /> : null}
    </div>
  );
}

const sections = [
  { slug: "google-sheets", label: "Google Sheets", icon: Sheet },
  { slug: "jung-core", label: "JUNG CORE", icon: Database },
  { slug: "cloudflare-r2", label: "Cloudflare R2", icon: Images },
] as const;

export default function IntegrationsPage() {
  const location = useLocation();
  const queryClient = useQueryClient();
  const refreshProducts = async () => {
    await queryClient.invalidateQueries({ queryKey: ["products-admin"] });
  };

  const segment = location.pathname.replace(/\/+$/, "").slice(basePath.length);
  const section = segment.startsWith("/") ? segment.slice(1) : segment;
  const validSection = sections.some((item) => item.slug === section);

  return (
    <AdminShell title="Integraciones">
      <main className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-6">
        <header className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-cyan-700">
            <Workflow size={16} aria-hidden="true" />
            INTEGRATIONS
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            Centro de Integraciones
          </h1>
          <p className="text-sm text-slate-600">
            Conexiones, sincronización y servicios vinculados a Wooly Admin.
          </p>
        </header>

        <nav aria-label="Servicios integrados" className="flex flex-wrap gap-2">
          <NavLink
            to={basePath}
            end
            className={({ isActive }) =>
              "rounded-lg border px-4 py-2 text-sm font-semibold " +
              (isActive ? "border-cyan-400 bg-cyan-50 text-cyan-800" : "border-slate-200 bg-white text-slate-600")
            }
          >
            Resumen
          </NavLink>
          {sections.map(({ slug, label, icon: Icon }) => (
            <NavLink
              key={slug}
              to={`${basePath}/${slug}`}
              className={({ isActive }) =>
                "inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold " +
                (isActive ? "border-cyan-400 bg-cyan-50 text-cyan-800" : "border-slate-200 bg-white text-slate-600")
              }
            >
              <Icon size={16} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>

        {!section ? (
          <div className="grid gap-4 md:grid-cols-3">
            {sections.map(({ slug, label, icon: Icon }) => (
              <NavLink
                key={slug}
                to={`${basePath}/${slug}`}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-cyan-300"
              >
                <Icon size={23} className="text-cyan-700" aria-hidden="true" />
                <h2 className="mt-3 text-base font-semibold text-slate-900">{label}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {slug === "google-sheets"
                    ? "Validación e importación incremental de productos."
                    : slug === "jung-core"
                      ? "Consulta de productos y servicios centrales."
                      : "Gestión de recursos multimedia. Integración pendiente."}
                </p>
              </NavLink>
            ))}
          </div>
        ) : null}

        {section === "google-sheets" ? (
          <SheetsMasterPanel onSynced={refreshProducts} />
        ) : null}

        {section === "jung-core" ? (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">JUNG CORE</h2>
            <p className="mt-2 text-sm text-slate-600">
              Wooly Admin consume productos desde la API central.
              Las operaciones de catálogo se mantienen en sus módulos existentes.
            </p>
            <NavLink to="/admin" className="mt-4 inline-block text-sm font-semibold text-cyan-700">
              Abrir Product Explorer
            </NavLink>
            {import.meta.env.DEV ? <><CoreSyncReadPanel /><CommercialPriceSyncPanel /></> : null}
          </section>
        ) : null}

        {section === "cloudflare-r2" ? (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Cloudflare R2</h2>
            <p className="mt-2 text-sm text-slate-600">
              Integración de imágenes pendiente. No se habilitan operaciones de carga ni sincronización.
            </p>
          </section>
        ) : null}

        {!section ? (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Canales comerciales</h2>
            <div className="mt-3 rounded-lg border border-slate-100 p-4">
              <h3 className="font-semibold text-slate-800">Meta Commerce</h3>
              <p className="mt-1 text-sm text-slate-500">
                Facebook Shop · Instagram Shopping · WhatsApp Catálogo
              </p>
              <a
                href="/api/exports/meta.csv"
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-cyan-700"
              >
                Ver feed <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Google Merchant, Pinterest y Mercado Libre: conectores futuros.
            </p>
          </section>
        ) : null}

        {section && !validSection ? (
          <p role="alert" className="text-sm text-red-700">
            Integración no encontrada.
          </p>
        ) : null}
      </main>
    </AdminShell>
  );
}