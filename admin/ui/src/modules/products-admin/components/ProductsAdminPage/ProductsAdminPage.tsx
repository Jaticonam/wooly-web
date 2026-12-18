import { inventoryUnavailable } from "../../domain/ProductAdminInventory";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FileStack,
  PackageCheck,
  PackageOpen,
  PackageX,
  ReceiptText,
  RefreshCw,
  X,
} from "lucide-react";

import { useNavigate } from "react-router-dom";

import AdminShell from "@/modules/admin/components/AdminShell/AdminShell";

import { useAdminAuth } from "@/modules/admin-auth/context/AdminAuthContext";
import {
  loadAdminProductPublicationReadiness,
  resolveAdminCoreUrl,
  publishAdminProduct,
  type AdminPublicationConfirmations,
  type AdminPublicationReadiness,
} from "@/modules/admin-auth/services/AdminAuthClient";
import { publicationErrorMessage } from "../../domain/PublicationFeedback";
import { PRODUCT_EDIT_LOCAL_ORIGIN, PRODUCT_EDIT_TEST_BRAND, resolveProductEditAccess } from "../../domain/ProductEditAccess";
import ProductPublicationDialog, { PublicationCheck } from "../ProductPublicationDialog/ProductPublicationDialog";
import BulkProductPublicationDialog from "../BulkProductPublicationDialog/BulkProductPublicationDialog";
import { getCampaignComputedStatus } from "@wooly/contracts/catalog/domain/CampaignRules";

import { useAdminProducts } from "../../hooks/useAdminProducts";


import ProductAdminExplorer from "@/modules/products-admin/components/ProductAdminExplorer/ProductAdminExplorer";
import ProductDetailDrawer from "@/modules/products-admin/components/ProductDetailDrawer/ProductDetailDrawer";
import ProductsToolbar from "@/modules/products-admin/components/ProductsToolbar/ProductsToolbar";
import { sortAdminProducts, type ProductAdminSort } from "../../domain/ProductAdminSort";
import { PRODUCT_ADMIN_PAGE_SIZES, paginateAdminProducts, type ProductAdminPageSize } from "../../domain/ProductAdminPagination";

import {
  EMPTY_PRODUCT_ADMIN_FILTERS,
  filterAdminProducts,
  hasActiveProductAdminFilters,
  type ProductAdminFilterState,
} from "@/modules/products-admin/domain/ProductAdminFilters";

import {
  summarizeProductAdminOperations,
  resolveProductAdminOperationalState,
} from "@/modules/products-admin/domain/ProductAdminOperationalState";

import {
  areAllVisibleProductsSelected,
  summarizeProductAdminSelection,
  toggleProductAdminSelection,
  toggleVisibleProductAdminSelection,
} from "@/modules/products-admin/domain/ProductAdminSelection";

import type { ProductAdminDensity, ProductAdminOptionalColumnKey } from "@/modules/products-admin/domain/ProductAdminDisplay";
import { defaultProductAdminPreferences, loadProductAdminPreferences, saveProductAdminPreferences } from "../../domain/ProductAdminPreferences";

import type { ProductAdminViewMode } from "@/modules/products-admin/domain/ProductAdminViewMode";

import type { Campaign, Product } from "@wooly/contracts/types/product";

import { createCatalogWorkspaceHandoff } from "@/modules/catalog-tools/domain/CatalogWorkspaceHandoff";

import CreateProductPanel from "../CreateProductPanel/CreateProductPanel";
import { jungCoreProtectedProductCreation } from "../../integrations/jungCore/JungCoreProtectedProductCreation";
import type { CreatedCanonicalProduct } from "../../integrations/jungCore/JungCoreProductCreation";
import { resolveCreatedProfile } from "../../domain/ProductCreationHandoff";

import "./ProductsAdminPage.css";
import ProductCommercialEditor from "../ProductDetailDrawer/ProductCommercialEditor";
import ProductTierPriceEditor from "../ProductDetailDrawer/ProductTierPriceEditor";
import ProductInventoryEditor from "../ProductDetailDrawer/ProductInventoryEditor";
import ProductMerchandisingEditor from "../ProductDetailDrawer/ProductMerchandisingEditor";
import "./ProductExplorerVisualV2.css";

