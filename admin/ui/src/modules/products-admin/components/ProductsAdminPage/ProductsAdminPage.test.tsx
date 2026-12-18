import type { ReactNode } from "react";

import { fireEvent, act, within, render, screen, waitFor } from "@testing-library/react";

import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCatalogCampaigns } from "@wooly/shared/catalog/hooks/useCatalogCampaigns";
import { useAdminProducts } from "@/modules/products-admin/hooks/useAdminProducts";

import { useAdminAuth } from "@/modules/admin-auth/context/AdminAuthContext";
import {
  loadAdminProductPublicationReadiness,
  publishAdminProduct,
} from "@/modules/admin-auth/services/AdminAuthClient";
import type { Product } from "@wooly/contracts/types/product";

import ProductsAdminPage from "./ProductsAdminPage";
import { resolveProductEditAccess, PRODUCT_EDIT_TEST_BRAND } from "../../domain/ProductEditAccess";
import { jungCoreProtectedProductCreation } from "../../integrations/jungCore/JungCoreProtectedProductCreation";
import { PRODUCT_ADMIN_PREFERENCES_KEY, loadProductAdminPreferences } from "../../domain/ProductAdminPreferences";

vi.mock("../../domain/ProductEditAccess", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../domain/ProductEditAccess")>();
  return { ...actual, resolveProductEditAccess: vi.fn(actual.resolveProductEditAccess) };
});
vi.mock("../../integrations/jungCore/JungCoreProtectedProductCreation", () => ({
  jungCoreProtectedProductCreation: { loadOptions: vi.fn(), create: vi.fn() },
}));
vi.mock("@/modules/products-admin/hooks/useAdminProducts", () => ({
  PRODUCT_ADMIN_PROTECTED_MODE: false,
  useAdminProducts: vi.fn(),
}));

vi.mock("@/modules/admin-auth/context/AdminAuthContext", () => ({ useAdminAuth: vi.fn() }));
vi.mock("@/modules/admin-auth/services/AdminAuthClient", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/modules/admin-auth/services/AdminAuthClient")>(),
  loadAdminProductPublicationReadiness: vi.fn(),
  publishAdminProduct: vi.fn(),
}));

vi.mock("@wooly/shared/catalog/hooks/useCatalogCampaigns", () => ({
  useCatalogCampaigns: vi.fn(),
}));

vi.mock("@/modules/admin/components/AdminShell/AdminShell", () => ({
  default: ({ children, title }: { children: ReactNode; title: string }) => (
    <div data-testid="admin-shell" data-title={title}>
      {children}
    </div>
  ),
}));

vi.mock("@/modules/admin/components/AdminModal/AdminModal", () => ({
  default: ({ open, title, children }: { open: boolean; title: string; children: ReactNode }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
      </div>
    ) : null,
}));

vi.mock("@/modules/products-admin/components/SheetsMasterPanel/SheetsMasterPanel", () => ({
  default: () => <div>Sincronización real</div>,
}));

vi.mock("@/modules/products-admin/components/ProductAdminExplorer/ProductAdminExplorer", () => ({
  default: ({
    products,
    onPublishProduct,
    onSelectProduct,
    publishingProductId,
    campaigns,
  }: {
    products: readonly Product[];
    onPublishProduct?: (product: Product) => void;
    onSelectProduct?: (product: Product) => void;
    publishingProductId?: string | null;
    campaigns: readonly { name: string }[];
  }) => (
    <div data-testid="product-explorer">
      products:{products.length}
      {campaigns.map((campaign) => (
        <span key={campaign.name}>{campaign.name}</span>
      ))}
      {onSelectProduct && products.map(product => (
        <button key={`open:${product.id}`} onClick={() => onSelectProduct(product)}>Abrir {product.id}</button>
      ))}
      {onPublishProduct &&
        products.map((product) => (
          <button
            key={product.id}
            disabled={!!publishingProductId}
            onClick={() => onPublishProduct(product)}
          >
            Publicar {product.id}
          </button>
        ))}
    </div>
  ),
}));

