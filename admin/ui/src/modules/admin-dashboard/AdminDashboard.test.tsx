import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminDashboard from "./AdminDashboard";
import { useAdminProducts } from "@/modules/products-admin/hooks/useAdminProducts";
import { getCommercialDashboard } from "@/modules/commercial/services/getCommercialDashboard";

vi.mock("@/modules/admin-auth/context/AdminAuthContext", () => ({
  useAdminAuth: () => ({ configuration: { brandId: "test-brand", campaigns: [] } }),
  useOptionalAdminAuth: () => undefined,
}));
vi.mock("@/modules/products-admin/hooks/useAdminProducts", () => ({ useAdminProducts: vi.fn() }));
vi.mock("@/modules/commercial/services/getCommercialDashboard", () => ({ getCommercialDashboard: vi.fn() }));

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/admin/dashboard"]}><AdminDashboard /></MemoryRouter></QueryClientProvider>);
}

describe("WOOLY-UI-LAB-01D Dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCommercialDashboard).mockResolvedValue({});
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [], categories: [], isLoading: false, isFullCatalogLoaded: true,
      error: null, reload: vi.fn().mockResolvedValue(undefined),
    });
  });

  it("conserva navegación y muestra cero solo ante una lectura vacía confirmada", () => {
    renderDashboard();
    expect(screen.getByRole("heading", { name: "Dashboard general" })).toBeInTheDocument();
    expect(screen.getByText("No hay productos registrados en el catálogo consultado.")).toBeInTheDocument();
    expect(screen.getByText("Fuente pendiente de integración")).toBeInTheDocument();
    const shortcuts = screen.getByRole("region", { name: "Accesos rápidos" });
    expect(within(shortcuts).getByRole("link", { name: "Productos" })).toHaveAttribute("href", "/admin");
  });

  it("mantiene el shell y no convierte el fallo de catálogo en cero", () => {
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [], categories: [], isLoading: false, isFullCatalogLoaded: false,
      error: new Error("503"), reload: vi.fn().mockResolvedValue(undefined),
    });
    renderDashboard();
    expect(screen.getByRole("navigation", { name: "Wooly Admin" })).toBeInTheDocument();
    expect(screen.getByText("No se pudo consultar el catálogo. Reintenta sin salir del dashboard.")).toBeInTheDocument();
    expect(screen.getByText("Productos registrados").closest("article")).toHaveTextContent("—");
    expect(screen.queryByText("No hay productos registrados en el catálogo consultado.")).not.toBeInTheDocument();
  });

  it("distingue carga de ausencia de datos", () => {
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [], categories: [], isLoading: true, isFullCatalogLoaded: false,
      error: null, reload: vi.fn().mockResolvedValue(undefined),
    });
    renderDashboard();
    expect(screen.getByText("Consultando catálogo de la marca…")).toBeInTheDocument();
    expect(screen.getByText("Productos registrados").closest("article")).toHaveTextContent("—");
  });
});
