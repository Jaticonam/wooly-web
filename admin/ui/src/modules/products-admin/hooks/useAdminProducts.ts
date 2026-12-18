import { useQuery } from "@tanstack/react-query";
import type { Product } from "@wooly/contracts/types/product";
import { loadProtectedBrandProducts } from "../integrations/JungCoreProtectedProducts";
import { mapProtectedAdminProduct } from "../integrations/JungCoreProtectedProductAdapter";
import { AdminAuthHttpError, loadAdminSession, loadBrandAdminConfiguration } from "@/modules/admin-auth/services/AdminAuthClient";

export const PRODUCT_ADMIN_AUTO_REFRESH_MS = 5 * 60 * 1000;

/** Producción usa exclusivamente la lectura autenticada por marca.
 * El selector anterior queda limitado al desarrollo y las pruebas.
 */
export function resolveProtectedProductMode(
  production: boolean,
  configured: string | undefined,
): boolean {
  return production || configured === "true";
}

export const PRODUCT_ADMIN_PROTECTED_MODE = resolveProtectedProductMode(
  import.meta.env.PROD,
  import.meta.env.VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS,
);

export interface AdminProductsResult {
  data: Product[];
  isLoading: boolean;
  isFullCatalogLoaded: boolean;
  error: Error | null;
  categories: { id: string; name: string }[];
  reload: () => Promise<void>;
  // Instantánea devuelta por la lectura autenticada, no por el estado anterior del hook.
  reloadSnapshot?: () => Promise<Product[]>;
  // Metadatos de lectura; opcionales para consumidores y dobles existentes.
  lastSuccessfulAt?: number | null;
  isFetching?: boolean;
}

export function useAdminProducts(brandId?: string): AdminProductsResult {
  const protectedReady = !!brandId;

  const protectedCatalog = useQuery({
    refetchInterval: PRODUCT_ADMIN_AUTO_REFRESH_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    queryKey: ["products-admin", "protected", brandId],
    enabled: protectedReady,
    retry: false,
    queryFn: async () => {
      if (!brandId) throw new Error("WOOLY_ADMIN_BRAND_REQUIRED");
      const session = await loadAdminSession();
      const accesses = session.accesses.filter((access) => access.brand.slug === "wooly");
      if (session.authenticated !== true || accesses.length !== 1 || accesses[0].brand.id !== brandId) {
        throw new AdminAuthHttpError(403, "WOOLY_ADMIN_BRAND_MISMATCH");
      }
      // El catálogo y sus categorías deben pertenecer a la MISMA marca autenticada.
      const [configuration, raw] = await Promise.all([
        loadBrandAdminConfiguration(brandId),
        loadProtectedBrandProducts(brandId),
      ]);
      if (!configuration.success || configuration.data.brandId !== brandId) {
        throw new Error("WOOLY_ADMIN_CONFIGURATION_MISMATCH");
      }
      const categories = configuration.data.categories.map((category) => ({
        id: category.id,
        slug: category.slug,
        name: category.name,
      }));
      return {
        products: raw.map((product) => mapProtectedAdminProduct(product, categories)),
        categories: categories.map((category) => ({ id: category.slug, name: category.name })),
      };
    },
  });

  const reloadSnapshot = async (): Promise<Product[]> => {
    if (!protectedReady) throw new Error("WOOLY_ADMIN_BRAND_REQUIRED");
    const result = await protectedCatalog.refetch({ throwOnError: true, cancelRefetch: true });
    if (!result.isSuccess || !result.data) throw new Error("WOOLY_ADMIN_CATALOG_NOT_CONFIRMED");
    return result.data.products;
  };

  return {
    data: protectedReady && protectedCatalog.isSuccess ? protectedCatalog.data?.products ?? [] : [],
    isLoading: !brandId || protectedCatalog.isLoading,
    isFullCatalogLoaded: protectedReady && protectedCatalog.isSuccess,
    error: protectedCatalog.error,
    lastSuccessfulAt: protectedReady && protectedCatalog.dataUpdatedAt > 0 ? protectedCatalog.dataUpdatedAt : null,
    isFetching: protectedReady && protectedCatalog.isFetching,
    categories: protectedReady && protectedCatalog.isSuccess ? protectedCatalog.data?.categories ?? [] : [],
    reload: async () => { if (protectedReady) await reloadSnapshot(); },
    reloadSnapshot,
  };
}
