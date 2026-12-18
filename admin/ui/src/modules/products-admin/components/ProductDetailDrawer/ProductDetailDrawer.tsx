import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, Images, Package, Tag, Send, Boxes, Megaphone, Upload, Maximize2, Minimize2, Lock, Pencil, X, ClipboardCheck, AlertCircle, Eye, ShoppingCart } from "lucide-react";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Campaign, Product } from "@wooly/contracts/types/product";
import { resolveProductAdminPresentation } from "@/modules/products-admin/presentation/ProductAdminPresentation";
import { resolveProductAdminOperationalState } from "@/modules/products-admin/domain/ProductAdminOperationalState";

import { PRODUCT_EDIT_BLOCK_LABELS, type ProductEditAccess } from "../../domain/ProductEditAccess";
import { resolveProductProfileMedia } from "../../domain/ProductProfileMedia";
import { VOLUME_PRICES } from "@wooly/contracts/domain/volumePricing/VolumePricingConfig";
import { ProfileEditorProvider, useProfileCoordinator } from "./ProfileEditorCoordinator";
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
  initialTab?: ProfileTab;
  campaigns: readonly Campaign[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPublish?: (product: Product) => void;
  publishing?: boolean;
  commercialEditor?: ReactNode;
  editAccess?: ProductEditAccess;
  sectionEditors?: Partial<Record<"general" | "prices" | "inventory" | "commercial", ReactNode>>;
}

const PRICE_TIERS = VOLUME_PRICES.map(tier => ({ quantity: tier.qty, field: tier.key }));

const formatMoney = (value: number) => new Intl.NumberFormat("es-PE", {
  style: "currency", currency: "PEN", minimumFractionDigits: 2,
}).format(value);

const isValidPrice = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

export default function ProductDetailDrawer(props: ProductDetailDrawerProps) {
  return <ProfileEditorProvider key={`${props.product?.id ?? "none"}:${props.open}`}><ProductDetailDrawerContent {...props} /></ProfileEditorProvider>;
}

