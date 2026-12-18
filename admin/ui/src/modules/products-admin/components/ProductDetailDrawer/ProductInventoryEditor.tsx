import { inventoryUnavailable } from "../../domain/ProductAdminInventory";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { z } from "zod";
import { useProfileEditor } from "./ProfileEditorCoordinator";
import { Warehouse, Lock, Save, RotateCcw, RefreshCw } from "lucide-react";

import {
  loadAdminProductDetail,
  loadBrandAdminConfiguration,
  updateAdminProductInventoryBalance,
  updateAdminProductInventoryPolicy,
} from "@/modules/admin-auth/services/AdminAuthClient";

import "../CreateProductPanel/CreateProductPanel.css";

const overrideSchema = z.enum([
  "AUTO",
  "PREORDER",
  "COMING_SOON",
  "OUT_OF_STOCK",
]).nullable();

const inventorySchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.string(),
    inventory: z.object({
      tracked: z.boolean().nullable(),
      availabilityOverride: overrideSchema,
      balances: z.array(z.object({
        locationId: z.string(),
        locationCode: z.string(),
        locationName: z.string(),
        locationStatus: z.string(),
        countsForPublicCatalog: z.boolean(),
        onHand: z.number(),
        reserved: z.number(),
        available: z.number(),
        updatedAt: z.string(),
      })),
    }),
  }),
});

const locationSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  name: z.string(),
  status: z.string(),
  countsForPublicCatalog: z.boolean(),
});

type Inventory = z.infer<typeof inventorySchema>["data"]["inventory"];
type Balance = Inventory["balances"][number];
type Location = z.infer<typeof locationSchema>;

interface Session {
  inventory: Inventory;
  locations: Location[];
}

interface Props {
  brandId: string;
  productId: string;
  onSaved: () => Promise<void>;
}

function readInventory(value: unknown, productId: string): Inventory {
  const product = inventorySchema.parse(value).data;

  if (product.id !== productId) {
    throw new Error("CORE devolvio otro producto.");
  }

  return {
    ...product.inventory,
    availabilityOverride:
      product.inventory.availabilityOverride === "AUTO"
        ? null
        : product.inventory.availabilityOverride,
  };
}

async function getInventory(
  brandId: string,
  productId: string,
): Promise<Inventory> {
  return readInventory(
    await loadAdminProductDetail(brandId, productId),
    productId,
  );
}

async function getSession(
  brandId: string,
  productId: string,
): Promise<Session> {
  const [inventory, config] = await Promise.all([
    getInventory(brandId, productId),
    loadBrandAdminConfiguration(brandId),
  ]);

  if (!config.success || config.data.brandId !== brandId) {
    throw new Error("Configuracion de marca invalida.");
  }

  return {
    inventory,
    locations: z.array(locationSchema)
      .parse(config.data.inventoryLocations)
      .filter(item => item.status === "ACTIVE"),
  };
}

function samePolicy(a: Inventory, b: Inventory): boolean {
  return a.tracked === b.tracked &&
    a.availabilityOverride === b.availabilityOverride;
}

function sameBalance(
  a: Balance | undefined,
  b: Balance | undefined,
): boolean {
  if (!a || !b) return a === b;

  return a.locationId === b.locationId &&
    a.locationCode === b.locationCode &&
    a.onHand === b.onHand &&
    a.reserved === b.reserved &&
    a.updatedAt === b.updatedAt;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Error inesperado.";
}

