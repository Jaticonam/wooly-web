import { offerWindow } from "../../domain/OfferWindow";
import { useId, useRef, useState, type FormEvent } from "react";
import { Pencil, Save, X, Lock, Tag } from "lucide-react";
import { z } from "zod";
import { useProfileEditor } from "./ProfileEditorCoordinator";

import { quantities } from "../CreateProductPanel/ProductCommercialFields";

import {
  loadAdminProductPricing,
  updateAdminProductTierPrices,
} from "@/modules/admin-auth/services/AdminAuthClient";

import "../CreateProductPanel/CreateProductPanel.css";

const tierSchema = z.object({
  minimumQuantity: z.number().int().positive(),
  unitPrice: z.number().positive().max(9999999999.99),
});

const pricingSchema = z.object({
  success: z.literal(true),
  data: z.object({
    priceList: z.object({
      id: z.literal("a8960b95-a2a6-4924-94d7-698059c6457e"),
      code: z.literal("WOOLY-PEN-TEST"),
      name: z.string(),
      currency: z.literal("PEN"),
    }),
    tiers: z.array(tierSchema),
    offer: z.object({
      unitPrice: z.number(),
      startsAt: z.string().nullable(),
      endsAt: z.string().nullable(),
      status: z.string(),
    }).nullable(),
  }),
});

type Pricing = z.infer<typeof pricingSchema>["data"];

interface Props {
  brandId: string;
  productId: string;
  onSaved: () => Promise<void>;
}

function parsePricing(value: unknown): Pricing {
  const pricing = pricingSchema.parse(value).data;
  const tiers = [...pricing.tiers].sort(
    (a, b) => a.minimumQuantity - b.minimumQuantity,
  );

  const ids = tiers.map(tier => tier.minimumQuantity);

  if (
    !ids.includes(1) ||
    new Set(ids).size !== ids.length ||
    ids.some(id => !(quantities as readonly number[]).includes(id))
  ) {
    throw new Error(
      "La estructura de precios no es compatible con este editor.",
    );
  }

  return { ...pricing, tiers };
}

const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const MAX_PRICE = 9999999999.99;
function parsePrice(raw: string | undefined): number | null {
  const value = raw?.trim() ?? "";
  const amount = Number(value);
  return /^\d+(?:\.\d{1,2})?$/.test(value) && Number.isFinite(amount) &&
    amount > 0 && amount <= MAX_PRICE ? amount : null;
}

const formatPrice = (value: number) => new Intl.NumberFormat("es-PE", {
  style: "currency", currency: "PEN", minimumFractionDigits: 2,
}).format(value);

