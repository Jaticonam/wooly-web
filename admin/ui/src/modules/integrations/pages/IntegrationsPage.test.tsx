import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import IntegrationsPage, { compareCoreSyncSnapshot } from "./IntegrationsPage";

vi.mock("@/modules/admin/components/AdminShell/AdminShell", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <div data-testid="admin-shell">{children}</div>
  ),
}));

vi.mock(
  "@/modules/products-admin/components/SheetsMasterPanel/SheetsMasterPanel",
  () => ({
    default: () => <div data-testid="sheets-master-panel">Sheets fixture</div>,
  }),
);

function openRoute(route: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route
            path="/admin/integrations/*"
            element={<IntegrationsPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("INT-01.5 integrations navigation", () => {
  it("renders the integration center without mounting Sheets", () => {
    openRoute("/admin/integrations");

    expect(screen.getByText("Centro de Integraciones")).toBeInTheDocument();
    expect(screen.getByText("Meta Commerce")).toBeInTheDocument();
    expect(screen.queryByTestId("sheets-master-panel")).not.toBeInTheDocument();
  });

  it("mounts Sheets only on its own English route", () => {
    openRoute("/admin/integrations/google-sheets");

    expect(screen.getByTestId("sheets-master-panel")).toBeInTheDocument();
    expect(screen.queryByText("Meta Commerce")).not.toBeInTheDocument();
  });

  it("shows CORE without mounting Sheets", () => {
    openRoute("/admin/integrations/jung-core");

    expect(screen.getByText("Abrir Product Explorer")).toBeInTheDocument();
    expect(screen.getAllByRole("button",{name:"Consultar TEST y PRODUCCIÓN"})).toHaveLength(1);
    expect(screen.queryByRole("button",{name:"Consultar ambos entornos"})).not.toBeInTheDocument();
    expect(screen.queryByTestId("sheets-master-panel")).not.toBeInTheDocument();
  });

  it("shows R2 as pending without mounting Sheets", () => {
    openRoute("/admin/integrations/cloudflare-r2");

    expect(screen.getByText(/Integración de imágenes pendiente/)).toBeInTheDocument();
    expect(screen.queryByTestId("sheets-master-panel")).not.toBeInTheDocument();
  });

  it("rejects unknown integration sections", () => {
    openRoute("/admin/integrations/unknown-service");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Integración no encontrada",
    );
    expect(screen.queryByTestId("sheets-master-panel")).not.toBeInTheDocument();
  });
});

describe("WOOLY-SYNC-04 commercial comparison", () => {
  type Snapshot = Parameters<typeof compareCoreSyncSnapshot>[0];
  const category = { id: "test-cat", code: "FLOWERS", name: "Flores", slug: "flores", status: "ACTIVE" };
  const product = {
    id: "test-product", code: "P-001", name: "Ramo", slug: "ramo",
    description: null, status: "DRAFT", category: { id: category.id, code: category.code },
  };
  const prodCategory = { ...category, id: "prod-cat" };
  const prodProduct = { ...product, id: "prod-product", status: "PUBLISHED",
    category: { id: prodCategory.id, code: prodCategory.code } };
  function snapshot(test: Snapshot["test"], production: Snapshot["production"]): Snapshot {
    return { success: true, contract: "wooly-core-sync.read.v1", readOnly: true, brand: "wooly", test, production };
  }
  it("matches commercial codes despite differing UUIDs and publication states", () => {
    const rows = compareCoreSyncSnapshot(snapshot(
      { categories: [category], products: [product] },
      { categories: [prodCategory], products: [prodProduct] },
    ));
    expect(rows.map(row => row.status)).toEqual(["SYNCED", "SYNCED"]);
  });
  it("detects missing categories before new products", () => {
    const rows = compareCoreSyncSnapshot(snapshot(
      { categories: [category], products: [product] }, { categories: [], products: [] },
    ));
    expect(rows.map(row => row.status)).toEqual(["NEW", "NEW"]);
    expect(rows[1].differences).toContain("Crear categoría antes del producto");
  });
  it("detects modified fields without authorizing transfer", () => {
    const rows = compareCoreSyncSnapshot(snapshot(
      { categories: [category], products: [product] },
      { categories: [prodCategory], products: [{ ...prodProduct, name: "Otro" }] },
    ));
    expect(rows[1]).toMatchObject({ status: "MODIFIED", differences: ["nombre"] });
  });
  it("preserves production-only records including legacy null codes", () => {
    const rows = compareCoreSyncSnapshot(snapshot(
      { categories: [], products: [] },
      { categories: [prodCategory], products: [{ ...prodProduct, code: null }] },
    ));
    expect(rows.map(row => row.status)).toEqual(["PROD_ONLY", "PROD_ONLY"]);
  });
  it("blocks missing source identity and duplicate codes", () => {
    const rows = compareCoreSyncSnapshot(snapshot(
      { categories: [category], products: [product, { ...product, id: "dup" }, { ...product, id: "missing", code: null }] },
      { categories: [prodCategory], products: [] },
    ));
    expect(rows.filter(row => row.entity === "Producto").every(row => row.status === "BLOCKED")).toBe(true);
  });
  it("blocks a new product without a valid source category", () => {
    const rows = compareCoreSyncSnapshot(snapshot(
      { categories: [], products: [product] }, { categories: [], products: [] },
    ));
    expect(rows[0].status).toBe("BLOCKED");
  });
  it("explains category slug conflicts and allows explicit equivalence review", () => {
    const target = { ...prodCategory, code: "LEGACY_FLORES" };
    const data = snapshot(
      { categories: [category], products: [product] },
      { categories: [target], products: [] },
    );
    const before = compareCoreSyncSnapshot(data);
    expect(before[0]).toMatchObject({ status: "BLOCKED", targetCode: "LEGACY_FLORES",
      candidate: { code: "LEGACY_FLORES", name: "Flores", slug: "flores" } });
    expect(before[0].differences[0]).toContain("Slug ocupado en PRODUCCIÓN");
    expect(before.find(row => row.entity === "Producto")?.status).toBe("BLOCKED");
    const after = compareCoreSyncSnapshot(data, { [before[0].key]: "LEGACY_FLORES" });
    expect(after[0].status).toBe("SYNCED");
    expect(after.find(row => row.entity === "Producto")).toMatchObject({
      status: "NEW", differences: ["Utilizar categoría productiva: LEGACY_FLORES"],
    });
  });
  it("does not propose an equivalence when the category name differs", () => {
    const data = snapshot(
      { categories: [category], products: [product] },
      { categories: [{ ...prodCategory, code: "OTHER", name: "Cajas" }], products: [] },
    );
    const rows = compareCoreSyncSnapshot(data);
    expect(rows[0].status).toBe("BLOCKED");
    expect(rows[0].candidate).toBeUndefined();
    expect(compareCoreSyncSnapshot(data, { [rows[0].key]: "OTHER" })[0].status).toBe("BLOCKED");
  });
  it("rejects an approval for a different destination code", () => {
    const data = snapshot(
      { categories: [category], products: [product] },
      { categories: [{ ...prodCategory, code: "LEGACY_FLORES" }], products: [] },
    );
    const before = compareCoreSyncSnapshot(data);
    expect(compareCoreSyncSnapshot(data, { [before[0].key]: "UNRELATED" })[0].status).toBe("BLOCKED");
  });
  it("blocks conflicting target slugs", () => {
    const rows = compareCoreSyncSnapshot(snapshot(
      { categories: [category], products: [product] },
      { categories: [prodCategory], products: [{ ...prodProduct, code: "OTHER" }] },
    ));
    expect(rows.find(row => row.code === "P-001")?.status).toBe("BLOCKED");
  });
});
