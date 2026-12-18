import {
  useState,
} from "react";

import {
  ImageOff,
  Layers3,

  Pencil,
  Plus,
  ShieldCheck,
  Tags,
} from "lucide-react";

import { NavLink } from "react-router-dom";
import AdminShell from "@/modules/admin/components/AdminShell/AdminShell";

import {
  useAdminAuth,
} from "@/modules/admin-auth/context/AdminAuthContext";

import type {
  AdminReferenceMediaAsset,
  AdminCategoryDefinition,
} from "@/modules/admin-auth/services/AdminAuthClient";

import CatalogMasterFormModal, {
  type CatalogMasterEditor,
} from "@/modules/catalog-settings/components/CatalogMasterFormModal";

import CategoryAttributeRegistryModal from "@/modules/catalog-settings/components/CategoryAttributeRegistryModal/CategoryAttributeRegistryModal";

import "./CatalogSettingsPage.css";

function mediaUrl(
  asset:
    AdminReferenceMediaAsset | null,
): string | null {
  if (!asset) {
    return null;
  }

  return (
    asset.thumbnailUrl ||
    asset.publicUrl ||
    null
  );
}

function statusLabel(
  value: string,
): string {
  const normalized =
    String(value ?? "")
      .trim()
      .toUpperCase();

  return (
    {
      ACTIVE:
        "Publicado",

      INACTIVE:
        "Oculto",

      ARCHIVED:
        "Archivado",

      PUBLISHED:
        "Publicado",

      DRAFT:
        "Borrador",

      HIDDEN:
        "Oculto",
    } as Record<
      string,
      string
    >
  )[normalized] ??
    normalized;
}

function statusTone(
  value: string,
): string {
  const normalized =
    String(value ?? "")
      .trim()
      .toUpperCase();

  if (
    normalized === "ACTIVE" ||
    normalized === "PUBLISHED"
  ) {
    return "is-positive";
  }

  if (
    normalized === "INACTIVE" ||
    normalized === "HIDDEN"
  ) {
    return "is-muted";
  }

  if (
    normalized === "ARCHIVED"
  ) {
    return "is-archived";
  }

  return "is-warning";
}

function OgPreview({
  asset,
  label,
}: {
  readonly asset:
    AdminReferenceMediaAsset | null;

  readonly label:
    string;
}) {
  const url =
    mediaUrl(
      asset,
    );

  if (!url) {
    return (
      <div
        className="catalog-settings-page__ogPlaceholder"
        title="Sin imagen OG"
      >
        <ImageOff
          size={16}
          strokeWidth={1.8}
          aria-hidden="true"
        />

        <span>
          Sin OG
        </span>
      </div>
    );
  }

  return (
    <div className="catalog-settings-page__ogPreview">
      <img
        src={url}
        alt={`OG ${label}`}
      />
    </div>
  );
}

export default function CatalogSettingsPage({ section = "categories" }: { section?: "categories" | "badges" }) {
  const auth = useAdminAuth();
  const [editor, setEditor] = useState<CatalogMasterEditor | null>(null);
  const [selectedAttributeCategory, setSelectedAttributeCategory] = useState<AdminCategoryDefinition | null>(null);
  const { configuration } = auth;
  const role = String(auth.session?.accesses.find(access => access.brand.slug === "wooly")?.role ?? "").trim().toUpperCase();
  const canWrite = role === "ADMIN" || role === "OWNER";
  const categories = configuration?.categories ?? [];
  const badges = configuration?.badgeDefinitions ?? [];
  const labels = section === "badges";
  const brandId = configuration?.brandId ?? "";

  return (
    <AdminShell title="Configuración" subtitle="Catálogo">
      <main className="catalog-settings-page">
        <header className="cs-heading">
          <h1>{labels ? "Etiquetas comerciales" : "Categorías"}</h1>
          <span><ShieldCheck size={14} aria-hidden="true" />{role || "Sin rol"} · {canWrite ? "edición habilitada" : "solo lectura"}</span>
        </header>
        <section className="cs-panel">
          <div className="cs-toolbar">
            <nav aria-label="Configuración del catálogo">
              <NavLink to="/admin/configuracion/catalogo"><Layers3 size={15} />Categorías <b>{categories.length}</b></NavLink>
              <NavLink to="/admin/configuracion/etiquetas"><Tags size={15} />Etiquetas <b>{badges.length}</b></NavLink>
            </nav>
            {canWrite && <button type="button" className="cs-create" onClick={() => setEditor(labels
              ? { kind: "badge", entity: null } : { kind: "category", entity: null })}>
              <Plus size={16} />{labels ? "Nueva etiqueta" : "Nueva categoría"}
            </button>}
          </div>
          {labels ? (
            <>
              <p className="cs-help">Las etiquetas activas se pueden asignar en Productos → Comercial.</p>
              {badges.map(badge => (
                <article className="cs-row" key={badge.id}>
                  <span className="cs-symbol" aria-hidden="true" style={{ borderBottomColor: badge.accentColor || undefined }}>
                    {badge.icon || <Tags size={17} />}
                  </span>
                  <div className="cs-name"><strong>{badge.label}</strong><small>{badge.code}</small></div>
                  <span className="cs-priority">Prioridad <b>{badge.priority}</b></span>
                  <span className={"cs-status " + statusTone(badge.status)}>
                    {badge.status === "ACTIVE" ? "Activa" : badge.status === "INACTIVE" ? "Inactiva" : badge.status === "ARCHIVED" ? "Archivada" : statusLabel(badge.status)}
                  </span>
                  {canWrite && <button type="button" aria-label={`Editar etiqueta ${badge.label}`}
                    onClick={() => setEditor({ kind: "badge", entity: badge })}><Pencil size={13} />Editar</button>}
                </article>
              ))}
              {!badges.length && <div className="cs-empty"><Tags size={23} />Sin etiquetas comerciales</div>}
            </>
          ) : (
            <>
              {categories.map(category => (
                <article className="cs-row" key={category.id}>
                  <OgPreview asset={category.ogMediaAsset} label={category.name} />
                  <div className="cs-name"><strong>{category.name}</strong>
                    <small>{category.code} / {category.slug}</small>
                    {category.description && <small>{category.description}</small>}
                  </div>
                  <span className="cs-priority">Prioridad <b>{category.priority}</b></span>
                  <span className={"cs-status " + statusTone(category.status)}>{statusLabel(category.status)}</span>
                  <div className="cs-actions">
                    <button type="button" aria-label={`Atributos de ${category.name}`} onClick={() => setSelectedAttributeCategory(category)}>
                      <Layers3 size={13} />Atributos
                    </button>
                    {canWrite && <button type="button" aria-label={`Editar categoría ${category.name}`}
                      onClick={() => setEditor({ kind: "category", entity: category })}><Pencil size={13} />Editar</button>}
                  </div>
                </article>
              ))}
              {!categories.length && <div className="cs-empty"><Layers3 size={23} />Sin categorías</div>}
            </>
          )}
        </section>
        {selectedAttributeCategory && <CategoryAttributeRegistryModal key={selectedAttributeCategory.id}
          brandId={brandId} category={selectedAttributeCategory} canWrite={canWrite} onClose={() => setSelectedAttributeCategory(null)} />}
        <CatalogMasterFormModal open={editor !== null} brandId={brandId} canWrite={canWrite} editor={editor}
          onClose={() => setEditor(null)} onSaved={async () => { setEditor(null); await auth.refresh(); }} />
      </main>
    </AdminShell>
  );
}