const METRIC_FILTERS = {
  total: EMPTY_PRODUCT_ADMIN_FILTERS,
  published: { ...EMPTY_PRODUCT_ADMIN_FILTERS, status: "publicado" },
  preparing: { ...EMPTY_PRODUCT_ADMIN_FILTERS, status: "borrador" },
  outOfStock: { ...EMPTY_PRODUCT_ADMIN_FILTERS, stock: "out" },
} as const satisfies Record<string, ProductAdminFilterState>;

type MetricKey = keyof typeof METRIC_FILTERS;

function matchesMetricFilter(filters: ProductAdminFilterState, metric: MetricKey): boolean {
  const target = METRIC_FILTERS[metric];
  return !filters.search.trim() && filters.categoryId === target.categoryId &&
    filters.campaignId === target.campaignId && filters.stock === target.stock &&
    filters.status === target.status;
}

function normalizedStatus(product: Product): string {
  return String(product.status ?? "")
    .trim()
    .toLowerCase();
}

export default function ProductsAdminPage() {
  const navigate = useNavigate();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshing = useRef(false);


  const [filters, setFilters] = useState<ProductAdminFilterState>(EMPTY_PRODUCT_ADMIN_FILTERS);
  const [preferences, setPreferences] = useState(() => loadProductAdminPreferences());
  const { sort, pageSize, viewMode, density, columns } = preferences;
  const [requestedPage, setRequestedPage] = useState(1);

  useEffect(() => { saveProductAdminPreferences(preferences); }, [preferences]);

  const setSort = (sort: ProductAdminSort) => setPreferences(current => ({ ...current, sort }));
  const setPageSize = (pageSize: ProductAdminPageSize) => setPreferences(current => ({ ...current, pageSize }));
  const setViewMode = (viewMode: ProductAdminViewMode) => setPreferences(current => ({ ...current, viewMode }));
  const setDensity = (density: ProductAdminDensity) => setPreferences(current => ({ ...current, density }));
  const resetDisplayPreferences = () => {
    setPreferences(defaultProductAdminPreferences());
    setRequestedPage(1);
  };

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [commercialCorrectionId, setCommercialCorrectionId] = useState<string | null>(null);

  const [selectedProductIds, setSelectedProductIds] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );

  const auth = useAdminAuth();
  const {
    data: coreProducts,
    isLoading,
    isFullCatalogLoaded,
    error,
    categories,
    lastSuccessfulAt,
    isFetching,
    reload,
    reloadSnapshot,
  } = useAdminProducts(auth.configuration?.brandId);

  const isReady = !!auth.configuration?.brandId && isFullCatalogLoaded && !error;
  const updatingCatalog = isRefreshing || !!isFetching;
  const catalogActionsReady = isReady && !isRefreshing;
  const lastRead = typeof lastSuccessfulAt === "number" && Number.isFinite(lastSuccessfulAt) && lastSuccessfulAt > 0 && Number.isFinite(new Date(lastSuccessfulAt).getTime())
    ? new Date(lastSuccessfulAt) : null;
  const products = useMemo(
    () => (isReady ? coreProducts : []).filter(
      product => !["archived", "archivado"].includes(normalizedStatus(product))
    ),
    [coreProducts, isReady],
  );

  const brandId = auth.configuration?.brandId;
  const authorizedRole = !!brandId && !!auth.session?.accesses.some(
    (access) => access.brand.id === brandId && ["OWNER", "ADMIN"].includes(access.role),
  );
  const canPublish = catalogActionsReady && authorizedRole;
  // No solicitudes adicionales ni cambios de entorno: solo evaluación de condiciones locales.
  const editAccess = resolveProductEditAccess({
    authenticated: auth.status === "authenticated" && auth.session?.authenticated === true,
    development: import.meta.env.DEV,
    protectedMode: import.meta.env.VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS === "true",
    testBrand: brandId === PRODUCT_EDIT_TEST_BRAND,
    authorizedRole,
    localOrigin: window.location.origin === PRODUCT_EDIT_LOCAL_ORIGIN,
    protectedProxy: resolveAdminCoreUrl("/admin-auth/me") === "/jung-core/admin-auth/me",
    catalogReady: isReady,
    refreshing: isRefreshing,
    productAvailable: !!selectedProduct && products.some(product => product.id === selectedProduct.id),
  });
  const creationBlockers = editAccess.blockers.filter(blocker => blocker !== "PRODUCT");
  const campaigns = useMemo<Campaign[]>(
    () =>
      (auth.configuration?.campaigns ?? []).map((campaign) => {
        const dates = {
          startDate: campaign.startsAt ?? "",
          endDate: campaign.endsAt ?? "",
          publicationStatus:
            campaign.publicationStatus.toUpperCase() === "PUBLISHED"
              ? "publicado"
              : campaign.publicationStatus.toUpperCase() === "DRAFT"
                ? "borrador"
                : "oculto",
        };
        return {
          id: campaign.id,
          name: campaign.name,
          icon: campaign.icon ?? "",
          color: campaign.color ?? "",
          themeToken: campaign.themeToken ?? "",
          colorClass: "",
          priority: campaign.priority,
          ...dates,
          computedStatus: getCampaignComputedStatus(dates),
        };
      }),
    [auth.configuration?.campaigns],
  );
  const [publishingProductId, setPublishingProductId] = useState<string | null>(null);
  const [bulkReview, setBulkReview] = useState<{
    brandId: string; products: readonly Product[]; selectedCount: number; outsidePage: number;
  } | null>(null);
  const bulkPublishing = bulkReview !== null;
  const publishing = useRef(false);
  const [publishError, setPublishError] = useState("");
  const [publishSuccess, setPublishSuccess] = useState("");
  const [publicationReview, setPublicationReview] = useState<{
    product: Product;
    readiness: AdminPublicationReadiness;
  } | null>(null);
  const reviewSequence = useRef(0);
  const submittingRef = useRef(false);
  const [publicationRefreshing, setPublicationRefreshing] = useState(false);
  const [publicationSubmitting, setPublicationSubmitting] = useState(false);

  // Permite reconsultar tras un fallo de catálogo, nunca saltar sesión, marca, rol u origen.
  const canContinueCreation = creationBlockers.every(blocker => blocker === "CATALOG") &&
    !bulkPublishing && !publicationReview && !selectedProduct;
  const creationSessionId = auth.session?.user.id;
  const creationScope = useRef<{brandId?: string; userId?: string; allowed: boolean} | null>(null);
  useLayoutEffect(() => {
    creationScope.current = { brandId, userId: creationSessionId, allowed: canContinueCreation };
    return () => { creationScope.current = null; };
  }, [brandId, creationSessionId, canContinueCreation]);

  const openCreatedProfile = async (created: CreatedCanonicalProduct): Promise<boolean> => {
    const initial = creationScope.current;
    if (!initial?.allowed || !initial.userId || initial.brandId !== created.brandId ||
        !reloadSnapshot || refreshing.current || publishing.current) return false;
    refreshing.current = true;
    try {
      const snapshot = await reloadSnapshot();
      const current = creationScope.current;
      if (!current?.allowed || current.brandId !== initial.brandId || current.userId !== initial.userId ||
          publishing.current) return false;
      const confirmed = resolveCreatedProfile(snapshot, created, current.brandId);
      if (!confirmed) return false;
      setSelectedProduct(confirmed);
      return true;
    } finally {
      refreshing.current = false;
    }
  };

  const closePublicationReview = () => {
    if (submittingRef.current) return;
    reviewSequence.current++;
    setPublicationReview(null);
    setPublishingProductId(null);
    publishing.current = false;
  };

  const publishProduct = async (product: Product) => {
    if (!canPublish || !brandId || publishing.current || bulkPublishing || publicationReview ||
        ["publicado", "published"].includes(normalizedStatus(product)) ||
        !products.some(current => current.id === product.id &&
          !["publicado", "published"].includes(normalizedStatus(current))))
      return;

    publishing.current = true;
    const sequence = ++reviewSequence.current;
    setPublishingProductId(product.id);
    setPublishError("");
    setPublishSuccess("");

    try {
      const response = await loadAdminProductPublicationReadiness(brandId, product.id);
      if (sequence !== reviewSequence.current) return;
      if (!response.success || response.data.productId !== product.id) {
        throw new Error("No se pudo verificar la publicación del producto.");
      }

      setPublicationReview({
        product,
        readiness: response.data,
      });
    } catch (error) {
      if (sequence !== reviewSequence.current) return;
      setPublishError(
        publicationErrorMessage(error),
      );
      publishing.current = false;
      setPublishingProductId(null);
    }
  };

  const confirmPublication = async (confirmations: AdminPublicationConfirmations) => {
    if (!publicationReview || !brandId || submittingRef.current || publishError || publicationSubmitting || !canPublish ||
        !products.some(product => product.id === publicationReview.product.id)) return;

    submittingRef.current = true;
    setPublicationSubmitting(true);
    setPublishError("");

    try {
      const { product, readiness } = publicationReview;
      if (readiness.blockers.length > 0) return;

      const response = await publishAdminProduct(brandId, product.id, confirmations);
      if (!response.success) throw new Error(response.message);
      const published = response.data;
      if (!published || typeof published !== "object" ||
          !("id" in published) || published.id !== product.id ||
          !("status" in published) || published.status !== "PUBLISHED") {
        throw new Error("CORE no confirmó el estado publicado. Actualiza el listado antes de reintentar.");
      }

      setPublishSuccess(`${product.title}: publicación confirmada por JUNG CORE.`);
      setPublicationRefreshing(true);
      try {
        await reload();
      } catch {
        setPublishError("CORE confirmó la publicación, pero no se pudo actualizar el listado. Pulsa Actualizar productos para volver a cargarlo.");
      }
      setPublicationReview(null);
    } catch (error) {
      setPublishError(
        publicationErrorMessage(error),
      );
    } finally {
      submittingRef.current = false;
      setPublicationRefreshing(false);
      setPublicationSubmitting(false);
      publishing.current = false;
      setPublishingProductId(null);
    }
  };

  useEffect(() => {
    setSelectedProduct((current) =>
      current ? (products.find((product) => product.id === current.id) ??
        (isReady ? null : current)) : null,
    );

    if (!isReady) return;

    const eligible = new Set(products.map(product => product.id));

    setSelectedProductIds(current => {
      const next = new Set([...current].filter(id => eligible.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [products, isReady]);

  useEffect(() => {
    if (
      isReady && publicationReview && !publicationSubmitting &&
      !products.some(product => product.id === publicationReview.product.id)
    ) {
      setPublicationReview(null);
      setPublishingProductId(null);
      publishing.current = false;
    }
  }, [products, isReady, publicationReview, publicationSubmitting]);

  const filteredProducts = useMemo(
    () => filterAdminProducts(products, filters, {
      categories,
      campaigns: auth.configuration?.campaigns,
      badges: auth.configuration?.badgeDefinitions,
    }),
    [products, filters, categories, auth.configuration?.campaigns, auth.configuration?.badgeDefinitions],
  );

  const orderedProducts = useMemo(() => sortAdminProducts(filteredProducts, sort), [filteredProducts, sort]);

  const pagination = useMemo(
    () => paginateAdminProducts(orderedProducts, requestedPage, pageSize),
    [orderedProducts, requestedPage, pageSize],
  );

  useEffect(() => {
    if (isReady && requestedPage !== pagination.page) setRequestedPage(pagination.page);
  }, [isReady, requestedPage, pagination.page]);

  const changeFilters = (next: ProductAdminFilterState) => {
    setFilters(next);
    setRequestedPage(1);
  };
  const changeSort = (next: ProductAdminSort) => {
    setSort(next);
    setRequestedPage(1);
  };

  const visibleProductIds = useMemo(
    () => pagination.items.map((product) => product.id),
    [pagination.items],
  );

  const allVisibleSelected = useMemo(
    () => areAllVisibleProductsSelected(selectedProductIds, visibleProductIds),
    [selectedProductIds, visibleProductIds],
  );

  const filteredProductIds = useMemo(() => filteredProducts.map(product => product.id), [filteredProducts]);
  const allFilteredSelected = areAllVisibleProductsSelected(selectedProductIds, filteredProductIds);
  const selectionSummary = useMemo(
    () => summarizeProductAdminSelection(selectedProductIds, filteredProductIds, visibleProductIds),
    [selectedProductIds, filteredProductIds, visibleProductIds],
  );
  const selectedProducts = useMemo(
    () => products.filter(product => selectedProductIds.has(product.id)),
    [products, selectedProductIds],
  );
  const publicationCandidates = useMemo(
    () => selectedProducts.filter(product => !["publicado", "published"].includes(normalizedStatus(product))),
    [selectedProducts],
  );
  const bulkScopeAvailable = !!bulkReview && canPublish && bulkReview.brandId === brandId &&
    bulkReview.products.every(product => publicationCandidates.some(current => current.id === product.id));

  const operationalSummary = useMemo(
    () => summarizeProductAdminOperations(filteredProducts),
    [filteredProducts],
  );

  const summary = useMemo(() => {
    const result = { total: products.length, published: 0, preparing: 0, outOfStock: 0 };
    for (const product of products) {
      const state = resolveProductAdminOperationalState(product);
      if (state.policy.status === "publicado") result.published += 1;
      if (state.policy.status === "borrador") result.preparing += 1;
      if (state.inventoryState === "out") result.outOfStock += 1;
    }
    return result;
  }, [products]);

  const metricCards = [
    { key: "total", label: "Total", action: "Ver todos los productos", icon: Boxes, tone: "" },
    { key: "published", label: "Publicados", action: "Filtrar productos publicados", icon: PackageCheck, tone: "is-positive" },
    { key: "preparing", label: "En preparación", action: "Filtrar productos en preparación", icon: PackageOpen, tone: "is-warning" },
    { key: "outOfStock", label: "Sin stock", action: "Filtrar productos sin stock", icon: PackageX, tone: "is-danger" },
  ] as const;

  const applyMetricFilter = (metric: MetricKey) => {
    if (!catalogActionsReady) return;
    // Los indicadores muestran cifras globales: reemplazar todos los filtros
    // hace coincidir la cifra con el resultado, sin tocar selección ni orden.
    changeFilters({ ...METRIC_FILTERS[metric] });
  };

  const toggleProductSelection = (product: Product) => {
    if (!catalogActionsReady || bulkPublishing || !products.some(current => current.id === product.id)) return;
    setSelectedProductIds((current) => toggleProductAdminSelection(current, product.id));
  };

  const toggleVisibleSelection = () => {
    if (!catalogActionsReady || bulkPublishing) return;
    setSelectedProductIds((current) =>
      toggleVisibleProductAdminSelection(current, visibleProductIds),
    );
  };

  const toggleFilteredSelection = () => {
    if (!catalogActionsReady || bulkPublishing || filteredProductIds.length === 0) return;
    setSelectedProductIds(current => toggleVisibleProductAdminSelection(current, filteredProductIds));
  };

  const clearSelection = () => {
    if (bulkPublishing) return;
    setSelectedProductIds(new Set<string>());
  };

  const toggleColumn = (column: ProductAdminOptionalColumnKey) => {
    setPreferences(current => ({
      ...current,
      columns: { ...current.columns, [column]: !current.columns[column] },
    }));
  };

  const publishSelectedProducts = () => {
    if (!canPublish || !brandId || publishing.current || publicationReview || bulkPublishing) return;
    if (publicationCandidates.length === 0) return;
    // Congelar el alcance revisado: un rerender o una recarga no reinician el diálogo.
    setBulkReview({
      brandId,
      products: publicationCandidates,
      selectedCount: selectedProducts.length,
      outsidePage: publicationCandidates.filter(product => !visibleProductIds.includes(product.id)).length,
    });
  };
  const openCatalogs = () => {
    if (!catalogActionsReady || bulkPublishing || selectedProducts.length === 0) return;
    navigate("/admin/catalogos", {
      state: createCatalogWorkspaceHandoff(selectedProducts.map(product => product.id)),
    });
  };
  return (
    <AdminShell title="Productos">
      <main className="products-admin-page">
        <header className="products-admin-page__hero">
          <div className="products-admin-page__heroCopy">
            <div className="products-admin-page__eyebrow">
              <span>PRODUCT EXPLORER</span>


            </div>

            <div className="products-admin-page__titleRow">
              <h1>Productos</h1>
              <small className="products-admin-page__coreBadge">
                {error ? "Catálogo no disponible" : isReady ? "Productos desde JUNG CORE" : isLoading ? "Consultando JUNG CORE…" : "Catálogo sin verificar"}
              </small>
            </div>

            <p>
              Explora y administra productos. Envía una selección al módulo Catálogos cuando lo necesites.
            </p>
          </div>

          <CreateProductPanel provider={jungCoreProtectedProductCreation}
            onCreated={openCreatedProfile}
            onOpenExisting={id => {
              if (creationBlockers.length || !catalogActionsReady || bulkPublishing || publicationReview || publishing.current) return false;
              const existing = products.find(product => product.id === id);
              if (!existing) return false;
              setSelectedProduct(existing);
              return true;
            }}
            access={{ allowed: creationBlockers.length === 0, canContinue: canContinueCreation, reason: creationBlockers.length ? `Alta restringida a CORE TEST · ${creationBlockers.join(" · ")}` : "" }} />

          <div className="products-admin-page__syncActions" role="group" aria-label="Consulta de productos">
            <button
              className="products-admin-page__syncButton products-admin-page__refreshButton"
              type="button"
              aria-label="Actualizar productos"
              title="Actualizar productos desde JUNG CORE (solo lectura)"
              aria-describedby="products-admin-last-read"
              disabled={updatingCatalog || !brandId}
              onClick={async () => {
                if (refreshing.current || updatingCatalog || !brandId) return;
                refreshing.current = true;
                setIsRefreshing(true);
                try {
                  await reload();
                  setPublishError("");
                } catch {
                  setPublishError("No se pudo actualizar el listado desde CORE. Inténtalo de nuevo.");
                } finally {
                  refreshing.current = false;
                  setIsRefreshing(false);
                }
              }}
            >
              <RefreshCw size={17} strokeWidth={1.9} aria-hidden="true" className={updatingCatalog ? "is-refreshing" : undefined} />
            </button>
            <div id="products-admin-last-read" className="products-admin-page__lastRead" aria-live="polite">
              <span>{updatingCatalog ? "Consultando…" : error ? "Consulta fallida" : "Última consulta exitosa"}</span>
              {lastRead ? <time dateTime={lastRead.toISOString()}>{lastRead.toLocaleString("es-PE", {
                timeZone: "America/Lima", day: "2-digit", month: "2-digit",
                year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
              })}</time> : <small>Sin registro</small>}
              {lastRead && error && !updatingCatalog ? <small>Lectura anterior · no vigente</small> : null}
            </div>

          </div>
        </header>



        <section className="products-admin-page__metrics" aria-label="Resumen de productos">
          {metricCards.map(({ key, label, action, icon: MetricIcon, tone }) => (
            <button
              key={key}
              type="button"
              className={`products-admin-page__metric${key === "total" ? " is-total" : ""}`}
              aria-label={`${action}: ${isReady ? summary[key] : "sin verificar"}`}
              aria-pressed={isReady && matchesMetricFilter(filters, key)}
              title={`${action}. Reemplaza los filtros actuales.`}
              disabled={!catalogActionsReady}
              onClick={() => applyMetricFilter(key)}
            >
              <span className={`products-admin-page__metricIcon ${tone}`} aria-hidden="true">
                <MetricIcon size={18} strokeWidth={1.9} />
              </span>
              <span className="products-admin-page__metricBody">
                <span>{label}</span>
                <strong>{isReady ? summary[key] : "—"}</strong>
                <small className="products-admin-page__metricDetail">
                  {key === "total" ? "Productos registrados" :
                    isReady && summary.total > 0 ? Math.round((summary[key] / summary.total) * 100) + "% del total" : "—"}
                </small>
              </span>
            </button>
          ))}
        </section>

        <ProductsToolbar
          categories={categories}
          filters={filters}
          campaigns={campaigns}
          resultCount={isReady ? filteredProducts.length : null}
          visibleCount={isReady ? operationalSummary.visible : null}
          sellableCount={isReady ? operationalSummary.sellable : null}
          viewMode={viewMode}
          density={density}
          columns={columns}
          hasActiveFilters={hasActiveProductAdminFilters(filters)}
          showActiveFilterChips
          showDensityInAllViews
          onResetDisplayPreferences={resetDisplayPreferences}
          onFiltersChange={changeFilters}
          sort={sort}
          onSortChange={changeSort}
          onViewModeChange={setViewMode}
          onDensityChange={setDensity}
          onToggleColumn={toggleColumn}
          onClear={() => changeFilters(EMPTY_PRODUCT_ADMIN_FILTERS)}
        />

        <div className="products-admin-page__resultsHeader">
          <div>
            <strong>Productos</strong>

            <span>
              {isReady ? `${filteredProducts.length} de ${products.length}` : "Resultados sin verificar"}
            </span>
            {isReady && pagination.total > 0 ? (
              <span>Mostrando {pagination.start}–{pagination.end}</span>
            ) : null}
          </div>
        </div>

        <section className="products-admin-page__selectionBar" aria-label="Selección comercial">
          <div className="products-admin-page__selectionSummary">
            <strong>{selectedProductIds.size} seleccionados</strong>

            {isReady ? (
              <span className="products-admin-page__selectionBreakdown">
                En esta página: {selectionSummary.onPage} · Otras páginas: {selectionSummary.otherPages} · Fuera de filtros: {selectionSummary.outsideFilters}
              </span>
            ) : <span>Alcance de selección sin verificar.</span>}
            <span>Las operaciones incluyen productos seleccionados aunque no se muestren en esta página.</span>
            {isReady && selectedProducts.length > 0 ? (
              <span>Para revisión de publicación: {publicationCandidates.length} · Ya publicados excluidos: {selectedProducts.length - publicationCandidates.length}</span>
            ) : null}
          </div>

          <div className="products-admin-page__selectionActions">
            <button
              type="button"
              onClick={toggleVisibleSelection}
              title="Seleccionar o deseleccionar únicamente los productos de esta página"
              disabled={!catalogActionsReady || bulkPublishing || visibleProductIds.length === 0}
            >
              {allVisibleSelected ? "Deseleccionar visibles" : "Seleccionar visibles"}
            </button>

            <button
              type="button"
              onClick={toggleFilteredSelection}
              disabled={!catalogActionsReady || bulkPublishing || filteredProductIds.length === 0}
              title="Afecta todos los resultados de los filtros, incluidas otras páginas; conserva la selección fuera de filtros"
            >
              {allFilteredSelected ? "Deseleccionar resultados" : "Seleccionar todos los resultados"} ({filteredProductIds.length})
            </button>
            <button
              type="button"
              disabled={!catalogActionsReady || bulkPublishing || selectedProducts.length === 0}
              onClick={openCatalogs}
              title="Abrir Catálogos con todos los productos seleccionados. No genera ningún catálogo."
            >
              <FileStack size={14} strokeWidth={1.9} aria-hidden="true" />
              Ir a Catálogos
            </button>
            <button
              className="is-primary"
              type="button"
              disabled={!canPublish || publicationCandidates.length === 0 ||
                bulkPublishing || !!publishingProductId}
              onClick={() => void publishSelectedProducts()}
            >
              <PackageCheck size={14} strokeWidth={1.9} aria-hidden="true" />
              {bulkPublishing ? "Publicando…" : "Publicar seleccionados"}
            </button>

            <button
              className="is-commercial"
              type="button"
              disabled
              title="Cotizaciones todavía no forman parte del módulo Wooly Admin V2."
            >
              <ReceiptText size={14} strokeWidth={1.9} aria-hidden="true" />
              Cotizar selección
            </button>

            {selectedProductIds.size > 0 ? (
              <button className="is-clear" type="button" disabled={bulkPublishing} onClick={clearSelection}>
                <X size={13} strokeWidth={2} aria-hidden="true" />
                Limpiar
              </button>
            ) : null}
          </div>
        </section>

        {publishSuccess && <p role="status">{publishSuccess}</p>}
        {!publicationReview && publishError && <p role="alert">{publishError}</p>}
        {isReady ? <ProductAdminExplorer
          products={pagination.items}
          campaigns={campaigns}
          isReady={isReady}
          isCatalogEmpty={products.length === 0}
          adaptiveRows
          professionalTable
          onTogglePageSelection={catalogActionsReady && !bulkPublishing && visibleProductIds.length > 0 ? toggleVisibleSelection : undefined}
          viewMode={viewMode}
          density={density}
          columns={columns}
          selectedProductIds={selectedProductIds}
          onSelectProduct={product => { if (catalogActionsReady) setSelectedProduct(product); }}
          onPublishProduct={canPublish && !bulkPublishing ? publishProduct : undefined}
          publishingProductId={publishingProductId}
          onToggleProductSelection={catalogActionsReady && !bulkPublishing ? toggleProductSelection : undefined}
        /> : (
          <section className="products-admin-page__catalogNotice" role={error ? "alert" : "status"}>
            <strong>{error ? "Catálogo no disponible" : isLoading ? "Cargando catálogo" : "Catálogo sin verificar"}</strong>
            <p>{error ? `${inventoryUnavailable}. No se pudo consultar JUNG CORE. Los indicadores no representan un catálogo vacío. Pulsa Actualizar productos para reintentar.` : isLoading ? "Consultando productos y categorías de la marca…" : "Todavía no hay una lectura confirmada de productos."}</p>
          </section>
        )}

        {isReady && pagination.total > 0 ? (
          <nav className="products-admin-page__pagination" aria-label="Paginación de productos">
            <label className="products-admin-page__pageSize">
              <span>Productos por página</span>
              <select aria-label="Productos por página" value={pageSize} onChange={event => {
                const size = PRODUCT_ADMIN_PAGE_SIZES.find(value => String(value) === event.target.value);
                if (size !== undefined) { setPageSize(size); setRequestedPage(1); }
              }}>
                {PRODUCT_ADMIN_PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <span className="products-admin-page__pageRange" aria-live="polite">Mostrando {pagination.start}–{pagination.end} de {pagination.total}</span>
            <div className="products-admin-page__pageControls">
              <button type="button" aria-label="Primera página" title="Primera página" disabled={pagination.page === 1} onClick={() => setRequestedPage(1)}><ChevronsLeft size={16} aria-hidden="true" /></button>
              <button type="button" aria-label="Página anterior" title="Página anterior" disabled={pagination.page === 1} onClick={() => setRequestedPage(pagination.page - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
              <span>Página {pagination.page} de {pagination.pageCount}</span>
              <button type="button" aria-label="Página siguiente" title="Página siguiente" disabled={pagination.page === pagination.pageCount} onClick={() => setRequestedPage(pagination.page + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
              <button type="button" aria-label="Última página" title="Última página" disabled={pagination.page === pagination.pageCount} onClick={() => setRequestedPage(pagination.pageCount)}><ChevronsRight size={16} aria-hidden="true" /></button>
            </div>
          </nav>
        ) : null}

        {publishingProductId && !publicationReview && !publicationSubmitting && (
          <PublicationCheck name={products.find(item => item.id === publishingProductId)?.title ?? "Producto"}
            cancel={closePublicationReview} />
        )}
        {publicationReview ? (
          <ProductPublicationDialog
            open
            productName={publicationReview.product.title}
            productCode={publicationReview.product.code}
            refreshing={publicationRefreshing}
            readiness={publicationReview.readiness}
            submitting={publicationSubmitting}
            catalogAvailable={catalogActionsReady && canPublish}
            error={publishError}
            onClose={closePublicationReview}
            onCorrect={
              catalogActionsReady && import.meta.env.DEV &&
              import.meta.env.VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS === "true" &&
              brandId === "9c9db775-ad35-4f39-959c-d9c5ce9a123a"
                ? () => {
                    if (publicationReview) {
                      setCommercialCorrectionId(publicationReview.readiness.blockers.includes("MERCHANDISING_MISSING")
                        ? publicationReview.product.id : null);
                      setSelectedProduct(publicationReview.product);
                      closePublicationReview();
                    }
                  }
                : undefined
            }
            onConfirm={confirmPublication}
          />
        ) : null}
        <ProductDetailDrawer
          initialTab={commercialCorrectionId === selectedProduct?.id ? "commercial" : "general"}
          product={selectedProduct}
          campaigns={campaigns}
          open={selectedProduct !== null}
          onOpenChange={(open) => {
            if (!open) {
              setCommercialCorrectionId(null);
              setSelectedProduct(null);
            }
          }}
          onPublish={canPublish && !bulkPublishing && !publicationReview ? publishProduct : undefined}
          publishing={!!publishingProductId || bulkPublishing || !!publicationReview}
          editAccess={editAccess}
          sectionEditors={
            editAccess.allowed && canPublish && brandId === PRODUCT_EDIT_TEST_BRAND && selectedProduct ? {
              general: <ProductCommercialEditor key={`general:${brandId}:${selectedProduct.id}`} identityOnly brandId={brandId} productId={selectedProduct.id} onSaved={reload} />,
              prices: <ProductTierPriceEditor key={`prices:${brandId}:${selectedProduct.id}`} brandId={brandId} productId={selectedProduct.id} onSaved={reload} />,
              inventory: <ProductInventoryEditor key={`inventory:${brandId}:${selectedProduct.id}`} brandId={brandId} productId={selectedProduct.id} onSaved={reload} />,
              commercial: <ProductMerchandisingEditor key={`commercial:${brandId}:${selectedProduct.id}`} brandId={brandId} productId={selectedProduct.id} onSaved={reload} />,
            } : undefined
          }
        />


      </main>
        {bulkReview ? <BulkProductPublicationDialog
          open
          catalogAvailable={bulkScopeAvailable}
          brandId={bulkReview.brandId}
          products={bulkReview.products}
          selectedCount={bulkReview.selectedCount}
          outsidePage={bulkReview.outsidePage}
          onClose={() => setBulkReview(null)}
          onPublished={async (ids) => {
            const done = new Set(ids);
            setSelectedProductIds((current) =>
              new Set([...current].filter((id) => !done.has(id)))
            );
            await reload();
          }}
        /> : null}
    </AdminShell>
  );
}