beforeEach(() => {
  window.localStorage.removeItem(PRODUCT_ADMIN_PREFERENCES_KEY);
  vi.clearAllMocks();
  vi.mocked(useAdminAuth).mockReturnValue({
    status: "authenticated",
    session: {
      authenticated: true,
      user: { id: "u", displayName: "Admin" },
      accesses: [{ role: "ADMIN", brand: { id: "b", code: "W", name: "Wooly", slug: "wooly" } }],
      session: { expiresAt: "2099-01-01" },
    },
    configuration: {
      brandId: "b",
      publicationPolicy: {},
      publicationPolicySource: "DEFAULT",
      defaultPriceList: null,
      inventoryLocations: [],
      categories: [],
      badgeDefinitions: [],
      campaigns: [
        {
          id: "campaign",
          code: "C",
          slug: "campaign",
          name: "Campaña CORE",
          icon: null,
          color: null,
          themeToken: null,
          startsAt: null,
          endsAt: null,
          priority: 1,
          publicationStatus: "PUBLISHED",
          ogMediaAssetId: null,
          ogMediaAsset: null,
        },
      ],
    },
    error: null,
    login: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn(),
  });
});
describe("ProductsAdminPage", () => {
  it("presenta diagnóstico de edición para una marca no TEST sin habilitar editores", () => {
    const product: Product = { id: "profile-test", title: "Perfil", description: "Descripción",
      category: "flores", status: "publicado", price_1: 10, img: "" };
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [product], isLoading: false, isFullCatalogLoaded: true,
      categories: [], error: null, reload: vi.fn().mockResolvedValue(undefined),
    } as ReturnType<typeof useAdminProducts>);
    render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Abrir profile-test" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Editar producto" })).toBeDisabled();
    fireEvent.click(within(dialog).getByText(/Diagnóstico de edición/));
    expect(within(dialog).getByText("BRAND")).toBeVisible();
  });

  it("muestra Productos y actualiza solo desde CORE sin doble ejecución", async () => {
    let finish!: () => void;
    const reload = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [
        {
          id: "FL-001",
          title: "Ramo premium",
          description: "Descripción",
          category: "flores",
          status: "publicado",
          price_1: 10,
          stock: null,
          img: "/ramo.jpg",
        },
        {
          id: "out",
          title: "Agotado real",
          description: "Descripción",
          category: "flores",
          status: "agotado",
          price_1: 10,
          stock: 0,
          img: "/out.jpg",
        },
      ],
      isLoading: false,
      isFullCatalogLoaded: true,
      categories: [],
      error: null,
      reload,
    } as ReturnType<typeof useAdminProducts>);

    vi.mocked(useCatalogCampaigns).mockReturnValue({
      campaigns: [],
      isLoading: false,
    } as ReturnType<typeof useCatalogCampaigns>);

    render(
      <MemoryRouter>
        <ProductsAdminPage />
      </MemoryRouter>,
    );

    expect(useCatalogCampaigns).not.toHaveBeenCalled();
    expect(screen.getAllByText("Campaña CORE").length).toBeGreaterThan(0);
    expect(screen.getByTestId("admin-shell")).toHaveAttribute("data-title", "Productos");
    expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:2");
    expect(
      screen.getByRole("searchbox", {
        name: "Buscar productos",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrar por categoría")).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrar por campaña")).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrar por stock")).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrar por estado")).toBeInTheDocument();
    expect(screen.getByLabelText("Resumen de resultados")).toHaveTextContent("2 resultados");

    expect(
      screen.getByRole("button", {
        name: /Ir a Catálogos/,
      }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "+ Crear producto" })).toBeDisabled();
    expect(screen.queryByText("Publicar")).not.toBeInTheDocument();

    expect(screen.queryByText("Actualizar datos")).not.toBeInTheDocument();
    expect(screen.queryByText("Google Sheets")).not.toBeInTheDocument();
    expect(screen.queryByText("Sincronización real")).not.toBeInTheDocument();
    const metric = screen.getByText("Sin stock").closest("button")!;
    expect(within(metric).getByText("1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Actualizar productos" }));
    const updating = screen.getByRole("button", { name: "Actualizar productos" });
    expect(updating).toBeDisabled();
    expect(screen.getByText("Consultando…")).toBeInTheDocument();
    fireEvent.click(updating);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => finish());
    expect(screen.getByRole("button", { name: "Actualizar productos" })).toBeEnabled();
  });
});

function renderPublicationProduct() {
  const product: Product = {
    id: "core-p",
    code: "SKU",
    title: "Draft",
    description: "Draft",
    category: "flores",
    price_1: 10,
    stock: null,
    img: "",
    status: "borrador",
  };

  const reload = vi.fn().mockResolvedValue(undefined);

  vi.mocked(useAdminProducts).mockReturnValue({
    data: [product],
    isLoading: false,
    isFullCatalogLoaded: true,
    error: null,
    categories: [],
    reload,
  });

  render(
    <MemoryRouter>
      <ProductsAdminPage />
    </MemoryRouter>,
  );

  return { product, reload };
}

