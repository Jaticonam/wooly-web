import type { Dispatch, SetStateAction } from "react";

import { VOLUME_PRICES } from "@wooly/contracts/domain/volumePricing/VolumePricingConfig";

export const quantities = VOLUME_PRICES.map(tier => tier.qty);

interface IdentityFieldsProps {
  idPrefix: string;
  categories: readonly { id: string; name: string }[];
  categoryId: string;
  name: string;
  description: string;
  setCategoryId: (value: string) => void;
  setName: (value: string) => void;
  setDescription: (value: string) => void;
  autoFocus?: boolean;
  descriptionRows?: number;
}

export function ProductIdentityFields({
  idPrefix,
  categories,
  categoryId,
  name,
  description,
  setCategoryId,
  setName,
  setDescription,
  autoFocus = false,
  descriptionRows = 3,
}: IdentityFieldsProps) {
  return (
    <>
                  <div className="create-product-panel__field">
                    <label htmlFor={`${idPrefix}-category`}>Categoría</label>
                    <select
                      id={`${idPrefix}-category`}
                      required
                      value={categoryId}
                      onChange={(event) => setCategoryId(event.target.value)}
                    >
                      <option value="">Selecciona una categoría</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>{category.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="create-product-panel__field create-product-panel__field--wide">
                    <label htmlFor={`${idPrefix}-name`}>Nombre</label>
                    <input
                      id={`${idPrefix}-name`}
                      required
                      value={name}
                      placeholder="Nombre comercial del producto"
                      onChange={(event) => setName(event.target.value)}
                      autoFocus={autoFocus}
                    />
                  </div>
                  <div className="create-product-panel__field create-product-panel__field--wide">
                    <label htmlFor={`${idPrefix}-description`}>Descripción</label>
                    <textarea
                      id={`${idPrefix}-description`}
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Características, presentación y detalles relevantes"
                      rows={descriptionRows}
                    />
                  </div>

    </>
  );
}

interface PriceFieldsProps {
  editableQuantities?: readonly number[];
  featured?: boolean;
  currency: string;
  prices: Record<number, string>;
  setPrices: Dispatch<SetStateAction<Record<number, string>>>;
}

export function ProductPriceFields({
  currency,
  prices,
  setPrices,
  editableQuantities,
  featured = false,
}: PriceFieldsProps) {
  const renderPrice = (quantity: number) => (
    <label key={quantity}>
      {quantity === 1 ? "1 unidad" : quantity + " unidades"}
      <span className="create-product-panel__priceInput">
        <span aria-hidden="true">{currency === "PEN" ? "S/" : currency}</span>
        <input
          type="number"
          inputMode="decimal"
          disabled={
            editableQuantities !== undefined &&
            !editableQuantities.includes(quantity)
          }
          aria-label={quantity === 1 ? "1 unidad" : quantity + " unidades"}
          min="0.01"
          max="9999999999.99"
          step="0.01"
          value={prices[quantity] ?? ""}
          onChange={(event) =>
            setPrices((current) => ({
              ...current,
              [quantity]: event.target.value,
            }))
          }
        />
      </span>
    </label>
  );
  if (featured) return (
    <div className="wooly-create-prices">
      <div className="wooly-create-prices__unit">{renderPrice(1)}</div>
      <span className="wooly-create-prices__label">Precios por volumen</span>
      <div className="wooly-create-prices__volume">{quantities.filter(quantity => quantity !== 1).map(renderPrice)}</div>
    </div>
  );
  return <div className="create-product-panel__prices">{quantities.map(renderPrice)}</div>;
}