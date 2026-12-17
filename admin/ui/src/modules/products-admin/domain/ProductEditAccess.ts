/** WPM-03D.1 — diagnóstico de visibilidad; no sustituye la autorización de CORE. */
export const PRODUCT_EDIT_TEST_BRAND = "9c9db775-ad35-4f39-959c-d9c5ce9a123a";
export const PRODUCT_EDIT_LOCAL_ORIGIN = "http://localhost:8000";

export type ProductEditBlock =
  | "SESSION" | "DEV" | "PROTECTED_MODE" | "BRAND" | "ROLE"
  | "ORIGIN" | "PROXY" | "CATALOG" | "REFRESH" | "PRODUCT";

export interface ProductEditAccess {
  allowed: boolean;
  blockers: readonly ProductEditBlock[];
}

interface ProductEditContext {
  authenticated: boolean;
  development: boolean;
  protectedMode: boolean;
  testBrand: boolean;
  authorizedRole: boolean;
  localOrigin: boolean;
  protectedProxy: boolean;
  catalogReady: boolean;
  refreshing: boolean;
  productAvailable: boolean;
}

export const PRODUCT_EDIT_BLOCK_LABELS: Record<ProductEditBlock, string> = {
  SESSION: "Sesión administrativa no validada.",
  DEV: "El perfil de edición solo está habilitado en desarrollo.",
  PROTECTED_MODE: "Modo de productos protegidos no habilitado en el entorno.",
  BRAND: "La marca actual no corresponde a WOOLY TEST.",
  ROLE: "Se requiere rol OWNER o ADMIN para la marca actual.",
  ORIGIN: "La edición requiere http://localhost:8000.",
  PROXY: "Proxy administrativo local no autorizado.",
  CATALOG: "El catálogo de CORE no está disponible o vigente.",
  REFRESH: "Actualización de productos en curso.",
  PRODUCT: "El producto no está confirmado en el catálogo de la marca.",
};

export function resolveProductEditAccess(context: ProductEditContext): ProductEditAccess {
  const checks: readonly [boolean, ProductEditBlock][] = [
    [context.authenticated, "SESSION"],
    [context.development, "DEV"],
    [context.protectedMode, "PROTECTED_MODE"],
    [context.testBrand, "BRAND"],
    [context.authorizedRole, "ROLE"],
    [context.localOrigin, "ORIGIN"],
    [context.protectedProxy, "PROXY"],
    [context.catalogReady, "CATALOG"],
    [!context.refreshing, "REFRESH"],
    [context.productAvailable, "PRODUCT"],
  ];
  const blockers = checks.filter(([passed]) => !passed).map(([, code]) => code);
  return { allowed: blockers.length === 0, blockers };
}
