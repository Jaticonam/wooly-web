import { Check, Eye, ImageOff, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import type { Product } from "@wooly/contracts/types/product";

import { resolveProductAdminPresentation } from "@/modules/products-admin/presentation/ProductAdminPresentation";

import "./ProductAdminRow.css";

interface ProductAdminRowProps {
  product: Product;
  adaptive?: boolean;
  onSelect: () => void;
  onPublish?: (() => void) | undefined;
  publishing?: boolean | undefined;
  publishDisabled?: boolean | undefined;
  isSelected?: boolean;
  onToggleSelection?: (() => void) | undefined;
}

export default function ProductAdminRow({
  product,
  adaptive = false,
  onSelect,
  onPublish,
  publishing,
  publishDisabled,
  isSelected = false,
  onToggleSelection,
}: ProductAdminRowProps) {
  const presentation = resolveProductAdminPresentation(product);
  const [hasImageError, setHasImageError] = useState(false);
  useEffect(() => setHasImageError(false), [product.img]);

  if (adaptive) {
    const published = presentation.policy.status === "publicado";
    return (
      <article className={`product-admin-row is-adaptive-card${isSelected ? " is-selected" : ""}`}>
        <div className="product-admin-row__image">
          {product.img.trim() && !hasImageError ? (
            <img src={product.img} alt={product.title} loading="lazy" onError={() => setHasImageError(true)} />
          ) : (
            <div className="product-admin-row__imageFallback" role="img" aria-label={`Imagen no disponible para ${product.title}`}>
              <ImageOff size={24} strokeWidth={1.8} aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="product-admin-row__body">
          <div className="product-admin-row__top">
            <div className="product-admin-row__identifiers">
              <code>{product.code?.trim() || "Sin código"}</code>
              <span className="product-admin-row__category">{product.category}</span>
            </div>
            {onToggleSelection ? (
              <button
                className="product-admin-row__selection"
                type="button"
                aria-pressed={isSelected}
                aria-label={isSelected ? `Quitar ${product.title} de la selección` : `Seleccionar ${product.title}`}
                onClick={onToggleSelection}
              >
                {isSelected ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
              </button>
            ) : null}
          </div>
          <h2 title={product.title}>{product.title}</h2>
          <div className="product-admin-row__states">
            <span className={`product-admin-row__status${published ? " is-published" : ""}`}>{presentation.statusLabel}</span>
            <span className={`product-admin-row__stock is-${presentation.stockTone}`}>{presentation.stockLabel}</span>
          </div>
          <div className="product-admin-row__prices" aria-label="Precios del producto">
            <div className="product-admin-row__priceLine is-primary">
              <span>{presentation.offerPriceLabel ? "Oferta" : "Precio unitario"}</span>
              <strong className="product-admin-row__price">{presentation.offerPriceLabel ?? presentation.unitPriceLabel}</strong>
            </div>
            {presentation.offerPriceLabel ? (
              <div className="product-admin-row__priceLine"><span>Normal</span><del>{presentation.unitPriceLabel}</del></div>
            ) : null}
            {presentation.volumeTiers.map(tier => (
              <div key={tier.quantity} className="product-admin-row__priceLine">
                <span>{tier.quantity === 3 ? "Mayor (3u)" : "Docena (12u)"}</span><strong>{tier.priceLabel}</strong>
              </div>
            ))}
          </div>
          <div className="product-admin-row__actions">
            <button className="product-admin-row__detail" type="button" aria-label={`Abrir ${product.title}`} onClick={onSelect}>
              <Eye size={15} aria-hidden="true" /> Abrir
            </button>
            {onPublish ? (
              <button className="product-admin-row__detail is-publish" type="button"
                aria-label={`Publicar ${product.title}`} disabled={publishDisabled || publishing || published} onClick={onPublish}>
                <Upload size={15} aria-hidden="true" /> {published ? "Publicado" : publishing ? "Publicando…" : "Publicar"}
              </button>
            ) : null}
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className={isSelected ? "product-admin-row is-selected" : "product-admin-row"}>
      <div className="product-admin-row__selectionCell">
        {onToggleSelection ? (
          <button
            className="product-admin-row__selection"
            type="button"
            aria-pressed={isSelected}
            aria-label={
              isSelected
                ? `Quitar ${product.title} de la selección`
                : `Seleccionar ${product.title}`
            }
            onClick={onToggleSelection}
          >
            {isSelected ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
          </button>
        ) : null}
      </div>

      <div className="product-admin-row__identity">
        <div className="product-admin-row__image">
          {product.img ? (
            <img src={product.img} alt="" loading="lazy" />
          ) : (
            <ImageOff size={16} strokeWidth={1.8} aria-hidden="true" />
          )}
        </div>

        <div>
          <code>{product.code ?? "Sin código"}</code>
          <strong>{product.title}</strong>
        </div>
      </div>

      <span className="product-admin-row__category">{product.category}</span>

      <span className="product-admin-row__status">{presentation.statusLabel}</span>
      <strong className="product-admin-row__price">{presentation.unitPriceLabel}</strong>

      <span className={`product-admin-row__stock is-${presentation.stockTone}`}>
        {presentation.stockLabel}
      </span>

      <div className="product-admin-row__actions">
        <button
          className="product-admin-row__detail"
          type="button"
          aria-label={`Abrir ${product.title}`}
          onClick={onSelect}
        >
          <Eye size={15} aria-hidden="true" />
          Abrir
        </button>
        {onPublish && (
          <button
            className="product-admin-row__detail"
            type="button"
            aria-label={`Publicar ${product.title}`}
            disabled={publishDisabled || product.status === "publicado"}
            onClick={onPublish}
          >
            {product.status === "publicado" ? "Publicado" : publishing ? "Publicando…" : "Publicar"}
          </button>
        )}
      </div>
    </article>
  );
}