it("reviews the canonical product before POST, confirms, then reloads", async () => {
  const { product, reload } = renderPublicationProduct();

  vi.mocked(loadAdminProductPublicationReadiness).mockResolvedValue({
    success: true,
    data: {
      productId: "core-p",
      ready: true,
      reasons: [],
      warnings: [],
      blockers: [],
      requiredConfirmations: [],
    },
  });

  let finish!: (value: Awaited<ReturnType<typeof publishAdminProduct>>) => void;

  vi.mocked(publishAdminProduct).mockImplementationOnce(
    () => new Promise((resolve) => { finish = resolve; }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Publicar core-p" }));

  const dialog = await screen.findByRole("dialog", { name: "Revisar publicación" });

  expect(loadAdminProductPublicationReadiness).toHaveBeenCalledWith("b", "core-p");
  expect(publishAdminProduct).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar publicación" }));

  await waitFor(() => expect(publishAdminProduct).toHaveBeenCalledOnce());

  expect(publishAdminProduct).toHaveBeenCalledWith("b", "core-p", {
    useDefaultImage: false,
    publishWithoutStock: false,
  });

  expect(reload).not.toHaveBeenCalled();
  expect(product.status).toBe("borrador");

  await act(async () => {
    finish({ success: true, message: "OK", data: { id: "core-p", status: "PUBLISHED" } });
  });

  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(screen.queryByRole("dialog", { name: "Revisar publicación" })).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Draft: publicación confirmada por JUNG CORE.");
});

it("opens canonical publication review from the profile without POST", async () => {
  renderPublicationProduct();
  vi.mocked(loadAdminProductPublicationReadiness).mockResolvedValue({
    success: true, data: { productId: "core-p", ready: false,
      reasons: ["PRICING_INVALID"], warnings: [], blockers: ["PRICING_INVALID"], requiredConfirmations: [] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Abrir core-p" }));
  fireEvent.click(screen.getByRole("tab", { name: "Publicación" }));
  fireEvent.click(within(screen.getByRole("tabpanel", { name: "Publicación" })).getByRole("button", { name: "Revisar publicación" }));
  const dialog = await screen.findByRole("dialog", { name: "Revisar publicación" });
  expect(loadAdminProductPublicationReadiness).toHaveBeenCalledExactlyOnceWith("b", "core-p");
  expect(within(dialog).getByRole("button", { name: "Confirmar publicación" })).toBeDisabled();
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("cancels after GET without publishing", async () => {
  renderPublicationProduct();

  vi.mocked(loadAdminProductPublicationReadiness).mockResolvedValue({
    success: true,
    data: {
      productId: "core-p",
      ready: true,
      reasons: [],
      warnings: [],
      blockers: [],
      requiredConfirmations: [],
    },
  });

  fireEvent.click(screen.getByRole("button", { name: "Publicar core-p" }));

  const dialog = await screen.findByRole("dialog", { name: "Revisar publicación" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("blocks invalid prices and never sends POST", async () => {
  renderPublicationProduct();

  vi.mocked(loadAdminProductPublicationReadiness).mockResolvedValue({
    success: true,
    data: {
      productId: "core-p",
      ready: false,
      reasons: ["PRICING_INVALID"],
      warnings: [],
      blockers: ["PRICING_INVALID"],
      requiredConfirmations: [],
    },
  });

  fireEvent.click(screen.getByRole("button", { name: "Publicar core-p" }));

  const dialog = await screen.findByRole("dialog", { name: "Revisar publicación" });

  expect(within(dialog).getByText(/precio unitario debe ser mayor/)).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Confirmar publicación" })).toBeDisabled();
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("requires separate image and stock confirmations before POST", async () => {
  renderPublicationProduct();

  vi.mocked(loadAdminProductPublicationReadiness).mockResolvedValue({
    success: true,
    data: {
      productId: "core-p",
      ready: false,
      reasons: ["PUBLIC_MEDIA_MISSING", "INVENTORY_OUT_OF_STOCK"],
      warnings: ["PUBLIC_MEDIA_MISSING", "INVENTORY_OUT_OF_STOCK"],
      blockers: [],
      requiredConfirmations: ["useDefaultImage", "publishWithoutStock"],
    },
  });

  vi.mocked(publishAdminProduct).mockResolvedValue({
    success: true,
    message: "OK",
    data: { id: "core-p", status: "PUBLISHED" },
  });

  fireEvent.click(screen.getByRole("button", { name: "Publicar core-p" }));

  const dialog = await screen.findByRole("dialog", { name: "Revisar publicación" });
  const confirm = within(dialog).getByRole("button", { name: "Confirmar publicación" });

  expect(confirm).toBeDisabled();
  fireEvent.click(within(dialog).getByLabelText("Publicar con imagen predeterminada"));
  expect(confirm).toBeDisabled();
  expect(publishAdminProduct).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByLabelText(/Publicar aunque no exista stock/));
  expect(confirm).toBeEnabled();

  fireEvent.click(confirm);

  await waitFor(() => expect(publishAdminProduct).toHaveBeenCalledWith(
    "b",
    "core-p",
    { useDefaultImage: true, publishWithoutStock: true },
  ));
});

it("does not publish when the readiness GET fails", async () => {
  renderPublicationProduct();

  vi.mocked(loadAdminProductPublicationReadiness).mockRejectedValue(
    new Error("CORE no disponible"),
  );

  fireEvent.click(screen.getByRole("button", { name: "Publicar core-p" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("CORE no disponible");
  expect(publishAdminProduct).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("does not offer publication to VIEWER", () => {
  const auth = useAdminAuth();
  vi.mocked(useAdminAuth).mockReturnValue({
    ...auth,
    session: {
      ...auth.session!,
      accesses: [{ role: "VIEWER", brand: { id: "b", code: "W", name: "Wooly", slug: "wooly" } }],
    },
  });
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [
      {
        id: "p",
        title: "Draft",
        description: "",
        category: "flores",
        price_1: 10,
        img: "",
        status: "borrador",
      },
    ],
    isLoading: false,
    isFullCatalogLoaded: true,
    error: null,
    categories: [],
    reload: vi.fn(),
  });
  render(
    <MemoryRouter>
      <ProductsAdminPage />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("button", { name: "Publicar p" })).not.toBeInTheDocument();
});


async function openPublicationConfirmation() {
  vi.mocked(loadAdminProductPublicationReadiness).mockResolvedValue({
    success: true,
    data: { productId: "core-p", ready: true, reasons: [], warnings: [], blockers: [], requiredConfirmations: [] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Publicar core-p" }));
  const dialog = await screen.findByRole("dialog", { name: "Revisar publicación" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar publicación" }));
  return dialog;
}

it.each([401, 403, 400])("keeps the product unchanged and shows HTTP %s rejection inside the dialog", async (status) => {
  const { AdminAuthHttpError } = await import("@/modules/admin-auth/services/AdminAuthClient");
  const { product, reload } = renderPublicationProduct();
  vi.mocked(publishAdminProduct).mockRejectedValueOnce(new AdminAuthHttpError(
    status, "Product requires publication corrections or confirmations.", ["PRICING_INVALID"],
  ));
  const dialog = await openPublicationConfirmation();
  const alert = await within(dialog).findByRole("alert");
  expect(alert).toHaveTextContent(status === 401 ? "sesión ha caducado" : status === 403 ? "No tienes permiso" : "precio unitario debe ser mayor que cero");
  expect(product.status).toBe("borrador");
  expect(reload).not.toHaveBeenCalled();
  expect(screen.queryByText(/publicación confirmada por JUNG CORE/)).not.toBeInTheDocument();
});

it("distinguishes confirmed publication from a failed refresh without offering a second POST", async () => {
  const { reload } = renderPublicationProduct();
  reload.mockRejectedValueOnce(new Error("offline"));
  vi.mocked(publishAdminProduct).mockResolvedValueOnce({ success: true, message: "OK", data: { id: "core-p", status: "PUBLISHED" } });
  await openPublicationConfirmation();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByRole("status")).toHaveTextContent("publicación confirmada por JUNG CORE");
  expect(screen.getByRole("alert")).toHaveTextContent("no se pudo actualizar el listado");
  expect(publishAdminProduct).toHaveBeenCalledOnce();
});

it.each([{ id: "other", status: "PUBLISHED" }, { id: "core-p", status: "DRAFT" }])("does not claim success for an inconsistent response %j", async (data) => {
  const { reload } = renderPublicationProduct();
  vi.mocked(publishAdminProduct).mockResolvedValueOnce({ success: true, message: "OK", data });
  const dialog = await openPublicationConfirmation();
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("CORE no confirmó el estado publicado");
  expect(reload).not.toHaveBeenCalled();
  expect(screen.queryByText(/publicación confirmada por JUNG CORE/)).not.toBeInTheDocument();
});


it("excluye archivados del catalogo operativo y de la seleccion", async () => {
  const active: Product = {
    id: "active",
    code: "AKT-RS150",
    title: "Producto vigente",
    description: "Producto vigente",
    category: "flores",
    price_1: 5.5,
    stock: null,
    img: "",
    status: "borrador",
  };

  const archived: Product = {
    ...active,
    id: "archived",
    code: "CT-554-03",
    title: "Producto archivado",
    status: "archived",
  };

  const catalog = {
    data: [active, archived],
    isLoading: false,
    isFullCatalogLoaded: true,
    categories: [],
    error: null,
    reload: vi.fn().mockResolvedValue(undefined),
  };

  vi.mocked(useAdminProducts).mockReturnValue(catalog);

  const view = render(
    <MemoryRouter>
      <ProductsAdminPage />
    </MemoryRouter>,
  );

  expect(screen.getByTestId("product-explorer"))
    .toHaveTextContent("products:1");

  expect(screen.queryByRole("button", { name: "Publicar archived" }))
    .not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));

  expect(screen.getByText("1 seleccionados")).toBeInTheDocument();

  vi.mocked(useAdminProducts).mockReturnValue({
    ...catalog,
    data: [{ ...active, status: "ARCHIVED" }, archived],
  });

  view.rerender(
    <MemoryRouter>
      <ProductsAdminPage />
    </MemoryRouter>,
  );

  await waitFor(() => {
    expect(screen.getByText("0 seleccionados")).toBeInTheDocument();
  });

  expect(screen.getByTestId("product-explorer"))
    .toHaveTextContent("products:0");

  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it.each(["loading", "error", "unverified"] as const)("no presenta ceros ni operaciones con catálogo %s", (state) => {
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [], categories: [], isLoading: state === "loading", isFullCatalogLoaded: false,
    error: state === "error" ? new Error("CORE offline") : null, reload: vi.fn(),
  });
  render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  expect(within(screen.getByText("Total").closest("button")!).getByText("—")).toBeInTheDocument();
  expect(screen.getByLabelText("Resumen de resultados")).toHaveTextContent("— resultados");
  for (const metric of within(screen.getByRole("region", { name: "Resumen de productos" })).getAllByRole("button")) {
    expect(metric).toBeDisabled();
    expect(metric).toHaveAttribute("aria-pressed", "false");
  }
  expect(screen.getByRole("button", { name: "Seleccionar visibles" })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Ir a Catálogos/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Publicar seleccionados/ })).toBeDisabled();
  expect(screen.queryByTestId("product-explorer")).not.toBeInTheDocument();
  expect(screen.getByText(state === "error" ? /No se pudo consultar JUNG CORE/ : state === "loading" ? /Consultando productos y categorías/ : /Todavía no hay una lectura/)).toBeInTheDocument();
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("muestra cero solo con una lectura de catálogo vacía confirmada", () => {
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [], categories: [], isLoading: false, isFullCatalogLoaded: true, error: null, reload: vi.fn(),
  });
  render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  expect(within(screen.getByText("Total").closest("button")!).getByText("0")).toBeInTheDocument();
  expect(screen.getByLabelText("Resumen de resultados")).toHaveTextContent("0 resultados");
  expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:0");
});

it("muestra hora de lectura real y la conserva como anterior si falla la consulta", () => {
  const timestamp = Date.parse("2026-12-16T18:30:00Z");
  const catalog = {
    data: [], categories: [], isLoading: false, isFullCatalogLoaded: true,
    error: null, reload: vi.fn(), lastSuccessfulAt: timestamp, isFetching: false,
  };
  vi.mocked(useAdminProducts).mockReturnValue(catalog);
  const view = render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  const button = screen.getByRole("button", { name: "Actualizar productos" });
  expect(button).toHaveAttribute("title", "Actualizar productos desde JUNG CORE (solo lectura)");
  expect(view.container.querySelector("time")).toHaveAttribute("datetime", new Date(timestamp).toISOString());
  expect(screen.getByText("Última consulta exitosa")).toBeInTheDocument();
  vi.mocked(useAdminProducts).mockReturnValue({ ...catalog, isFetching: true });
  view.rerender(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  expect(button).toBeDisabled();
  expect(screen.getByText("Consultando…")).toBeInTheDocument();
  vi.mocked(useAdminProducts).mockReturnValue({ ...catalog, error: new Error("offline"), isFullCatalogLoaded: false });
  view.rerender(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  expect(screen.getByText("Lectura anterior · no vigente")).toBeInTheDocument();
  expect(view.container.querySelector("time")).toHaveAttribute("datetime", new Date(timestamp).toISOString());
  expect(button).toBeEnabled();
});

it("busca etiquetas y nombres de campaña con metadatos de la marca autenticada", () => {
  const auth = useAdminAuth();
  vi.mocked(useAdminAuth).mockReturnValue({
    ...auth,
    configuration: {
      ...auth.configuration!,
      badgeDefinitions: [{
        id: "badge-1", code: "NUEVO", label: "Recién llegado", icon: null,
        kind: "COMMERCIAL", themeToken: null, priority: 0, status: "ACTIVE",
      }],
    },
  });
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [{
      id: "p1", code: "PEL-001", title: "Oso", description: "", category: "peluches",
      price_1: 20, img: "", status: "borrador", badges: ["NUEVO"], campaigns: ["campaign"],
    }, {
      id: "p2", code: "PEL-002", title: "Otro oso", description: "", category: "peluches",
      price_1: 10, img: "", status: "borrador",
    }],
    categories: [{ id: "peluches", name: "Peluches" }],
    isLoading: false, isFullCatalogLoaded: true, error: null, reload: vi.fn(),
  });
  render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  const input = screen.getByRole("searchbox", { name: "Buscar productos" });
  fireEvent.change(input, { target: { value: "recien campaña core" } });
  expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:1");
  fireEvent.change(input, { target: { value: "no existe" } });
  expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:0");
});

it("ordena resultados sin alterar filtros ni selección y conserva el orden al cambiar de vista", () => {
  const base: Product = {
    id: "high", code: "P-2", title: "Oso grande", description: "",
    category: "peluches", price_1: 30, stock: 3, img: "", status: "borrador",
  };
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [base,
      { ...base, id: "low", code: "P-1", title: "Oso pequeño", price_1: 10 },
      { ...base, id: "box", code: "C-1", title: "Caja", category: "cajas", price_1: 5 }],
    categories: [{ id: "peluches", name: "Peluches" }, { id: "cajas", name: "Cajas" }],
    isLoading: false, isFullCatalogLoaded: true, error: null, reload: vi.fn(),
  });
  render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  const order = () => within(screen.getByTestId("product-explorer"))
    .getAllByRole("button", { name: /^Publicar / }).map(button => button.textContent?.trim());
  fireEvent.change(screen.getByLabelText("Filtrar por categoría"), { target: { value: "peluches" } });
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  expect(order()).toEqual(["Publicar high", "Publicar low"]);
  fireEvent.change(screen.getByLabelText("Ordenar productos"), { target: { value: "price-asc" } });
  expect(order()).toEqual(["Publicar low", "Publicar high"]);
  expect(screen.getByText("2 seleccionados")).toBeInTheDocument();
  expect(screen.getByLabelText("Filtrar por categoría")).toHaveValue("peluches");
  for (const view of ["Filas", "Tabla"]) {
    fireEvent.click(screen.getByRole("button", { name: view }));
    expect(order()).toEqual(["Publicar low", "Publicar high"]);
    expect(screen.getByLabelText("Ordenar productos")).toHaveValue("price-asc");
  }
  fireEvent.change(screen.getByLabelText("Ordenar productos"), { target: { value: "relevance" } });
  expect(order()).toEqual(["Publicar high", "Publicar low"]);
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("aplica indicadores globales coherentes con los resultados, conserva selección y orden y permite volver a Total", () => {
  const base: Product = {
    id: "published", code: "PEL-1", title: "Oso publicado", description: "",
    category: "peluches", price_1: 20, stock: 10, img: "/oso.jpg", status: " PUBLICADO ",
  };
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [
      base,
      { ...base, id: "draft", title: "Oso borrador", status: "borrador", stock: null },
      { ...base, id: "out", title: "Caja agotada", category: "cajas", status: "agotado", stock: 0 },
      { ...base, id: "unknown", title: "Caja sin inventario", category: "cajas", status: "oculto", stock: null },
      { ...base, id: "archived", status: "archived" },
    ],
    categories: [{ id: "peluches", name: "Peluches" }, { id: "cajas", name: "Cajas" }],
    isLoading: false, isFullCatalogLoaded: true, error: null, reload: vi.fn(),
  });
  render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  const total = screen.getByRole("button", { name: "Ver todos los productos: 4" });
  const published = screen.getByRole("button", { name: "Filtrar productos publicados: 1" });
  const draft = screen.getByRole("button", { name: "Filtrar productos en preparación: 1" });
  const out = screen.getByRole("button", { name: "Filtrar productos sin stock: 1" });
  expect(total).toHaveAttribute("aria-pressed", "true");

  fireEvent.change(screen.getByLabelText("Filtrar por categoría"), { target: { value: "peluches" } });
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  fireEvent.change(screen.getByLabelText("Ordenar productos"), { target: { value: "price-desc" } });
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar productos" }), { target: { value: "no coincide" } });
  expect(total).toHaveAttribute("aria-pressed", "false");

  for (const [button, status, stock] of [
    [published, "publicado", "all"], [draft, "borrador", "all"], [out, "all", "out"],
  ] as const) {
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:1");
    expect(screen.getByLabelText("Filtrar por estado")).toHaveValue(status);
    expect(screen.getByLabelText("Filtrar por stock")).toHaveValue(stock);
    expect(screen.getByLabelText("Filtrar por categoría")).toHaveValue("");
    expect(screen.getByRole("searchbox", { name: "Buscar productos" })).toHaveValue("");
    expect(screen.getByLabelText("Ordenar productos")).toHaveValue("price-desc");
    expect(screen.getByText("2 seleccionados")).toBeInTheDocument();
  }
  fireEvent.click(total);
  expect(total).toHaveAttribute("aria-pressed", "true");
  expect(out).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:4");
  expect(screen.getByLabelText("Filtrar por stock")).toHaveValue("all");
  expect(screen.getByLabelText("Filtrar por estado")).toHaveValue("all");
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("sincroniza los cinco filtros activos, elimina cada uno y conserva orden y selección", () => {
  const product: Product = {
    id: "p", code: "PEL-1", title: "Oso", description: "", category: "peluches",
    price_1: 20, stock: 10, img: "/oso.jpg", status: "publicado", campaigns: ["campaign"],
  };
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [product, { ...product, id: "p2", category: "cajas", title: "Caja", campaigns: [] }],
    categories: [{ id: "peluches", name: "Peluches" }, { id: "cajas", name: "Cajas" }],
    isLoading: false, isFullCatalogLoaded: true, error: null, reload: vi.fn(),
  });
  render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  const search = screen.getByRole("searchbox", { name: "Buscar productos" });
  const set = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.change(search, { target: { value: "Oso" } });
  set("Filtrar por categoría", "peluches");
  set("Filtrar por estado", "publicado");
  set("Filtrar por campaña", "campaign");
  set("Filtrar por stock", "available");
  set("Ordenar productos", "price-desc");
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  expect(screen.getByText("Filtros activos (5)")).toBeInTheDocument();
  expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:1");
  expect(screen.getByText("1 seleccionados")).toBeInTheDocument();
  const removals = [
    ["Quitar filtro Campaña: Campaña CORE", "Filtrar por campaña", ""],
    ["Quitar filtro Stock: Disponible", "Filtrar por stock", "all"],
    ["Quitar filtro Estado: Publicado", "Filtrar por estado", "all"],
    ["Quitar filtro Categoría: Peluches", "Filtrar por categoría", ""],
    ["Quitar filtro Búsqueda: Oso", "Buscar productos", ""],
  ];
  removals.forEach(([name, label, value], index) => {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByLabelText(label)).toHaveValue(value);
    if (index < removals.length - 1) expect(screen.getByText(`Filtros activos (${4 - index})`)).toBeInTheDocument();
    expect(screen.getByLabelText("Ordenar productos")).toHaveValue("price-desc");
    expect(screen.getByText("1 seleccionados")).toBeInTheDocument();
  });
  expect(screen.queryByRole("group", { name: "Filtros activos" })).not.toBeInTheDocument();
  expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:2");
  set("Filtrar por categoría", "peluches");
  fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
  expect(screen.getByRole("button", { name: "Ver todos los productos: 2" })).toHaveAttribute("aria-pressed", "true");
  expect(search).toHaveFocus();
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("pagina el catálogo completo, conserva selección entre páginas y no recarga CORE", () => {
  const data: Product[] = Array.from({ length: 126 }, (_, i) => ({
    id: `p${i + 1}`, code: `P-${i + 1}`, title: `Producto ${i + 1}`, description: "",
    category: "peluches", price_1: i + 1, stock: 10, img: "", status: "borrador",
  }));
  const reload = vi.fn();
  vi.mocked(useAdminProducts).mockReturnValue({
    data, categories: [{ id: "peluches", name: "Peluches" }],
    isLoading: false, isFullCatalogLoaded: true, error: null, reload,
  });
  render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  const nav = screen.getByRole("navigation", { name: "Paginación de productos" });
  const explorer = () => screen.getByTestId("product-explorer");
  expect(explorer()).toHaveTextContent("products:50");
  expect(within(nav).getByText("Mostrando 1–50 de 126")).toBeInTheDocument();
  expect(within(nav).getByRole("button", { name: "Primera página" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  expect(screen.getByText("50 seleccionados")).toBeInTheDocument();
  fireEvent.click(within(nav).getByRole("button", { name: "Página siguiente" }));
  expect(within(nav).getByText("Mostrando 51–100 de 126")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Seleccionar visibles" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  expect(screen.getByText("100 seleccionados")).toBeInTheDocument();
  fireEvent.click(within(nav).getByRole("button", { name: "Primera página" }));
  fireEvent.click(screen.getByRole("button", { name: "Deseleccionar visibles" }));
  expect(screen.getByText("50 seleccionados")).toBeInTheDocument();
  fireEvent.click(within(nav).getByRole("button", { name: "Última página" }));
  expect(explorer()).toHaveTextContent("products:26");
  expect(within(nav).getByRole("button", { name: "Página siguiente" })).toBeDisabled();
  for (const view of ["Filas", "Tabla"]) {
    fireEvent.click(screen.getByRole("button", { name: view }));
    expect(explorer()).toHaveTextContent("products:26");
    expect(within(nav).getByText("Página 3 de 3")).toBeInTheDocument();
  }
  fireEvent.change(screen.getByLabelText("Ordenar productos"), { target: { value: "price-desc" } });
  expect(within(explorer()).getAllByRole("button", { name: /^Publicar / })[0]).toHaveTextContent("Publicar p126");
  fireEvent.change(screen.getByLabelText("Productos por página"), { target: { value: "25" } });
  expect(explorer()).toHaveTextContent("products:25");
  fireEvent.click(within(nav).getByRole("button", { name: "Última página" }));
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar productos" }), { target: { value: "P-126" } });
  expect(explorer()).toHaveTextContent("products:1");
  expect(within(nav).getByText("Página 1 de 1")).toBeInTheDocument();
  expect(screen.getByText("50 seleccionados")).toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("ajusta la página al reducirse el catálogo confirmado y oculta navegación en vacío o error", () => {
  const data: Product[] = Array.from({ length: 105 }, (_, i) => ({
    id: `p${i}`, title: `Producto ${i}`, description: "", category: "peluches",
    price_1: 10, img: "", status: "borrador",
  }));
  const catalog = { data, categories: [], isLoading: false, isFullCatalogLoaded: true, error: null, reload: vi.fn() };
  vi.mocked(useAdminProducts).mockReturnValue(catalog);
  const view = render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Última página" }));
  expect(screen.getByText("Página 3 de 3")).toBeInTheDocument();
  vi.mocked(useAdminProducts).mockReturnValue({ ...catalog, data: data.slice(0, 55) });
  view.rerender(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  expect(screen.getByText("Página 2 de 2")).toBeInTheDocument();
  expect(screen.getByTestId("product-explorer")).toHaveTextContent("products:5");
  vi.mocked(useAdminProducts).mockReturnValue({ ...catalog, data: [] });
  view.rerender(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  expect(screen.queryByRole("navigation", { name: "Paginación de productos" })).not.toBeInTheDocument();
  vi.mocked(useAdminProducts).mockReturnValue({ ...catalog, isFullCatalogLoaded: false, error: new Error("offline") });
  view.rerender(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  expect(screen.queryByRole("navigation", { name: "Paginación de productos" })).not.toBeInTheDocument();
});

it("selecciona todos los resultados sin perder IDs fuera de filtros y transfiere solo IDs a Catálogos", () => {
  const data: Product[] = Array.from({ length: 61 }, (_, i) => ({
    id: `p${i + 1}`, title: i === 60 ? "Caja" : `Oso ${i + 1}`, description: "",
    category: i === 60 ? "cajas" : "peluches", price_1: 10, img: "", status: "borrador",
  }));
  const reload = vi.fn();
  vi.mocked(useAdminProducts).mockReturnValue({
    data, categories: [{ id: "peluches", name: "Peluches" }, { id: "cajas", name: "Cajas" }],
    isLoading: false, isFullCatalogLoaded: true, error: null, reload,
  });
  function CatalogDestination() {
    const location = useLocation();
    return <pre data-testid="catalog-handoff">{JSON.stringify(location.state)}</pre>;
  }
  render(<MemoryRouter initialEntries={["/admin"]}><Routes>
    <Route path="/admin" element={<ProductsAdminPage />} />
    <Route path="/admin/catalogos" element={<CatalogDestination />} />
  </Routes></MemoryRouter>);
  const category = screen.getByLabelText("Filtrar por categoría");
  fireEvent.change(category, { target: { value: "cajas" } });
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  fireEvent.change(category, { target: { value: "peluches" } });
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar todos los resultados (60)" }));
  expect(screen.getByText("61 seleccionados")).toBeInTheDocument();
  expect(screen.getByText("En esta página: 50 · Otras páginas: 10 · Fuera de filtros: 1")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Deseleccionar resultados (60)" }));
  expect(screen.getByText("1 seleccionados")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar todos los resultados (60)" }));
  fireEvent.click(screen.getByRole("button", { name: "Ir a Catálogos" }));
  expect(JSON.parse(screen.getByTestId("catalog-handoff").textContent!)).toEqual({
    version: 1, source: "product-explorer", productIds: data.map(product => product.id),
  });
  expect(reload).not.toHaveBeenCalled();
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("bloquea la publicación masiva cuando toda la selección ya está publicada", () => {
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [{ id: "p", title: "Publicado", category: "flores", description: "", img: "", price_1: 10, status: "publicado" }],
    categories: [], isLoading: false, isFullCatalogLoaded: true, error: null, reload: vi.fn(),
  });
  render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  expect(screen.getByRole("button", { name: "Publicar seleccionados" })).toBeDisabled();
  expect(screen.getByText("Para revisión de publicación: 0 · Ya publicados excluidos: 1")).toBeInTheDocument();
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("persiste preferencias de presentación al remontar sin restaurar filtros ni selección", () => {
  const product: Product = { id: "pref-p", title: "Producto de prueba", description: "", category: "flores",
    price_1: 10, stock: 3, img: "", status: "borrador" };
  const reload = vi.fn().mockResolvedValue(undefined);
  vi.mocked(useAdminProducts).mockReturnValue({
    data: [product], isLoading: false, isFullCatalogLoaded: true, categories: [], error: null, reload,
  });
  const mount = () => render(<MemoryRouter><ProductsAdminPage /></MemoryRouter>);
  const first = mount();
  expect(screen.getByLabelText("Densidad de productos")).toHaveValue("comfortable");
  fireEvent.change(screen.getByLabelText("Densidad de productos"), { target: { value: "compact" } });
  fireEvent.click(screen.getByRole("button", { name: "Tabla" }));
  fireEvent.click(screen.getByLabelText("Imagen"));
  fireEvent.change(screen.getByLabelText("Ordenar productos"), { target: { value: "price-desc" } });
  fireEvent.change(screen.getByLabelText("Productos por página"), { target: { value: "25" } });
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar productos" }), { target: { value: "Producto" } });
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  expect(screen.getByText("1 seleccionados")).toBeInTheDocument();
  expect(loadProductAdminPreferences()).toMatchObject({ viewMode: "table", density: "compact",
    columns: { image: false }, sort: "price-desc", pageSize: 25 });
  first.unmount();

  mount();
  expect(screen.getByRole("button", { name: "Tabla" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("Densidad de productos")).toHaveValue("compact");
  expect(screen.getByLabelText("Imagen")).not.toBeChecked();
  expect(screen.getByLabelText("Ordenar productos")).toHaveValue("price-desc");
  expect(screen.getByLabelText("Productos por página")).toHaveValue("25");
  expect(screen.getByRole("searchbox", { name: "Buscar productos" })).toHaveValue("");
  expect(screen.getByText("0 seleccionados")).toBeInTheDocument();

  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar productos" }), { target: { value: "Producto" } });
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar visibles" }));
  fireEvent.click(screen.getByRole("button", { name: "Restablecer vista" }));
  expect(screen.getByRole("button", { name: "Tarjetas" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("Densidad de productos")).toHaveValue("comfortable");
  expect(screen.getByLabelText("Ordenar productos")).toHaveValue("relevance");
  expect(screen.getByLabelText("Productos por página")).toHaveValue("50");
  expect(screen.getByRole("searchbox", { name: "Buscar productos" })).toHaveValue("Producto");
  expect(screen.getByText("1 seleccionados")).toBeInTheDocument();
  expect(loadProductAdminPreferences().columns.image).toBe(true);
  expect(reload).not.toHaveBeenCalled();
  expect(publishAdminProduct).not.toHaveBeenCalled();
});

it("abre el perfil real del alta confirmada tras recargar el catálogo, sin publicar",async()=>{
  const brandId=PRODUCT_EDIT_TEST_BRAND;
  const auth=vi.mocked(useAdminAuth).getMockImplementation()!();
  vi.mocked(useAdminAuth).mockReturnValue({...auth, configuration:{...auth.configuration!,brandId}});
  const originalGate=vi.mocked(resolveProductEditAccess).getMockImplementation()!;
  // Simula autorización TEST; deja los editores bloqueados tras abrir para aislar el handoff.
  vi.mocked(resolveProductEditAccess).mockImplementation(context=>context.productAvailable
    ? {allowed:false,blockers:["ORIGIN"]} : {allowed:false,blockers:["PRODUCT"]});
  const created={id:"new-core",code:"WPM-NEW",name:"Nuevo borrador",categoryId:"c",brandId,status:"DRAFT" as const};
  const current:Product={id:created.id,code:created.code,title:created.name,description:"Dato leído de CORE",category:"flores",status:"borrador",price_1:12,price_6:10,img:""};
  const reload=vi.fn().mockResolvedValue(undefined);
  const initial={data:[] as Product[],isLoading:false,isFullCatalogLoaded:true,error:null,categories:[],reload};
  const reloadSnapshot=vi.fn().mockImplementation(async()=>{
    vi.mocked(useAdminProducts).mockReturnValue({...initial,data:[current],reloadSnapshot});
    return [current];
  });
  vi.mocked(useAdminProducts).mockReturnValue({...initial,reloadSnapshot});
  vi.mocked(jungCoreProtectedProductCreation.loadOptions).mockResolvedValue({id:brandId,name:"Wooly",categories:[{id:"c",name:"Flores"}],priceLists:[]});
  vi.mocked(jungCoreProtectedProductCreation.create).mockResolvedValue(created);
  try {
    render(<MemoryRouter><ProductsAdminPage/></MemoryRouter>);
    fireEvent.click(screen.getByRole("button",{name:"+ Crear producto"}));
    const form=within(screen.getByRole("dialog",{name:"Crear producto"}));
    await waitFor(()=>expect(form.getByLabelText("Categoría",{exact:true})).toBeEnabled());
    fireEvent.change(form.getByLabelText("Código",{exact:true}),{target:{value:created.code}});
    fireEvent.change(form.getByLabelText("Nombre",{exact:true}),{target:{value:created.name}});
    fireEvent.change(form.getByLabelText("Categoría",{exact:true}),{target:{value:"c"}});
    fireEvent.click(form.getByRole("button",{name:"Crear producto",exact:true}));
    const profile=await screen.findByRole("dialog",{name:created.name});
    const summary=within(within(profile).getByRole("region",{name:"Resumen operativo"}));
    expect(summary.getByText("Dato leído de CORE")).toBeVisible();
    const prices=within(summary.getByRole("region",{name:"Precios comerciales del resumen"}));
    expect(prices.getByText("6 unidades",{exact:true})).toBeVisible();
    expect(screen.queryByRole("dialog",{name:"Crear producto"})).not.toBeInTheDocument();
    expect(reloadSnapshot).toHaveBeenCalledOnce();
    expect(jungCoreProtectedProductCreation.create).toHaveBeenCalledOnce();
    expect(publishAdminProduct).not.toHaveBeenCalled();
  } finally {vi.mocked(resolveProductEditAccess).mockImplementation(originalGate);}
});