function ProductDetailDrawerContent({
  initialTab = "general", product, campaigns, open, onOpenChange, onPublish, publishing = false, commercialEditor, sectionEditors, editAccess,
}: ProductDetailDrawerProps) {
  const prefix = useId();
  const coordination = useProfileCoordinator();
  const pendingWrite = coordination?.active != null;
  const dirtyCount = coordination?.dirtyCount ?? 0;
  const [tab, setTab] = useState<ProfileTab>(initialTab);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const [expanded, setExpanded] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const viewerTrigger = useRef<HTMLButtonElement | null>(null);
  const images = product ? resolveProductProfileMedia(product) : [];
  const mediaSignature = JSON.stringify(images.map(item => [item.key, item.url, item.thumbnailUrl, item.primary]));

  useEffect(() => {
    setTab(initialTab);
    setExpanded(false);
    setViewerOpen(false);
  }, [product?.id, open, initialTab]);

  useEffect(() => {
    setActiveImageIndex(0);
    setFailedImages(new Set());
    setViewerOpen(false);
  }, [product?.id, mediaSignature, open]);

  if (!product) return null;

  const selectedIndex = Math.min(activeImageIndex, Math.max(0, images.length - 1));
  const activeItem = images[selectedIndex];
  const activeImage = activeItem?.url;
  const primaryItem = images.find(item => item.primary);
  const primaryImage = primaryItem?.url;
  const activeFailed = !!activeItem && failedImages.has(activeItem.key);
  const presentation = resolveProductAdminPresentation(product);
  const operationalState = resolveProductAdminOperationalState(product, {
    imageLoadFailed: images.some(item => !item.url || failedImages.has(item.key)),
  });
  const alreadyPublished = ["publicado", "published"].includes(String(product.status ?? "").trim().toLowerCase());
  const canPublish = Boolean(onPublish) && !alreadyPublished;
  const requestClose = (next: boolean) => {
    if (!next) {
      if (coordination?.hasPending()) return;
      if (coordination?.hasChanges() && !window.confirm("Hay cambios sin guardar. ¿Cerrar el perfil y descartarlos?")) return;
    }
    onOpenChange(next);
  };
  const requestPublicationReview = () => {
    if (!canPublish || publishing || coordination?.hasPending() || coordination?.hasChanges()) return;
    onOpenChange(false);
    onPublish?.(product);
  };
  const campaignRelations = [...new Set(product.campaigns ?? [])].map(id => ({
    id, campaign: campaigns.find(campaign => campaign.id === id),
  }));
  const priceTiers = PRICE_TIERS
    .map(({quantity, field}) => ({ quantity, price: product[field] }))
    .filter((tier): tier is { quantity: typeof VOLUME_PRICES[number]["qty"]; price: number } => isValidPrice(tier.price));

  const unitTier = priceTiers.find(tier => tier.quantity === 1);
  const volumeTiers = priceTiers.filter(tier => tier.quantity !== 1);
  const discount = presentation.offerPriceLabel && unitTier && isValidPrice(product.price_offer)
    ? ((unitTier.price - product.price_offer) / unitTier.price * 100).toFixed(1) : null;
  const markFailed = (key: string) => setFailedImages(current => new Set([...current, key]));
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
    <Sheet open={open} onOpenChange={requestClose}>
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
                {activeItem && activeImage && !activeFailed ? (
                  <img key={activeItem.key + ":" + activeImage} src={activeImage} alt={activeItem.asset?.altText.trim() || product.title} onError={() => markFailed(activeItem.key)} />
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
                    {images.map((item, index) => (
                      <button key={item.key} type="button" aria-label={`Ver imagen ${index + 1}${item.primary ? " (principal)" : ""}`}
                        aria-pressed={index === selectedIndex} onClick={() => setActiveImageIndex(index)}>
                        {!item.url || failedImages.has(item.key) ? <Images size={16} aria-hidden="true" /> : (
                          <img key={item.thumbnailUrl ?? item.url} src={item.thumbnailUrl ?? item.url} alt="" loading="lazy" onError={event => {
                            const img = event.currentTarget;
                            if (item.thumbnailUrl && img.getAttribute("src") !== item.url) {
                              img.src = item.url;
                            } else markFailed(item.key);
                          }} />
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
                <span>Código</span>
                <code>{product.code?.trim() || "Sin código"}</code>
              </div>
              <section className="product-detail-drawer__quickPrices" aria-label="Precios comerciales del resumen">
                <h3>Precios comerciales</h3>
                {priceTiers.length > 0 || presentation.offerPriceLabel ? (
                  <>
                    {unitTier && <div className="product-detail-drawer__featuredPrices">
                      <div className="product-detail-drawer__quickPrice is-unit">
                        <span>1 unidad</span><strong>{formatMoney(unitTier.price)}</strong>
                      </div>
                      {presentation.offerPriceLabel && <div className="product-detail-drawer__quickPrice is-offer">
                        <span><Tag size={12} aria-hidden="true" /> Precio oferta</span><strong>{presentation.offerPriceLabel}</strong>
                        {discount !== null && <small>Descuento del {discount}%</small>}
                      </div>}
                    </div>}
                    {volumeTiers.length > 0 && <>
                      <span className="product-detail-drawer__volumeLabel">Precios por volumen</span>
                      <div className="product-detail-drawer__quickPriceGrid">
                        {volumeTiers.map(tier => <div key={tier.quantity} className="product-detail-drawer__quickPrice">
                          <span>{tier.quantity} unidades</span><strong>{formatMoney(tier.price)}</strong>
                        </div>)}
                      </div>
                    </>}
                  </>
                ) : <p>Sin precios registrados.</p>}
                {!isValidPrice(product.price_1) && priceTiers.length > 0 && <p>Precio unitario no disponible.</p>}
              </section>
              <section className="product-detail-drawer__generalData" aria-label="Datos generales del resumen">
                <h3>Datos generales</h3>
                <dl className="product-detail-drawer__identity">
                  <div><dt>Categoría</dt><dd>{product.category || "Sin categoría"}</dd></div>
                  <div><dt>Código de barras</dt><dd>{product.barcode?.trim() || "Sin asignar"}</dd></div>
                  <div><dt>SUNAT</dt><dd>{product.sunatCode?.trim() || "Sin asignar"}</dd></div>
                </dl>
                <div className={`product-detail-drawer__stock is-${presentation.stockTone}`}>
                  <Package size={15} aria-hidden="true" /><span>Inventario</span>
                  <strong>{presentation.stockLabel}</strong>
                </div>
              </section>
            </div>
            <section className="product-detail-drawer__description" aria-label="Descripción comercial del resumen">
              <h3>Descripción comercial</h3>
              <p>{product.description?.trim() || "Sin descripción comercial."}</p>
            </section>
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
              <div className="product-profile-commercial__heading">
                <h3>Listado de precios</h3>
                <a className="wooly-button--secondary" target="_blank" rel="noopener noreferrer"
                  href={`/admin/ofertas?producto=${encodeURIComponent(product.id)}`}>
                  <Tag size={14} aria-hidden="true" /> Ver ofertas ↗
                </a>
              </div>
              {unitTier && <div className="product-detail-drawer__featuredPrices">
                <div className="product-detail-drawer__priceRow is-unit"><span>Desde 1 un.</span><strong>{formatMoney(unitTier.price)}</strong></div>
                {presentation.offerPriceLabel && <div className="product-detail-drawer__priceOffer">
                  <span><Tag size={12} aria-hidden="true" /> Oferta registrada en catálogo</span><strong>{presentation.offerPriceLabel}</strong>
                  {discount !== null && <small>Descuento del {discount}%</small>}
                </div>}
              </div>}
              {volumeTiers.length > 0 && <>
                <span className="product-detail-drawer__volumeLabel">Precios por volumen</span>
                <div className="product-detail-drawer__priceList">
                  {volumeTiers.map(tier => <div key={tier.quantity} className="product-detail-drawer__priceRow"><span>Desde {tier.quantity} un.</span><strong>{formatMoney(tier.price)}</strong></div>)}
                </div>
              </>}
              {priceTiers.length === 0 && <p>Este producto no tiene precios registrados.</p>}
              {!unitTier && volumeTiers.length > 0 && <p>Precio unitario no disponible.</p>}
            </section>
            {editBlocked ? blockedAction("Editar precios") : sectionEditors?.prices}
          </div>
          <div {...panelProps("inventory")}>
            <section className="product-detail-drawer__section">
              <h3>Disponibilidad e inventario</h3>
              <p>{presentation.stockLabel}</p>
              {presentation.inventoryTotals && (
                <p>Existencias físicas: {presentation.inventoryTotals.onHand} · Reservadas: {presentation.inventoryTotals.reserved}</p>
              )}
            </section>
            {editBlocked ? blockedAction("Editar inventario") : sectionEditors?.inventory}
          </div>
          <div {...panelProps("media")}>
            <section className="product-detail-drawer__section">
              <div className="product-profile-media__heading">
                <h3>Galería de imágenes · {images.length}</h3>
                <span><Lock size={12} aria-hidden="true" /> Multimedia · Solo lectura</span>
              </div>
              <div className="product-profile-media__summary">
                <span>{primaryItem ? !primaryImage || failedImages.has(primaryItem.key) ? "La imagen principal no está disponible." : "Imagen principal registrada." : "Sin imagen principal."}</span>
                <span>{images.some(item => !item.primary) ? "Galería registrada." : "Sin galería adicional."}</span>
                {images.some(item => !item.url || failedImages.has(item.key)) && (
                  <span className="is-warning">{images.filter(item => !item.url || failedImages.has(item.key)).length} imagen(es) con fallo observado</span>
                )}
              </div>
              {images.length > 0 ? (
                <>
                  <div className="product-profile-media__grid" role="group" aria-label="Imágenes asociadas">
                    {images.map((item, index) => (
                      <button key={item.key} type="button" className="product-profile-media__item"
                        aria-label={`Ver imagen ${index + 1}${item.primary ? " principal" : ""} en pantalla completa`}
                        aria-current={selectedIndex === index ? "true" : undefined}
                        onClick={event => {
                          viewerTrigger.current = event.currentTarget;
                          setActiveImageIndex(index);
                          setViewerOpen(true);
                        }}>
                        <div className="product-profile-media__tile">
                          {!item.url || failedImages.has(item.key) ? <Images size={24} aria-hidden="true" /> : (
                            <img key={item.thumbnailUrl ?? item.url} src={item.thumbnailUrl ?? item.url} alt="" loading="lazy" onError={event => {
                              if (item.thumbnailUrl && event.currentTarget.getAttribute("src") !== item.url) event.currentTarget.src = item.url;
                              else markFailed(item.key);
                            }} />
                          )}
                          <span className="product-profile-media__expandIcon"><Maximize2 size={15} aria-hidden="true" /></span>
                        </div>
                        <div className="product-profile-media__itemData">
                          <strong>{item.primary ? "Principal" : `Imagen ${index + 1}`}</strong>
                          {!item.url || failedImages.has(item.key) ? <span>Fallo de carga</span> : null}
                        </div>
                      </button>
                    ))}
                  </div>
                  <p className="product-profile-media__hint">Selecciona una imagen para verla en pantalla completa.</p>
                </>
              ) : <p>No hay imágenes registradas para este producto.</p>}
              {activeItem && (
                <details className="product-profile-media__detail">
                  <summary>Información técnica · imagen {selectedIndex + 1}/{images.length}</summary>
                  <p>{product.media !== undefined ? "Origen: relaciones multimedia de CORE." : "Origen: campos legacy de catálogo; sin metadatos canónicos."}</p>
                  <dl className="product-detail-drawer__identity">
                    <div><dt>Relación</dt><dd>{activeItem.primary ? "Principal" : "Galería"}</dd></div>
                    {activeItem.asset ? <>
                      <div><dt>ID del activo</dt><dd>{activeItem.asset.assetId}</dd></div>
                      <div><dt>Origen</dt><dd>{activeItem.asset.origin === "MEDIA_ASSET" ? "Activo multimedia CORE" : `Enlace temporal · ${activeItem.asset.temporarySource ?? "Origen no informado"}`}</dd></div>
                      <div><dt>Rol</dt><dd>{activeItem.asset.role || "No informado"}</dd></div>
                      <div><dt>Posición CORE</dt><dd>{activeItem.asset.position}</dd></div>
                      <div><dt>Estado CORE</dt><dd>{activeItem.asset.assetStatus}</dd></div>
                      <div><dt>Texto alternativo</dt><dd>{activeItem.asset.altText || "No informado"}</dd></div>
                    </> : <div><dt>Activo CORE</dt><dd>No informado en contrato legacy</dd></div>}
                  </dl>
                </details>
              )}
            </section>
          </div>
          <div {...panelProps("commercial")}>
            {editBlocked ? blockedAction("Editar merchandising") : sectionEditors?.commercial}
            <section className="product-detail-drawer__section product-profile-commercial">
              <h3>Resumen comercial</h3>
              <div className="product-profile-commercial__metrics">
                <div><span>Prioridad</span><strong>{product.priority ?? "No informada"}</strong></div>
                <div><span>Campañas asociadas</span><strong>{campaignRelations.length}</strong></div>
                <div><span>Etiquetas registradas</span><strong>{product.badges?.length ?? 0}</strong></div>
              </div>
              <div className="product-profile-commercial__heading"><h3>Campañas</h3><span><Lock size={12} aria-hidden="true" /> Consulta</span></div>
              {campaignRelations.length ? <div className="product-detail-drawer__campaigns">
                {campaignRelations.map(({ id, campaign }) => <span key={id}>{campaign?.name ?? `Campaña sin datos: ${id}`}</span>)}
              </div> : <p>Sin campañas asociadas.</p>}
              <h3>Etiquetas registradas</h3>
              {product.badges?.length ? <div className="product-detail-drawer__campaigns">{product.badges.map((badge, index) => <span key={`${badge}-${index}`}>{badge}</span>)}</div> : <p>Sin etiquetas registradas.</p>}
            </section>
          </div>
          <div {...panelProps("publication")}>
            <section className="product-detail-drawer__section product-profile-publication">
              <div className="product-profile-publication__heading">
                <h3>Estado de publicación</h3>
                <span className={`product-detail-drawer__status is-${presentation.policy.status}`}>
                  <i aria-hidden="true" />{presentation.statusLabel}
                </span>
              </div>
              <div className="product-profile-publication__metrics" aria-label="Estado según catálogo cargado">
                <div><span><Eye size={14} aria-hidden="true" /> Visibilidad comercial</span><strong>{presentation.policy.isPubliclyVisible ? "Visible según catálogo" : "No visible según catálogo"}</strong></div>
                <div><span><ShoppingCart size={14} aria-hidden="true" /> Compra</span><strong>{presentation.policy.isPurchasable ? "Disponible" : presentation.policy.isConsultOnly ? "Solo consulta" : "No disponible"}</strong></div>
              </div>
              <p>Estado derivado del catálogo cargado; no verifica la disponibilidad del sitio público ni sustituye la revisión de CORE.</p>
              <section className="product-profile-publication__observations" aria-label="Observaciones del catálogo">
                <div className="product-profile-publication__heading">
                  <h3><AlertCircle size={15} aria-hidden="true" /> Observaciones del catálogo</h3>
                  <span>{operationalState.observations.length}</span>
                </div>
                {operationalState.observations.length > 0 ? (
                  <div className="product-detail-drawer__badges">{operationalState.observations.map(observation => <span key={observation}>{observation}</span>)}</div>
                ) : <p>Sin observaciones comerciales.</p>}
                <p>Estos indicadores son informativos. No constituyen una aprobación de publicación.</p>
              </section>
              <section className="product-profile-publication__review" aria-label="Revisión oficial de CORE">
                <h3><ClipboardCheck size={16} aria-hidden="true" /> Revisión oficial de CORE</h3>
                {alreadyPublished ? (
                  <p>El catálogo registra este producto como publicado. No se ofrece una segunda publicación desde este perfil.</p>
                ) : (
                  <>
                    <p>Consulta los requisitos, bloqueos y advertencias vigentes en CORE antes de confirmar la publicación.</p>
                    <ol><li>Consultar requisitos en CORE.</li><li>Revisar advertencias y confirmaciones obligatorias.</li><li>Confirmar la publicación, si CORE la permite.</li></ol>
                    <div className="product-profile-publication__actions">
                      <button type="button" className="wooly-button--primary" disabled={!canPublish || publishing || pendingWrite || dirtyCount > 0} onClick={requestPublicationReview}>
                        {publishing ? "Revisión en curso…" : <><Send size={15} aria-hidden="true" /> Revisar publicación</>}
                      </button>
                      {!canPublish && <span><Lock size={13} aria-hidden="true" /> Revisión no disponible en esta sesión o estado operativo.</span>}
                    </div>
                  </>
                )}
              </section>
            </section>
          </div>
        </div>

        <footer className="product-detail-drawer__footer">
          <span className="product-detail-drawer__footerState" aria-live="polite">{pendingWrite ? "Guardado en curso · espera la respuesta de CORE" : dirtyCount > 0 ? `${dirtyCount} sección(es) con cambios sin guardar` : ""}</span>
          <button type="button" className="wooly-button--neutral" disabled={pendingWrite} onClick={() => requestClose(false)}>Cerrar</button>
        </footer>
        <Dialog.Root open={open && viewerOpen && !!activeItem} onOpenChange={setViewerOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="product-profile-media-viewer__overlay" />
            <Dialog.Content className="product-profile-media-viewer wooly-product-dialog"
              onCloseAutoFocus={event => {
                if (open && viewerTrigger.current?.isConnected) {
                  event.preventDefault();
                  viewerTrigger.current.focus();
                }
              }}
              onKeyDown={event => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  moveImage(event.key === "ArrowLeft" ? -1 : 1);
                }
              }}>
              <header className="product-profile-media-viewer__header">
                <div>
                  <Dialog.Title>Visor de imágenes</Dialog.Title>
                  <Dialog.Description>{product.title}</Dialog.Description>
                </div>
                <Dialog.Close className="product-profile-media-viewer__button" aria-label="Cerrar visor">
                  <X size={22} aria-hidden="true" />
                </Dialog.Close>
              </header>
              <div className="product-profile-media-viewer__stage">
                {activeItem && activeImage && !activeFailed ? (
                  <img key={activeItem.key + ":" + activeImage} src={activeImage}
                    alt={activeItem.asset?.altText.trim() || product.title} onError={() => markFailed(activeItem.key)} />
                ) : <div role="img" aria-label="Imagen no disponible"><Images size={36} aria-hidden="true" /><span>Imagen no disponible</span></div>}
              </div>
              <footer className="product-profile-media-viewer__controls">
                <button type="button" className="product-profile-media-viewer__button" aria-label="Anterior en visor"
                  disabled={images.length < 2} onClick={() => moveImage(-1)}><ChevronLeft size={22} aria-hidden="true" /></button>
                <span aria-live="polite">{selectedIndex + 1} / {images.length}{activeItem?.primary ? " · Principal" : ""}</span>
                <button type="button" className="product-profile-media-viewer__button" aria-label="Siguiente en visor"
                  disabled={images.length < 2} onClick={() => moveImage(1)}><ChevronRight size={22} aria-hidden="true" /></button>
              </footer>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </SheetContent>
    </Sheet>
  );
}
