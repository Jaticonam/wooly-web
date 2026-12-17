import { Check, Eye, ImageOff, Minus } from "lucide-react";
import { useState } from "react";
import type {
  ProductAdminColumnVisibility,
  ProductAdminDensity,
} from "@/modules/products-admin/domain/ProductAdminDisplay";

import { resolveProductAdminPresentation } from "@/modules/products-admin/presentation/ProductAdminPresentation";

import type { Product } from "@wooly/contracts/types/product";

import "./ProductAdminTable.css";

interface ProductAdminTableProps {
  products: readonly Product[];
  selectedProductIds: ReadonlySet<string>;
  columns: ProductAdminColumnVisibility;
  density: ProductAdminDensity;
  onSelectProduct: (product: Product) => void;
  onPublishProduct?: ((product: Product) => void) | undefined;
  publishingProductId?: string | null | undefined;
  onToggleProductSelection?: ((product: Product) => void) | undefined;
  professional?: boolean;
  onTogglePageSelection?: (() => void) | undefined;
}

function ProductTableThumbnail({ src, title }: { src: string; title: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="product-admin-table__image">
      {src.trim() && !failed ? (
        <img src={src} alt={title} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span role="img" aria-label={`Imagen no disponible para ${title}`}>
          <ImageOff size={15} strokeWidth={1.8} aria-hidden="true" />
        </span>
      )}
    </div>
  );
}

export default function ProductAdminTable({
  products,
  selectedProductIds,
  columns,
  density,
  onSelectProduct,
  onPublishProduct,
  publishingProductId,
  onToggleProductSelection,
  professional = false,
  onTogglePageSelection,
}: ProductAdminTableProps) {
  const pageSelected = products.filter(product => selectedProductIds.has(product.id)).length;
  const allPageSelected = products.length > 0 && pageSelected === products.length;
  const pageSelectionState = allPageSelected ? true : pageSelected > 0 ? "mixed" : false;
  return (
    <div className={`product-admin-table is-${density}${professional ? " is-professional" : ""}`}
      role={professional ? "region" : undefined}
      aria-label={professional ? "Tabla administrativa de productos" : undefined}
      tabIndex={professional ? 0 : undefined}>
      <table>
        <thead>
          <tr>
            <th scope="col" className="product-admin-table__selectionColumn" aria-label="Selección">
              {professional ? (
                <button type="button" className="product-admin-table__selection"
                  aria-label={allPageSelected ? "Deseleccionar página de tabla" : "Seleccionar página de tabla"}
                  aria-pressed={pageSelectionState}
                  title={`${pageSelected} de ${products.length} seleccionados en esta página`}
                  disabled={!onTogglePageSelection || products.length === 0}
                  onClick={onTogglePageSelection}>
                  {allPageSelected ? <Check size={13} aria-hidden="true" /> : pageSelected > 0 ? <Minus size={13} aria-hidden="true" /> : null}
                </button>
              ) : null}
            </th>

            <th scope="col">Código</th>

            <th scope="col">Producto</th>

            {columns.image ? <th scope="col">Imagen</th> : null}

            {columns.category ? <th scope="col">Categoría</th> : null}

            {columns.status ? <th scope="col">Estado</th> : null}

            {columns.price ? <th scope="col" className={professional ? "product-admin-table__numericHeader" : undefined}>Precio</th> : null}

            {columns.stock ? <th scope="col">Stock</th> : null}

            {columns.priority ? <th scope="col" className={professional ? "product-admin-table__numericHeader" : undefined}>Prioridad</th> : null}

            <th scope="col" className="product-admin-table__actionColumn">Acciones</th>
          </tr>
        </thead>

        <tbody>
          {products.map((product) => {
            const presentation = resolveProductAdminPresentation(product);

            const isSelected = selectedProductIds.has(product.id);
            const isPublished = professional ? presentation.policy.status === "publicado" : product.status === "publicado";

            return (
              <tr key={product.id} className={isSelected ? "is-selected" : ""}>
                <td className="product-admin-table__selectionColumn">
                  <button
                    type="button"
                    className="product-admin-table__selection"
                    aria-pressed={isSelected}
                    aria-label={
                      isSelected
                        ? `Quitar ${product.title} de la selección`
                        : `Seleccionar ${product.title}`
                    }
                    disabled={professional && !onToggleProductSelection}
                    onClick={() => onToggleProductSelection?.(product)}
                  >
                    {isSelected ? <Check size={13} strokeWidth={2.4} aria-hidden="true" /> : null}
                  </button>
                </td>

                <td>
                  <code>{product.code ?? "Sin código"}</code>
                </td>

                <td>
                  <strong className="product-admin-table__title" title={professional ? product.title : undefined}>{product.title}</strong>
                </td>

                {columns.image ? (
                  <td>
                    {professional ? (
                      <ProductTableThumbnail key={product.img} src={product.img} title={product.title} />
                    ) : (
                      <div className="product-admin-table__image">
                        {product.img ? (
                          <img src={product.img} alt="" loading="lazy" />
                        ) : (
                          <ImageOff size={15} strokeWidth={1.8} aria-hidden="true" />
                        )}
                      </div>
                    )}
                  </td>
                ) : null}

                {columns.category ? (
                  <td className="product-admin-table__category">{product.category}</td>
                ) : null}

                {columns.status ? (
                  <td>
                    <span className={`product-admin-table__status${professional && isPublished ? " is-published" : ""}`}>{presentation.statusLabel}</span>
                  </td>
                ) : null}

                {columns.price ? (
                  <td className="product-admin-table__price">{presentation.unitPriceLabel}</td>
                ) : null}

                {columns.stock ? (
                  <td>
                    <span className={`product-admin-table__stock is-${presentation.stockTone}`}>
                      {presentation.stockLabel}
                    </span>
                  </td>
                ) : null}

                {columns.priority ? (
                  <td className="product-admin-table__priority">
                    {typeof product.priority === "number" && (!professional || Number.isFinite(product.priority)) ? product.priority : "—"}
                  </td>
                ) : null}

                <td className="product-admin-table__actionColumn">
                  <button
                    type="button"
                    className="product-admin-table__detail"
                    aria-label={`Abrir ${product.title}`}
                    onClick={() => onSelectProduct(product)}
                  >
                    <Eye size={15} strokeWidth={1.9} aria-hidden="true" />
                    Abrir
                  </button>
                  {onPublishProduct && (
                    <button
                      className="product-admin-table__detail"
                      type="button"
                      aria-label={`Publicar ${product.title}`}
                      disabled={!!publishingProductId || isPublished}
                      onClick={() => onPublishProduct(product)}
                    >
                      {isPublished
                        ? "Publicado"
                        : publishingProductId === product.id
                          ? "Publicando…"
                          : "Publicar"}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