export default function ProductTierPriceEditor({
  brandId,
  productId,
  onSaved,
}: Props) {
  const fieldId = useId();
  const [snapshot, setSnapshot] = useState<Pricing | null>(null);
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const pending = useRef(false);

  const dirty = !!snapshot && snapshot.tiers.some(tier =>
    parsePrice(prices[tier.minimumQuantity]) !== tier.unitPrice);
  const allValid = !!snapshot && snapshot.tiers.every(tier =>
    parsePrice(prices[tier.minimumQuantity]) !== null);
  const basePrice = parsePrice(prices[1]);
  const offerConflict = snapshot?.offer?.status === "ACTIVE" &&
    basePrice !== null && snapshot.offer.unitPrice >= basePrice;
  const coordination = useProfileEditor(dirty);
  const canSave = dirty && allValid && !offerConflict && !busy && !coordination.locked;

  async function start() {
    if (pending.current) return;

    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const data = parsePricing(
        await loadAdminProductPricing(brandId, productId),
      );

      setPrices(Object.fromEntries(
        data.tiers.map(tier => [
          tier.minimumQuantity,
          String(tier.unitPrice),
        ]),
      ));

      setSnapshot(data);
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : "No se pudieron cargar los precios.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!snapshot || pending.current) return;

    if (!coordination.acquire()) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");

    let attempted = false;
    let confirmed = false;

    try {
      const tiers = snapshot.tiers.map(tier => {
        const unitPrice = parsePrice(prices[tier.minimumQuantity]);

        if (unitPrice === null) {
          throw new Error(
            `Precio invalido para ${tier.minimumQuantity} unidades.`,
          );
        }

        return {
          minimumQuantity: tier.minimumQuantity,
          unitPrice,
        };
      });

      if (equal(tiers, snapshot.tiers)) {
        setMessage("No hay cambios de precios.");
        return;
      }

      const current = parsePricing(
        await loadAdminProductPricing(brandId, productId),
      );

      if (
        !equal(current.priceList, snapshot.priceList) ||
        !equal(current.tiers, snapshot.tiers) ||
        !equal(current.offer, snapshot.offer)
      ) {
        setSnapshot(null);
        throw new Error(
          "Los precios cambiaron. Vuelve a abrir el editor.",
        );
      }

      const base = tiers.find(tier => tier.minimumQuantity === 1)!;

      if (
        current.offer?.status === "ACTIVE" &&
        current.offer.unitPrice >= base.unitPrice
      ) {
        throw new Error(
          "El precio base debe ser superior a la oferta activa.",
        );
      }

      attempted = true;

      const saved = parsePricing(
        await updateAdminProductTierPrices(
          brandId,
          productId,
          {
            tiers,
            expectedTiers: snapshot.tiers,
          },
        ),
      );

      if (
        !equal(saved.priceList, snapshot.priceList) ||
        !equal(saved.tiers, tiers) ||
        !equal(saved.offer, snapshot.offer)
      ) {
        throw new Error(
          "CORE no confirmo el resultado esperado.",
        );
      }

      confirmed = true;
      setSnapshot(null);
      setMessage("Precios confirmados por JUNG CORE TEST.");

      await onSaved();
    } catch (cause) {
      const detail = cause instanceof Error
        ? cause.message
        : "Error inesperado.";

      if (attempted) {
        setSnapshot(null);
        setError(confirmed
          ? `Guardado confirmado. Actualiza el listado. ${detail}`
          : `Resultado no confirmado. Reabre el editor. ${detail}`);
      } else {
        setError(detail);
      }
    } finally {
      coordination.release();
      pending.current = false;
      setBusy(false);
    }
  }

  const renderTier = (quantity: number) => {
    if (!snapshot) return null;
    const tier = snapshot.tiers.find(item => item.minimumQuantity === quantity);
    const parsed = parsePrice(prices[quantity]);
    const invalid = !!tier && (parsed === null || (quantity === 1 && offerConflict));
    const changed = !!tier && parsed !== tier.unitPrice;
    const id = `${fieldId}-tier-${quantity}`;
    return (
      <div key={quantity} className={`product-tier-editor__tier${quantity === 1 ? " is-unit" : ""}${!tier ? " is-unavailable" : ""}`}>
        <label htmlFor={id}>{quantity === 1 ? "1 unidad" : `${quantity} unidades`}</label>
        <div className="product-tier-editor__input">
          <span aria-hidden="true">S/</span>
          <input id={id} type="number" inputMode="decimal"
            min="0.01" max={MAX_PRICE} step="0.01"
            disabled={!tier || busy}
            value={prices[quantity] ?? ""}
            aria-invalid={invalid}
            aria-describedby={`${id}-help`}
            onChange={event => {
              if (tier) setPrices(current => ({ ...current, [quantity]: event.target.value }));
            }} />
        </div>
        <p id={`${id}-help`} className={invalid ? "is-invalid" : undefined}>
          {!tier ? "Sin registrar · bloqueado" : parsed === null
            ? "Importe positivo, máximo 2 decimales."
            : quantity === 1 && offerConflict ? "Debe superar la oferta activa."
            : changed ? `Anterior: ${formatPrice(tier.unitPrice)}` : "Importe registrado"}
        </p>
      </div>
    );

  };
  const registeredBase = snapshot?.tiers.find(tier => tier.minimumQuantity === 1)?.unitPrice;
  const activeOffer = !!snapshot?.offer && snapshot.offer.status === "ACTIVE" &&
    Number.isFinite(snapshot.offer.unitPrice) && snapshot.offer.unitPrice > 0 &&
    registeredBase !== undefined && snapshot.offer.unitPrice < registeredBase;

  return (
    <section
      className="create-product-panel product-tier-editor"
      aria-label="Precios escalonados"
      aria-busy={busy}
    >
      {error && (
        <p role="alert" className="create-product-panel__error">
          {error}
        </p>
      )}

      {message && <p role="status">{message}</p>}

      {!snapshot ? (
        <div className="product-tier-editor__intro">
          <p>Modifica los importes de las escalas existentes. La oferta y los tramos sin registrar permanecen en solo lectura.</p>
          <button
            type="button"
            className="product-tier-editor__edit wooly-button--secondary"
            disabled={busy}
            onClick={() => void start()}
          >
            <Pencil size={15} aria-hidden="true" />
            {busy ? "Cargando precios..." : "Editar precios"}
          </button>
        </div>
      ) : (
        <form
          className="create-product-panel"
          onSubmit={save}
          aria-busy={busy}
        >
          <fieldset
            className="create-product-panel__section"
            disabled={busy}
          >
            <legend>Precios comerciales</legend>

            <div className="product-tier-editor__context">
              <strong>{snapshot.priceList.name}</strong>
              <span>{snapshot.priceList.currency} · {snapshot.tiers.length}/{quantities.length} escalas registradas</span>
            </div>

            <div className="product-tier-editor__grid is-priority">
              {renderTier(1)}
              {activeOffer && <div className="product-tier-editor__offer">
                <div className="product-tier-editor__offerTitle">
                  <Tag size={15} aria-hidden="true" /><strong>Oferta</strong>
                  <Lock size={13} aria-hidden="true" />
                </div>
                {snapshot.offer ? (
                  <>
                    <strong className="product-tier-editor__offerValue">{formatPrice(snapshot.offer.unitPrice)}</strong>
                    <p>Estado CORE: {offerWindow(snapshot.offer) === "Vigente" ? "Activa" : offerWindow(snapshot.offer)}</p>
                    {snapshot.offer.status === "ACTIVE" && basePrice !== null && snapshot.offer.unitPrice > 0 && snapshot.offer.unitPrice < basePrice && <p>Descuento del {((basePrice - snapshot.offer.unitPrice) / basePrice * 100).toFixed(1)}%{basePrice !== snapshot.tiers.find(tier => tier.minimumQuantity === 1)?.unitPrice ? " · estimado" : ""}</p>}
                  </>
                ) : <p>Sin oferta registrada.</p>}
                <p>Solo lectura</p>
              </div>}
            </div>
            {!activeOffer && <p className="product-tier-editor__offerNote">{snapshot.offer ? `Oferta registrada: ${formatPrice(snapshot.offer.unitPrice)} · Estado CORE: ${snapshot.offer.status}` : "Sin oferta registrada."} · Solo lectura</p>}

            <span className="product-detail-drawer__volumeLabel">Precios por volumen</span>
            <div className="product-tier-editor__grid is-volume">
              {quantities.filter(quantity => quantity !== 1).map(renderTier)}
            </div>

            <p className="create-product-panel__sectionHelp">
              Solo se modifican importes de tramos existentes. Los tramos vacíos permanecen deshabilitados.
            </p>
          </fieldset>

          <div className="create-product-panel__actions">
            <span className="create-product-panel__actionsNote">
              {busy ? "Procesando en CORE TEST…" : dirty ? "Cambios sin guardar · CORE TEST" : "Sin cambios · CORE TEST"}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSnapshot(null);
                setError("");
                setMessage("");
              }}
            >
              <X size={15} aria-hidden="true" />Cancelar precios
            </button>

            <button type="submit" disabled={!canSave}>
              <Save size={15} aria-hidden="true" />
              {busy ? "Guardando precios..." : "Guardar precios"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
