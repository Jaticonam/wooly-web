import { useRef, useState, type FormEvent } from "react";
import { Lock, Package, Tag, Images, Plus, CheckCircle2, Warehouse } from "lucide-react";
import AdminModal from "@/modules/admin/components/AdminModal/AdminModal";
import ProductCodeImageMatches from "./ProductCodeImageMatches";
import {
  jungCoreProductCreation,
  type CreatedCanonicalProduct,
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
}: {
  provider?: ProductCreationProvider;
  access?: { allowed: boolean; reason: string };
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ProductCreationOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedCanonicalProduct | null>(null);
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
      if (generation === loadGeneration.current) setOptions(data);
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
    setUncertain(false);
    setOpen(true);
    void loadOptions();
  }
  function close() {
    if (pending.current) return;
    if (!created && dirty && !window.confirm(uncertain ? "El resultado del alta no está confirmado. Verifica el código en CORE antes de repetirla. ¿Cerrar el formulario?" : "Hay datos sin guardar. ¿Cerrar y descartar el alta?")) return;
    loadGeneration.current += 1;
    setOpen(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !options || uncertain || !allowed) return;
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
    try {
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
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "No se pudo crear el producto.";
      // Un error ambiguo posterior al POST no autoriza un segundo envío.
      if (!/^(ALTA_BLOQUEADA:|CORE rechazó los datos|WOOLY_ADMIN_PRODUCT_CREATE_HTTP_(400|401|403|409|422)(?!\d)|Categoría inválida)/.test(detail)) {
        setUncertain(true);
      }
      setError(detail);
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
          description="Registra un nuevo producto comercial de Wooly."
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
              <p>Alta confirmada en CORE. Actualiza el catálogo desde Productos para consultar el nuevo borrador.</p>
              <p>La publicación, las existencias y la gestión comercial se completan desde el perfil del producto.</p>
              <div className="create-product-panel__actions">
                <button type="button" onClick={close}>Cerrar</button>
              </div>
            </div>
          ) : (
            <form
              className="create-product-panel wooly-create-product"
              onSubmit={(event) => void submit(event)}
              aria-busy={loading || submitting}
            >
              <div className="create-product-panel__intro">
                <div>
                  <span className="create-product-panel__eyebrow">ALTA DE PRODUCTO</span>
                  <h3>Información comercial</h3>
                  <p>Completa la identificación y, si corresponde, los precios. El producto se registra como borrador.</p>
                </div>
                <span className="create-product-panel__draft">Borrador</span>
              </div>
              {!allowed && <p role="alert" className="wooly-create-product__warning">{access?.reason}</p>}
              {loading && (
                <p role="status" className="create-product-panel__notice">
                  Cargando categorías y configuración de CORE...
                </p>
              )}
              {error && <p role="alert" className="create-product-panel__error">{error}</p>}
              {uncertain && <p className="wooly-create-product__warning" role="status"><Lock size={15} aria-hidden="true" /> Resultado no confirmado. Verifica la existencia del código en CORE antes de repetir el alta.</p>}
              {!loading && !options && (
                <button type="button" onClick={() => void loadOptions()}>
                  Reintentar carga
                </button>
              )}

              <fieldset
                className="create-product-panel__section"
                disabled={!allowed || loading || submitting || uncertain || !options}
              >
                <legend><Package size={15} aria-hidden="true" /> 1. Identificación del producto</legend>
                <div className="create-product-panel__grid">
                  <div className="create-product-panel__field">
                    <label htmlFor="create-product-code">Código</label>
                    <input id="create-product-code" required value={code} aria-invalid={!!code && !!identityErrors.code} aria-describedby="creation-identity-help"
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
                  />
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
                <p id="creation-identity-help" className="create-product-panel__sectionHelp">El código es obligatorio. Código de barras y Código SUNAT son opcionales.</p>
                <p className="create-product-panel__sectionHelp">Código: {code.trim().length}/64 · Nombre: {normalizeCreationName(name).length}/160 · Descripción: {description.trim().length}/4000</p>
                {identityMessages.length > 0 && <ul className="wooly-create-product__validation" aria-live="polite">{identityMessages.map(([field, message]) => <li key={field}>{message}</li>)}</ul>}
                {options && !options.categories.length && (
                  <p role="status">
                    CORE no tiene categorías activas disponibles para esta marca.
                  </p>
                )}
              </fieldset>

              <fieldset
                className="create-product-panel__section"
                disabled={!allowed || loading || submitting || uncertain || !options || options.priceLists.length !== 1}
              >
                <legend><Tag size={15} aria-hidden="true" /> 2. Precios comerciales</legend>
                {options?.priceLists.length === 1 ? (
                  <>
                    <p className="create-product-panel__sectionHelp">
                      Precios unitarios opcionales en {options.priceLists[0].currency} ·{" "}
                      {options.priceLists[0].name}. Si ingresas precios, incluye 1 unidad.
                    </p>
                    <ProductPriceFields
                      currency={options.priceLists[0].currency}
                      prices={prices}
                      setPrices={setPrices}
                      featured
                    />
                    <div className="wooly-create-product__offerNote"><Lock size={14} aria-hidden="true" /> Oferta: no se registra durante el alta. Solo lectura en el perfil actual.</div>
                  </>
                ) : (
                  <p className="create-product-panel__sectionHelp">
                    Los precios se habilitan cuando CORE tiene una única lista
                    predeterminada activa.
                  </p>
                )}
              </fieldset>

              <section className="wooly-create-product__media" aria-label="Consulta de fotografías">
                <h3><Images size={16} aria-hidden="true" /> Fotografías por código <span>Solo lectura</span></h3>
                {code.trim() ? <ProductCodeImageMatches code={code} /> : <p>Escribe el código para consultar fotografías disponibles. No se vinculan durante el alta.</p>}
              </section>
              <div className="create-product-panel__inventoryNote">
                <strong><Warehouse size={15} aria-hidden="true" /> Inventario · después del alta</strong>
                <p>Inventario: el stock se administra por ubicación después del alta.</p>
              </div>

              <div className="create-product-panel__actions">
                <span className="create-product-panel__actionsNote">
                  {uncertain ? "Verificación requerida · CORE" : dirty ? "Datos sin guardar · Alta como borrador" : "Alta como borrador · CORE"}
                </span>
                <button type="button" className="wooly-button--neutral" disabled={submitting} onClick={close}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="wooly-button--primary"
                  disabled={!allowed || loading || submitting || uncertain || !options?.categories.length || !validIdentity}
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