export default function ProductInventoryEditor({
  brandId,
  productId,
  onSaved,
}: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [tracked, setTracked] = useState("");
  const [override, setOverride] = useState("AUTO");
  const [locationId, setLocationId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [busy, setBusy] = useState(true);
  const [needsReload, setNeedsReload] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const pending = useRef(false);

  const location = session?.locations.find(
    item => item.id === locationId,
  );

  const balance = session?.inventory.balances.find(
    item => item.locationId === locationId,
  );

  const stockDirty = Boolean(
    location &&
    (balance
      ? !/^\d+$/.test(quantity.trim()) || Number(quantity) !== balance.onHand
      : quantity.trim() !== ""),
  );

  const requestedOverride = override === "AUTO"
    ? null
    : overrideSchema.parse(override);

  // Registrar existencias explicitamente implica seguimiento
  // cuando CORE aun no tiene una politica definida.
  const requestedTracked = tracked === ""
    ? (stockDirty || requestedOverride !== null ? true : null)
    : tracked === "true";

  const policyDirty = Boolean(
    session &&
    (
      requestedTracked !== session.inventory.tracked ||
      requestedOverride !== session.inventory.availabilityOverride
    ),
  );

  const dirty = stockDirty || policyDirty;
  const proposedStock = Number(quantity);
  const stockValid = !stockDirty || (
    /^\d+$/.test(quantity.trim()) &&
    Number.isInteger(proposedStock) &&
    proposedStock >= (balance?.reserved ?? 0) &&
    proposedStock <= 2147483647
  );
  const policyValid = !(policyDirty && requestedTracked === null) &&
    !(requestedTracked === false && requestedOverride !== null);
  const coordination = useProfileEditor(dirty);
  const canSave = dirty && stockValid && policyValid && !busy && !needsReload && !coordination.locked;
  const projectedAvailable = stockDirty && stockValid
    ? Math.max(0, proposedStock - (balance?.reserved ?? 0)) : null;

  const applySession = useCallback((
    next: Session,
    preferredLocation = "",
  ) => {
    const selected = next.locations.some(
      item => item.id === preferredLocation,
    )
      ? preferredLocation
      : next.locations.length === 1
        ? next.locations[0].id
        : "";

    const selectedBalance = next.inventory.balances.find(
      item => item.locationId === selected,
    );

    setSession(next);
    setTracked(next.inventory.tracked === null
      ? ""
      : String(next.inventory.tracked));
    setOverride(next.inventory.availabilityOverride ?? "AUTO");
    setLocationId(selected);
    setQuantity(selectedBalance ? String(selectedBalance.onHand) : "");
    setNeedsReload(false);
  }, []);

  const reload = useCallback(async (
    active: () => boolean = () => true,
  ) => {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const next = await getSession(brandId, productId);

      if (active()) applySession(next);
    } catch (cause) {
      if (active()) {
        setNeedsReload(true);
        setError(`${inventoryUnavailable}. ${errorMessage(cause)}`);
      }
    } finally {
      if (active()) setBusy(false);
    }
  }, [brandId, productId, applySession]);

  useEffect(() => {
    let active = true;
    setSession(null);

    void reload(() => active);

    return () => {
      active = false;
    };
  }, [reload]);

  function selectLocation(id: string) {
    if (!session || stockDirty) return;

    const current = session.inventory.balances.find(
      item => item.locationId === id,
    );

    setLocationId(id);
    setQuantity(current ? String(current.onHand) : "");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!session || pending.current || needsReload || !dirty) return;

    setError("");
    setMessage("");

    if (policyDirty && requestedTracked === null) {
      setError("Define el seguimiento de inventario.");
      return;
    }

    if (requestedTracked === false && requestedOverride !== null) {
      setError("Activa el seguimiento para configurar esta disponibilidad.");
      return;
    }

    const onHand = Number(quantity);

    if (stockDirty && (
      !location ||
      !/^\d+$/.test(quantity.trim()) ||
      !Number.isInteger(onHand) ||
      onHand < (balance?.reserved ?? 0) ||
      onHand > 2147483647
    )) {
      setError("Introduce una cantidad entera no inferior a las reservas.");
      return;
    }

    if (!coordination.acquire()) return;
    pending.current = true;
    setBusy(true);

    const confirmed: string[] = [];
    let attempted = false;

    try {
      let current = await getInventory(brandId, productId);

      if (!samePolicy(current, session.inventory)) {
        throw new Error("La politica cambio. Recarga el inventario.");
      }

      if (stockDirty && !sameBalance(
        balance,
        current.balances.find(item => item.locationId === locationId),
      )) {
        throw new Error("Las existencias cambiaron. Recarga el inventario.");
      }

      if (policyDirty && requestedTracked !== null) {
        attempted = true;

        await updateAdminProductInventoryPolicy(
          brandId,
          productId,
          {
            tracked: requestedTracked,
            availabilityOverride: requestedOverride,
          },
        );

        current = await getInventory(brandId, productId);

        if (
          current.tracked !== requestedTracked ||
          current.availabilityOverride !== requestedOverride
        ) {
          throw new Error("CORE no confirmo la politica solicitada.");
        }

        confirmed.push("politica");
      }

      if (stockDirty && location) {
        const latest = current.balances.find(
          item => item.locationId === location.id,
        );

        if (!sameBalance(balance, latest)) {
          throw new Error("Las existencias cambiaron durante el guardado.");
        }

        attempted = true;

        await updateAdminProductInventoryBalance(
          brandId,
          productId,
          location.code,
          {
            onHand,
            expected: latest ? {
              onHand: latest.onHand,
              reserved: latest.reserved,
              updatedAt: latest.updatedAt,
            } : null,
          },
        );

        current = await getInventory(brandId, productId);

        const actual = current.balances.find(
          item => item.locationId === location.id,
        );

        const reserved = latest?.reserved ?? 0;

        if (
          !actual ||
          actual.locationCode !== location.code ||
          actual.onHand !== onHand ||
          actual.reserved !== reserved ||
          actual.available !== Math.max(0, onHand - reserved)
        ) {
          throw new Error("CORE no confirmo el saldo esperado.");
        }

        confirmed.push("existencias");
      }

      if (
        current.tracked !== requestedTracked ||
        current.availabilityOverride !== requestedOverride
      ) {
        throw new Error("La politica final no coincide con la solicitada.");
      }

      applySession({ ...session, inventory: current }, locationId);
      setMessage("Inventario confirmado por CORE TEST.");

      try {
        await onSaved();
      } catch (cause) {
        setError(
          `Inventario guardado. Actualiza el listado. ${errorMessage(cause)}`,
        );
      }
    } catch (cause) {
      setNeedsReload(true);

      const detail = errorMessage(cause);

      if (confirmed.length > 0) {
        setError(
          `Resultado parcial. Confirmado: ${confirmed.join(", ")}. ` +
          `${detail} Recarga antes de reintentar.`,
        );
      } else if (attempted) {
        setError(
          `Resultado no confirmado. ${detail} ` +
          "Recarga antes de reintentar.",
        );
      } else {
        setError(detail);
      }
    } finally {
      coordination.release();
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      className="create-product-panel product-inventory-editor"
      aria-label="Inventario"
      aria-busy={busy}
    >
      <div className="product-inventory-editor__heading"><h3>Gestión de inventario</h3><span>CORE TEST</span></div>

      {error && <p role="alert" className="create-product-panel__error">{error}</p>}
      {message && <p role="status">{message}</p>}

      {busy && !session && <p>Cargando inventario...</p>}

      {needsReload && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void reload()}
        >
          <RefreshCw size={15} aria-hidden="true" /> Recargar inventario
        </button>
      )}

      {session && (
        <form
          className="create-product-panel"
          onSubmit={save}
          aria-busy={busy}
        >
          <fieldset
            className="create-product-panel__section"
            disabled={busy || needsReload}
          >
            <legend>Existencias</legend>

            {session.locations.length === 0 && (
              <p>No existen almacenes activos en CORE.</p>
            )}

            <div className="product-inventory-editor__location">
              <Warehouse size={17} aria-hidden="true" />
              {session.locations.length > 1 ? (
                <label className="create-product-panel__field">
                  Almacén
                  <select value={locationId} disabled={stockDirty}
                    onChange={event => selectLocation(event.target.value)}>
                    <option value="">Seleccionar almacén</option>
                    {session.locations.map(item => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>
              ) : <div><strong>{location?.name ?? "Sin almacén activo"}</strong>{location && <p>{location.code}</p>}</div>}
              {location && <span>{location.countsForPublicCatalog ? "Incluido en catálogo público" : "Fuera del catálogo público"}</span>}
            </div>
            {stockDirty && session.locations.length > 1 && <p className="product-inventory-editor__hint">Guarda o descarta las existencias antes de cambiar de almacén.</p>}
            {!location && session.locations.length > 1 && <p>Selecciona un almacén para consultar sus existencias.</p>}
            {location && (
              <div className="product-inventory-editor__balances">
                <div className="product-inventory-editor__balance is-physical">
                  <label className="create-product-panel__field">
                    Existencias físicas
                    <input type="number" inputMode="numeric"
                      min={balance?.reserved ?? 0} max={2147483647} step={1}
                      value={quantity}
                      aria-invalid={!stockValid}
                      onChange={event => setQuantity(event.target.value)} />
                  </label>
                  <p className={!stockValid ? "is-invalid" : undefined}>
                    {!stockValid ? "Cantidad entera, no inferior a las reservas." : stockDirty
                      ? `Anterior: ${balance ? balance.onHand : "Sin saldo"}` : balance ? "Saldo registrado" : "Sin saldo registrado"}
                  </p>
                </div>
                <div className="product-inventory-editor__balance">
                  <span>Reservadas <Lock size={12} aria-hidden="true" /></span>
                  <strong>{balance ? balance.reserved : "Sin saldo"}</strong>
                  <p>Solo lectura</p>
                </div>
                <div className="product-inventory-editor__balance is-available">
                  <span>Disponibles en CORE</span>
                  <strong>{balance ? balance.available : "Sin saldo"}</strong>
                  <p>{balance ? "Saldo confirmado" : "No informado"}</p>
                </div>
              </div>
            )}
            {projectedAvailable !== null && <p className="product-inventory-editor__projection">Disponible estimado: <strong>{projectedAvailable}</strong> · Pendiente de guardar y confirmar en CORE.</p>}

            {location && !balance && (
              <p>Este almacen aun no tiene saldo registrado.</p>
            )}

            {location && !location.countsForPublicCatalog && (
              <p>Este almacen no contabiliza para el catalogo publico.</p>
            )}

            {session.inventory.tracked === null && stockDirty && (
              <p>Al registrar existencias se activara el seguimiento,
                salvo que lo desactives en Seguimiento de inventario.</p>
            )}
          </fieldset>

          <fieldset
            className="create-product-panel__section"
            disabled={busy || needsReload}
          >
            <legend>Política comercial</legend>
            <div className="product-inventory-editor__policy">
            <label className="create-product-panel__field">
              Disponibilidad comercial
              <select
                value={override}
                onChange={event => setOverride(event.target.value)}
              >
                <option value="AUTO">Automática</option>
                <option value="PREORDER">Preventa</option>
                <option value="COMING_SOON">Próximamente</option>
                <option value="OUT_OF_STOCK">Agotado</option>
              </select>
            </label>

            <label className="create-product-panel__field">
                Seguimiento de inventario
                <select
                  value={tracked}
                  onChange={event => setTracked(event.target.value)}
                >
                  <option value="" disabled>Sin configurar</option>
                  <option value="true">Activo</option>
                  <option value="false">Inactivo</option>
                </select>
              </label>
            </div>
            {!policyValid && <p className="product-inventory-editor__hint is-invalid">Activa o define el seguimiento para la disponibilidad seleccionada.</p>}
            <p className="product-inventory-editor__hint">La disponibilidad automática se determina en CORE. No altera por sí sola el saldo físico.</p>
          </fieldset>

          <div className="create-product-panel__actions">
            <span className="create-product-panel__actionsNote">{needsReload ? "Recarga requerida · CORE TEST" : busy ? "Procesando · CORE TEST" : dirty ? "Cambios sin guardar · CORE TEST" : "Sin cambios · CORE TEST"}</span>
            {dirty && !needsReload && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  applySession(session, locationId);
                  setError("");
                  setMessage("");
                }}
              >
                <RotateCcw size={15} aria-hidden="true" /> Descartar cambios
              </button>
            )}

            <button
              type="submit"
              disabled={!canSave}
            >
              <Save size={15} aria-hidden="true" />
              {busy ? "Guardando inventario..." : "Guardar inventario"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
