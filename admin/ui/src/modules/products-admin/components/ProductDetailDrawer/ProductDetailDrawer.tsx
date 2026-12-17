import { useEffect, useId, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { ChevronLeft, ChevronRight, Images, Package, Tag, Send, Boxes, Megaphone, Upload, Maximize2, Minimize2, Lock, Pencil } from "lucide-react";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Campaign, Product } from "@wooly/contracts/types/product";
import { resolveProductAdminPresentation } from "@/modules/products-admin/presentation/ProductAdminPresentation";
import { resolveProductAdminOperationalState } from "@/modules/products-admin/domain/ProductAdminOperationalState";

import { PRODUCT_EDIT_BLOCK_LABELS, type ProductEditAccess } from "../../domain/ProductEditAccess";
import "./ProductDetailDrawer.css";

const TABS = [
  { id: "general", label: "General", Icon: Package },
  { id: "prices", label: "Precios", Icon: Tag },
  { id: "inventory", label: "Inventario", Icon: Boxes },
  { id: "media", label: "Multimedia", Icon: Images },
  { id: "commercial", label: "Comercial", Icon: Megaphone },
  { id: "publication", label: "Publicación", Icon: Upload },
] as const;
type ProfileTab = typeof TABS[number]["id"];

interface ProductDetailDrawerProps {
  product: Product | null;
  campaigns: readonly Campaign[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPublish?: (product: Product) => void;
  publishing?: boolean;
  commercialEditor?: ReactNode;
  editAccess?: ProductEditAccess;
  sectionEditors?: Partial<Record<"general" | "prices" | "inventory" | "commercial", ReactNode>>;
}

const PRICE_TIERS = [
  [1, "price_1"], [3, "price_3"], [12, "price_12"], [50, "price_50"], [100, "price_100"],
] as const;

const formatMoney = (value: number) => new Intl.NumberFormat("es-PE", {
  style: "currency", currency: "PEN", minimumFractionDigits: 2,
}).format(value);

const isValidPrice = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

function getImages(product: Product): string[] {
  const candidates = [product.img, ...(product.gallery?.split("|") ?? [])];
  return [...new Set(candidates.map(url => url.trim()).filter(Boolean))];
}

export default function ProductDetailDrawer({
  product, campaigns, open, onOpenChange, onPublish, publishing = false, commercialEditor, sectionEditors, editAccess,
}: ProductDetailDrawerProps) {
  const prefix = useId();
  const [tab, setTab] = useState<ProfileTab>("general");
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setTab("general");
    setExpanded(false);
  }, [product?.id, open]);

  useEffect(() => {
    setActiveImageIndex(0);
    setFailedImages(new Set());
  }, [product?.id, product?.img, product?.gallery, open]);

  if (!product) return null;

  const images = getImages(product);
  const selectedIndex = Math.min(activeImageIndex, Math.max(0, images.length - 1));
  const activeImage = images[selectedIndex];
  const primaryImage = product.img.trim();
  const activeFailed = !!activeImage && failedImages.has(activeImage);
  const presentation = resolveProductAdminPresentation(product);
  const operationalState = resolveProductAdminOperationalState(product, {
    imageLoadFailed: images.some(url => failedImages.has(url)),
  });
  const canPublish = Boolean(onPublish) && !["publicado", "published"].includes(String(product.status ?? "").trim().toLowerCase());
  const campaignNames = (product.campaigns ?? [])
    .map(id => campaigns.find(campaign => campaign.id === id))
    .filter((campaign): campaign is Campaign => Boolean(campaign));
  const priceTiers = PRICE_TIERS
    .map(([quantity, field]) => ({ quantity, price: product[field] }))
    .filter((tier): tier is { quantity: typeof PRICE_TIERS[number][0]; price: number } => isValidPrice(tier.price));

  const markFailed = (url: string) => setFailedImages(current => new Set([...current, url]));
  const moveImage = (offset: number) => {
    if (images.length > 0) setActiveImageIndex((selectedIndex + offset + images.length) % images.length);
  };
  const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (index + 1) % TABS.length; break;
      case "ArrowLeft": next = (index + TABS.length - 1) % TABS.length; break;
      case "Home": next = 0; break;
      case "End": next = TABS.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setTab(TABS[next].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  // Una denegación explícita nunca monta editores, incluso si el host envía un slot.
  const editBlocked = editAccess?.allowed === false;
  const blockedAction = (label: string) => editBlocked ? (
    <div className="product-detail-drawer__blockedAction">
      <button type="button" disabled className="wooly-button--neutral">
        <Lock size={15} aria-hidden="true" />{label}
      </button>
      <span>Solo lectura · consulta el diagnóstico de edición.</span>
    </div>
  ) : null;
  const panelProps = (id: ProfileTab) => ({
    id: `${prefix}-panel-${id}`,
    role: "tabpanel" as const,
    "aria-labelledby": `${prefix}-tab-${id}`,
    hidden: tab !== id,
    tabIndex: 0,
    className: "product-detail-drawer__panel",
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="product-detail-drawer !w-[min(100vw,760px)] !max-w-[760px]">
        <SheetHeader className="product-detail-drawer__header">
          <div className="product-detail-drawer__topline">
            <span className="product-detail-drawer__heading">Perfil del producto</span>
            <span className={`product-detail-drawer__status is-${presentation.policy.status}`}>
              <i aria-hidden="true" />{presentation.statusLabel}
            </span>
          </div>
          <SheetTitle>{product.title}</SheetTitle>
          {editAccess && (
            <span className={`product-detail-drawer__editState${editBlocked ? " is-blocked" : ""}`}>
              {editBlocked ? <Lock size={13} aria-hidden="true" /> : <Pencil size={13} aria-hidden="true" />}
              {editBlocked ? "Solo lectura" : "Edición habilitada en CORE TEST"}
            </span>
          )}
          <SheetDescription className="sr-only">Información y operaciones administrativas del producto</SheetDescription>
        </SheetHeader>

        <div className="product-detail-drawer__body">
          <section className={`product-detail-drawer__overview${expanded ? " is-expanded" : ""}`} aria-label="Resumen operativo">
            <div className="product-detail-drawer__gallery" role="group" aria-label="Galería del producto">
              <div className="product-detail-drawer__media">
                {activeImage && !activeFailed ? (
                  <img key={activeImage} src={activeImage} alt={product.title} onError={() => markFailed(activeImage)} />
                ) : (
                  <div role="img" aria-label={`Imagen no disponible para ${product.title}`}>
                    <Images size={24} aria-hidden="true" /><strong>Imagen no disponible</strong>
                  </div>
                )}
                {(expanded || (activeImage && !activeFailed)) && (
                  <button type="button" className="product-detail-drawer__expand" aria-label={expanded ? "Reducir imagen" : "Ampliar imagen"}
                    aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
                    {expanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
                  </button>
                )}
              </div>
              {images.length > 1 && (
                <>
                  <div className="product-detail-drawer__galleryNav">
                    <button type="button" aria-label="Imagen anterior" onClick={() => moveImage(-1)}><ChevronLeft size={17} aria-hidden="true" /></button>
                    <span aria-live="polite">{selectedIndex + 1} / {images.length}</span>
                    <button type="button" aria-label="Imagen siguiente" onClick={() => moveImage(1)}><ChevronRight size={17} aria-hidden="true" /></button>
                  </div>
                  <div className="product-detail-drawer__thumbnails" role="group" aria-label="Miniaturas de la galería">
                    {images.map((url, index) => (
                      <button key={url} type="button" aria-label={`Ver imagen ${index + 1}${url === primaryImage ? " (principal)" : ""}`}
                        aria-pressed={index === selectedIndex} onClick={() => setActiveImageIndex(index)}>
                        {failedImages.has(url) ? <Images size={16} aria-hidden="true" /> : (
                          <img src={url} alt="" loading="lazy" onError={() => markFailed(url)} />
                        )}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <p className="product-detail-drawer__galleryCount">{images.length} {images.length === 1 ? "imagen registrada" : "imágenes registradas"}</p>
            </div>

            <div className="product-detail-drawer__overviewData">
              <div className="product-detail-drawer__eyebrow">
                <code>{product.code?.trim() || "Sin código"}</code>
                <span className="product-detail-drawer__category">{product.category || "Sin categoría"}</span>
              </div>
              <div className={`product-detail-drawer__stock is-${presentation.stockTone}`}>
                <Package size={15} aria-hidden="true" /><span>Inventario</span>
                <strong>{presentation.stockLabel}</strong>
              </div>
              <section className="product-detail-drawer__quickPrices" aria-label="Precios comerciales del resumen">
                <h3>Precios comerciales</h3>
                {priceTiers.length > 0 || presentation.offerPriceLabel ? (
                  <div className="product-detail-drawer__quickPriceGrid">
                    {priceTiers.map(tier => (
                      <div key={tier.quantity} className={`product-detail-drawer__quickPrice${tier.quantity === 1 ? " is-unit" : ""}`}>
                        <span>{tier.quantity === 1 ? "1 unidad" : `${tier.quantity} unidades`}</span>
                        <strong>{formatMoney(tier.price)}</strong>
                      </div>
                    ))}
                    {presentation.offerPriceLabel && (
                      <div className="product-detail-drawer__quickPrice is-offer">
                        <span>Precio oferta</span><strong>{presentation.offerPriceLabel}</strong>
                      </div>
                    )}
                  </div>
                ) : <p>Sin precios registrados.</p>}
                {!isValidPrice(product.price_1) && priceTiers.length > 0 && <p>Precio unitario no disponible.</p>}
              </section>
              <dl className="product-detail-drawer__identity">
                <div><dt>Código de barras</dt><dd>{product.barcode?.trim() || "Sin asignar"}</dd></div>
                <div><dt>SUNAT</dt><dd>{product.sunatCode?.trim() || "Sin asignar"}</dd></div>
              </dl>
              <section className="product-detail-drawer__description">
                <h3>Descripción comercial</h3>
                <p>{product.description?.trim() || "Sin descripción comercial."}</p>
              </section>
              <div className="product-detail-drawer__operations">
                <strong>Operaciones</strong>
                {canPublish ? (
                  <button type="button" disabled={publishing} className="wooly-button--primary"
                    onClick={() => { onOpenChange(false); onPublish?.(product); }}>
                    <Send size={15} aria-hidden="true" />{publishing ? "Preparando publicación…" : "Publicar producto"}
                  </button>
                ) : <span>{presentation.policy.status === "publicado" ? "Producto publicado" : "Sin acciones disponibles"}</span>}
              </div>
            </div>
          </section>

          {editBlocked && editAccess && (
            <details className="product-detail-drawer__editDiagnostic">
              <summary><Lock size={14} aria-hidden="true" /> Diagnóstico de edición · {editAccess.blockers.length} {editAccess.blockers.length === 1 ? "condición" : "condiciones"}</summary>
              <ul aria-label="Condiciones que bloquean la edición">
                {editAccess.blockers.map(code => <li key={code}><code>{code}</code> {PRODUCT_EDIT_BLOCK_LABELS[code]}</li>)}
              </ul>
              <p>Diagnóstico local, sin credenciales ni solicitudes de escritura. CORE conserva la autorización final.</p>
            </details>
          )}
          <div className="product-detail-drawer__tabs" role="tablist" aria-label="Secciones del perfil">
            {TABS.map(({ id, label, Icon }, index) => (
              <button key={id} type="button" role="tab" id={`${prefix}-tab-${id}`}
                aria-selected={tab === id} aria-controls={`${prefix}-panel-${id}`}
                tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)} onKeyDown={event => handleTabKey(event, index)}>
                <Icon size={16} aria-hidden="true" />{label}
              </button>
            ))}
          </div>

          {/* Mantener paneles montados preserva formularios al cambiar de pestaña.
              Los editores siguen sujetos al gate original del padre. */}
          <div {...panelProps("general")}>
            <section className="product-detail-drawer__section">
              <h3>Gestión de datos generales</h3>
              {!editBlocked && !(sectionEditors?.general ?? commercialEditor) && <p>Los datos de identificación y descripción se muestran en el resumen. Edición no disponible en esta sesión.</p>}
            </section>
            {editBlocked ? blockedAction("Editar producto") : (sectionEditors?.general ?? commercialEditor)}
          </div>
          <div {...panelProps("prices")}>
            <section className="product-detail-drawer__section product-detail-drawer__prices">
              <h3>Listado de precios</h3>
              {priceTiers.length > 0 ? <div className="product-detail-drawer__priceList">
                {priceTiers.map(tier => <div key={tier.quantity} className="product-detail-drawer__priceRow"><span>Desde {tier.quantity} un.</span><strong>{formatMoney(tier.price)}</strong></div>)}
              </div> : <p>Este producto no tiene precios registrados.</p>}
              {presentation.offerPriceLabel && <p>Oferta registrada en catálogo: {presentation.offerPriceLabel}</p>}
            </section>
            {editBlocked ? blockedAction("Editar precios") : sectionEditors?.prices}
          </div>
          <div {...panelProps("inventory")}>
            <section className="product-detail-drawer__section">
              <h3>Disponibilidad e inventario</h3>
              <p>Stock registrado: {typeof product.stock === "number" && Number.isFinite(product.stock) ? product.stock : "Sin saldo informado"}</p>
              <p>Consulta de existencias y disponibilidad comercial.</p>
            </section>
            {editBlocked ? blockedAction("Editar inventario") : sectionEditors?.inventory}
          </div>
          <div {...panelProps("media")}>
            <section className="product-detail-drawer__section">
              <h3>Medios</h3>
              <p>{primaryImage ? failedImages.has(primaryImage) ? "La imagen principal no está disponible." : "Imagen principal registrada." : "Sin imagen principal."}</p>
              <p>{product.gallery?.trim() ? "Galería registrada." : "Sin galería adicional."}</p>
              <p>Consulta de imágenes registradas. La administración multimedia se habilitará cuando sus contratos estén certificados.</p>
            </section>
          </div>
          <div {...panelProps("commercial")}>
            <section className="product-detail-drawer__section">
              <h3>Información adicional</h3>
              <dl className="product-detail-drawer__identity"><div><dt>Prioridad</dt><dd>{product.priority ?? "No especificada"}</dd></div></dl>
            </section>
            <section className="product-detail-drawer__section">
              <h3>Campañas</h3>
              {campaignNames.length > 0 ? <div className="product-detail-drawer__campaigns">{campaignNames.map(campaign => <span key={campaign.id}>{campaign.name}</span>)}</div> : <p>Sin campañas asociadas.</p>}
            </section>
            <section className="product-detail-drawer__section">
              <h3>Etiquetas comerciales</h3>
              {product.badges?.length ? <div className="product-detail-drawer__campaigns">{product.badges.map((badge, index) => <span key={`${badge}-${index}`}>{badge}</span>)}</div> : <p>Sin etiquetas registradas.</p>}
            </section>
            {editBlocked ? blockedAction("Editar merchandising") : sectionEditors?.commercial}
          </div>
          <div {...panelProps("publication")}>
            <section className="product-detail-drawer__section">
              <h3>Estado de publicación</h3>
              <p>{presentation.statusLabel}</p>
              <h3>Observaciones</h3>
              {operationalState.observations.length > 0 ? <div className="product-detail-drawer__badges">{operationalState.observations.map(observation => <span key={observation}>{observation}</span>)}</div> : <p>Sin observaciones comerciales.</p>}
              <p>La publicación conserva el flujo de revisión y autorización existente de CORE.</p>
            </section>
          </div>
        </div>

        <footer className="product-detail-drawer__footer">
          <button type="button" className="wooly-button--neutral" onClick={() => onOpenChange(false)}>Cerrar</button>
        </footer>
      </SheetContent>
    </Sheet>
  );
}
