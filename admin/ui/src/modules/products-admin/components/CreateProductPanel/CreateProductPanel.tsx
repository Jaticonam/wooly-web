import { useRef, useState, type FormEvent } from "react";
import { Lock, Package, Tag, Plus, CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import AdminModal from "@/modules/admin/components/AdminModal/AdminModal";
import ProductCodeImageMatches from "./ProductCodeImageMatches";
import {
  jungCoreProductCreation,
  type CreatedCanonicalProduct,
  type CreationIdentityReview,
  type ProductCreationOptions,
  type ProductCreationProvider,
} from "../../integrations/jungCore/JungCoreProductCreation";
import { normalizeCreationName, validateCreationIdentity } from "../../domain/ProductCreationValidation";
import "./CreateProductPanel.css";

import {
  quantities,
  ProductIdentityFields,
  ProductPriceFields,
} from "./ProductCommercialFields";

export default function CreateProductPanel({
  provider = jungCoreProductCreation,
  access,
  onOpenExisting,
  onCreated,
}: {
  provider?: ProductCreationProvider;
  access?: { allowed: boolean; reason: string; canContinue?: boolean };
  onOpenExisting?: (id: string) => boolean;
  onCreated?: (product: CreatedCanonicalProduct) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ProductCreationOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedCanonicalProduct | null>(null);
  const [openingProfile, setOpeningProfile] = useState(false);
  const [handoffError, setHandoffError] = useState("");
  const [showAdditional, setShowAdditional] = useState(false);
  const [code, setCode] = useState("");
  const [barcode, setBarcode] = useState("");
  const [sunatCode, setSunatCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [prices, setPrices] = useState<Record<number, string>>({});
  const pending = useRef(false);
  const loadGeneration = useRef(0);
  const [uncertain, setUncertain] = useState(false);
  const [review, setReview] = useState<CreationIdentityReview | null>(null);
  const [recovery, setRecovery] = useState<CreationIdentityReview | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState("");
  const currentReview = review && review.query.code === code.trim() &&
    (review.query.barcode || "") === barcode.trim() ? review : null;
  const hasConflict = !!currentReview?.matches.length;
  const canAcknowledge = !!recovery?.pending && recovery.matches.length === 1 &&
    recovery.matches[0].code === recovery.pending.code &&
    recovery.matches[0].barcode === (recovery.pending.barcode || null);
  const dirty = [code, barcode, sunatCode, name, description, categoryId, ...Object.values(prices)].some(value => value.trim() !== "");
  const allowed = access?.allowed ?? true;
  const identityErrors = validateCreationIdentity({ code, barcode, sunatCode, name, description, categoryId });
  const validIdentity = !Object.values(identityErrors).some(Boolean) && !!options?.categories.some(category => category.id === categoryId);
  const identityMessages = Object.entries(identityErrors).filter(([field, message]) => !!message &&
    ({ code, barcode, sunatCode, name, description, categoryId }[field as keyof typeof identityErrors].length > 0));
  const hasPrices = quantities.some(quantity => !!prices[quantity]?.trim());
  const validPrices = !hasPrices || (
    options?.priceLists.length === 1 && !!prices[1]?.trim() &&
    quantities.every(quantity => {
      const raw = prices[quantity]?.trim() ?? "";
      const amount = Number(raw);
      return !raw || (/^\d+(?:\.\d{1,2})?$/.test(raw) && Number.isFinite(amount) && amount > 0 && amount <= 9999999999.99);
    })
  );

  async function loadOptions() {
    const generation = ++loadGeneration.current;
    setLoading(true);
    setError("");
    setOptions(null);
    try {
      const data = await provider.loadOptions();
      const unresolved = provider.recoverPending ? await provider.recoverPending(data.id) : null;
      if (generation === loadGeneration.current) {
        setOptions(data);
        setRecovery(unresolved);
        if (unresolved?.pending) setUncertain(true);
      }
    } catch (cause) {
      if (generation === loadGeneration.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "No se pudieron cargar las categorías de CORE.",
        );
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  }

  function start() {
    if (!allowed || pending.current) return;
    setCode(""); setBarcode(""); setSunatCode("");
    setName("");
    setDescription("");
    setCategoryId("");
    setPrices({});
    setCreated(null);
    setHandoffError("");
    setShowAdditional(false);
    setUncertain(false);
    setReview(null);
    setRecovery(null);
    setCheckMessage("");
    setOpen(true);
    void loadOptions();
  }
  function close() {
    if (pending.current) return;
    if (!created && (dirty || uncertain) && !window.confirm(uncertain ? "El resultado del alta no está confirmado. Verifica el código en CORE antes de repetirla. ¿Cerrar el formulario?" : "Hay datos sin guardar. ¿Cerrar y descartar el alta?")) return;
    loadGeneration.current += 1;
    setOpen(false);
  }

  async function recover() {
    if (!allowed || !options || !provider.recoverPending || pending.current) return;
    pending.current = true;
    setChecking(true);
    setCheckMessage("");
    try {
      const result = await provider.recoverPending(options.id);
      setRecovery(result);
      if (!result?.pending) setCheckMessage("No se encontró un intento local. Verifica el código en CORE antes de iniciar otra alta.");
      else setUncertain(true);
    } catch {
      setCheckMessage("No se pudo conciliar el intento. Sigue bloqueado; consulta CORE nuevamente.");
    } finally {
      pending.current = false;
      setChecking(false);
    }
  }

  async function acknowledge() {
    if (!allowed || !options || !provider.acknowledgePending || !recovery?.pending || !canAcknowledge || pending.current) return;
    if (!window.confirm("CORE registra esa identidad. ¿Reconocer la coincidencia y liberar el bloqueo local? Esto no confirma el POST anterior.")) return;
    pending.current = true;
    setChecking(true);
    try {
      await provider.acknowledgePending(options.id, recovery.pending.attemptId);
      setReview(recovery);
      setRecovery(null);
      setUncertain(false);
      setError("");
      setCheckMessage("Identidad existente reconocida. El intento anterior no se declara exitoso.");
    } catch {
      setCheckMessage("La coincidencia no pudo confirmarse. El alta permanece bloqueada.");
    } finally {
      pending.current = false;
      setChecking(false);
    }
  }

  function openExisting(id: string) {
    if (!allowed || pending.current || !onOpenExisting) return;
    if (dirty && !window.confirm("¿Abrir el producto existente y descartar los datos del formulario?")) return;
    if (!onOpenExisting(id)) {
      setCheckMessage("El producto no está disponible en el explorador actual. Actualiza Productos o consulta CORE si está archivado.");
      return;
    }
    loadGeneration.current += 1;
    setOpen(false);
  }

  function renderMatches(result: CreationIdentityReview) {
    return result.matches.map(match => <div key={match.id} className="wooly-create-product__match">
      <strong>{match.name}</strong>
      <span>Código: {match.code ?? "Sin código"} · Barras: {match.barcode ?? "Sin código de barras"} · Estado: {match.status}</span>
      <span>Coincide por {match.matchedBy.map(field => field === "code" ? "código" : "código de barras").join(" y ")}</span>
      {onOpenExisting && match.status !== "ARCHIVED" && <button type="button" className="wooly-button--neutral" disabled={!allowed || checking || submitting} onClick={() => openExisting(match.id)}>Abrir producto existente</button>}
    </div>);
  }

  // El alta confirmada nunca vuelve al formulario de escritura, incluso si falla la recarga.
  async function continueToProfile(product: CreatedCanonicalProduct) {
    if (!onCreated) return;
    setOpeningProfile(true);
    setHandoffError("");
    try {
      if (await onCreated(product)) {
        loadGeneration.current += 1;
        setOpen(false);
      } else {
        setHandoffError("Alta confirmada. No se pudo abrir el perfil. Reintenta la consulta.");
      }
    } catch {
      setHandoffError("Alta confirmada. No se pudo actualizar el catálogo. Reintenta la consulta.");
    } finally {
      setOpeningProfile(false);
    }
  }

  async function retryProfile() {
    if (!created || pending.current || !(access?.canContinue ?? allowed)) return;
    pending.current = true;
    try { await continueToProfile(created); }
    finally { pending.current = false; }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !options || uncertain || !allowed || hasConflict || created) return;
    if (
      !validIdentity
    ) {
      setError("Ingresa un código, un nombre y selecciona una categoría de CORE.");
      return;
    }
    const tiers = quantities
      .filter((quantity) => prices[quantity]?.trim())
      .map((minimumQuantity) => ({
        minimumQuantity,
        unitPrice: Number(prices[minimumQuantity]),
      }));
    if (
      !validPrices
    ) {
      setError(
        "Los precios deben ser positivos, con hasta 2 decimales, e incluir el precio por 1 unidad y una lista válida.",
      );
      return;
    }
    pending.current = true;
    setSubmitting(true);
    setError("");
    setCheckMessage("");
    try {
      // Consulta visible solo si hay conflicto. El proveedor repite su preflight justo antes del POST.
      if (provider.checkIdentity) {
        let result: CreationIdentityReview;
        try {
          result = await provider.checkIdentity({ brandId: options.id, code: code.trim(), barcode: barcode.trim() || undefined });
        } catch {
          setError("No se pudo verificar la identidad en CORE. Reintenta la consulta.");
          return;
        }
        setReview(result);
        if (result.pending) {
          setUncertain(true);
          return;
        }
        if (result.matches.length) return;
      }
      const result = await provider.create({
        code: code.trim(), barcode: barcode.trim(), sunatCode: sunatCode.trim(),
        name: normalizeCreationName(name),
        description: description.trim(),
        brandId: options.id,
        categoryId,
        ...(tiers.length ? { tiers } : {}),
      });
      if (!result.id?.trim() || result.status !== "DRAFT" || result.brandId !== options.id ||
          result.categoryId !== categoryId || result.code !== code.trim() || result.name !== normalizeCreationName(name)) {
        setUncertain(true);
        throw new Error("CORE no confirmó la identidad esperada. Verifica el código antes de repetir el alta.");
      }
      setCreated(result);
      await continueToProfile(result);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "No se pudo crear el producto.";
      // Un error ambiguo posterior al POST no autoriza un segundo envío.
      if (!/^(ALTA_BLOQUEADA:|CORE rechazó los datos|WOOLY_ADMIN_PRODUCT_CREATE_HTTP_(400|401|403|409|422)(?!\d)|Categoría inválida)/.test(detail)) {
        setUncertain(true);
      }
      setError(detail);
      // Un intento persistente se consulta explícitamente, nunca se reenvía.
      if (detail.includes("alta pendiente") || detail.includes("Revisa altas pendientes")) setUncertain(true);
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="products-admin-page__syncButton"
        onClick={start}
        disabled={!allowed}
        title={!allowed ? access?.reason : undefined}
        aria-label="+ Crear producto"
      >
        <Plus size={16} aria-hidden="true" /> Crear producto
      </button>
      {open && (
        <AdminModal
          open
          title="Crear producto"
          size="drawer-wide"
          onClose={close}
        >
          {created ? (
            <div className="create-product-panel wooly-create-product create-product-panel--success" role="status">
              <div className="create-product-panel__successIcon" aria-hidden="true"><CheckCircle2 size={25} /></div>
              <h3>Producto creado correctamente</h3>
              <p>{created.name}</p>
              <p>Código: <strong>{created.code}</strong></p>
              <p>Estado: {created.status}</p>
              {openingProfile ? <p>Actualizando catálogo y abriendo perfil…</p> : handoffError ? <p role="alert" className="create-product-panel__error">{handoffError}</p> : <p>Alta confirmada en CORE.</p>}
              <div className="create-product-panel__actions">
                <button type="button" disabled={openingProfile} onClick={close}>Cerrar</button>
                {onCreated && <button type="button" className="wooly-button--primary" disabled={openingProfile || !(access?.canContinue ?? allowed)} onClick={() => void retryProfile()}>{handoffError ? "Reintentar consulta" : "Abrir perfil"}</button>}
              </div>
            </div>
          ) : (
            <form
              className="create-product-panel wooly-create-product"
              onSubmit={(event) => void submit(event)}
              aria-busy={loading || submitting || checking}
            >
              {!allowed && <p role="alert" className="wooly-create-product__warning">{access?.reason}</p>}
              {loading && (
                <p role="status" className="create-product-panel__notice">
                  Cargando categorías y configuración de CORE...
                </p>
              )}
              {error && <p role="alert" className="create-product-panel__error">{error}</p>}
              {uncertain && <section className="wooly-create-product__identityReview" aria-label="Recuperación de alta">
                <p className="wooly-create-product__warning" role="status"><Lock size={15} aria-hidden="true" /> Resultado no confirmado. Verifica la existencia del código en CORE antes de repetir el alta.</p>
                {recovery?.pending && <>
                  <p>Intento pendiente: {recovery.pending.code} · {recovery.pending.barcode || "Sin código de barras"}</p>
                  {recovery.matches.length ? renderMatches(recovery) : <p>No se encontró coincidencia en WOOLY TEST. No se confirma que el POST haya fallado; solicita revisión en CORE.</p>}
                  {canAcknowledge && <button type="button" className="wooly-button--neutral" disabled={!allowed || checking} onClick={() => void acknowledge()}>Reconocer identidad existente</button>}
                </>}
                {provider.recoverPending && <button type="button" className="wooly-button--neutral" disabled={!allowed || checking || !options} onClick={() => void recover()}>Consultar alta pendiente</button>}
              </section>}
              {checkMessage && <p role="status" className="wooly-create-product__warning">{checkMessage}</p>}
              {!loading && !options && (
                <button type="button" onClick={() => void loadOptions()}>
                  Reintentar carga
                </button>
              )}

              <fieldset
                className="create-product-panel__section"
                disabled={!allowed || loading || submitting || checking || uncertain || !options}
              >
                <legend><Package size={15} aria-hidden="true" /> Identificación</legend>
                <div className="create-product-panel__grid">
                  <div className="create-product-panel__field">
                    <label htmlFor="create-product-code">Código</label>
                    <input id="create-product-code" required value={code} aria-invalid={!!code && !!identityErrors.code}
                      placeholder="Ej. OSO20CM"
                      onChange={(event) => setCode(event.target.value)} />
                  </div>
                  <ProductIdentityFields
                    idPrefix="create-product"
                    categories={options?.categories ?? []}
                    categoryId={categoryId}
                    name={name}
                    description={description}
                    setCategoryId={setCategoryId}
                    setName={setName}
                    setDescription={setDescription}
                    autoFocus
                    descriptionRows={2}
                  />
                </div>
                <button type="button" className="wooly-create-product__additionalToggle" aria-expanded={showAdditional} aria-controls="creation-additional" onClick={() => setShowAdditional(value => !value)}>
                  {showAdditional ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />} Identificación adicional <span>Opcional</span>
                </button>
                <div id="creation-additional" className="create-product-panel__grid wooly-create-product__additional" hidden={!showAdditional}>
                  <div className="create-product-panel__field">
                    <label htmlFor="create-product-barcode">Código de barras</label>
                    <input id="create-product-barcode" value={barcode}
                      placeholder="Opcional"
                      onChange={(event) => setBarcode(event.target.value)} />
                  </div>
                  <div className="create-product-panel__field">
                    <label htmlFor="create-product-sunat">Código SUNAT</label>
                    <input id="create-product-sunat" value={sunatCode}
                      placeholder="Opcional"
                      onChange={(event) => setSunatCode(event.target.value)} />
                  </div>

                </div>
                {identityMessages.length > 0 && <ul className="wooly-create-product__validation" aria-live="polite">{identityMessages.map(([field, message]) => <li key={field}>{message}</li>)}</ul>}
                {options && !options.categories.length && (
                  <p role="status">
                    CORE no tiene categorías activas disponibles para esta marca.
                  </p>
                )}
                {currentReview && !uncertain && hasConflict && <div className="wooly-create-product__identityReview">
                  <p className="wooly-create-product__warning">Identidad existente en WOOLY TEST. El alta está bloqueada.</p>
                  {renderMatches(currentReview)}
                </div>}
              </fieldset>

              <fieldset
                className="create-product-panel__section"
                disabled={!allowed || loading || submitting || checking || uncertain || !options || options.priceLists.length !== 1}
              >
                <legend><Tag size={15} aria-hidden="true" /> Precios comerciales <span className="wooly-create-product__optional">· Opcional</span></legend>
                {options?.priceLists.length === 1 ? (
                  <>
                    <ProductPriceFields
                      currency={options.priceLists[0].currency}
                      prices={prices}
                      setPrices={setPrices}
                      featured
                    />
                  </>
                ) : (
                  <p className="create-product-panel__sectionHelp">
                    Sin lista de precios disponible.
                  </p>
                )}
              </fieldset>

              <ProductCodeImageMatches code={code} matchesOnly />

              <div className="create-product-panel__actions">
                <span className="create-product-panel__actionsNote">
                  {uncertain ? "Verificación requerida · CORE" : "Se creará como borrador."}
                </span>
                <button type="button" className="wooly-button--neutral" disabled={submitting || checking} onClick={close}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="wooly-button--primary"
                  disabled={!allowed || loading || submitting || checking || uncertain || !options?.categories.length || !validIdentity || hasConflict}
                >
                  {submitting ? "Creando producto..." : "Crear producto"}
                </button>
              </div>
            </form>
          )}
        </AdminModal>
      )}
    </>
  );
}
