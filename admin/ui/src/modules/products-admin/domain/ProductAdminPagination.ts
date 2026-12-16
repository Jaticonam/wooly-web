export const PRODUCT_ADMIN_PAGE_SIZES = [25, 50, 100, 200] as const;
export type ProductAdminPageSize = typeof PRODUCT_ADMIN_PAGE_SIZES[number];
export const DEFAULT_PRODUCT_ADMIN_PAGE_SIZE: ProductAdminPageSize = 50;

/** Pagina una colección ya filtrada y ordenada, sin mutarla ni consultar CORE. */
export function paginateAdminProducts<T>(
  products: readonly T[],
  requestedPage: number,
  pageSize: ProductAdminPageSize,
) {
  const total = products.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Number.isSafeInteger(requestedPage) ? requestedPage : 1;
  const page = Math.min(pageCount, Math.max(1, safePage));
  const offset = (page - 1) * pageSize;
  return {
    items: products.slice(offset, offset + pageSize),
    page, pageCount, total,
    start: total > 0 ? offset + 1 : 0,
    end: Math.min(offset + pageSize, total),
  };
}
