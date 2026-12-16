import {
  render,
  screen,
  fireEvent,
} from "@testing-library/react";

import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  DEFAULT_PRODUCT_ADMIN_COLUMNS,
} from "@/modules/products-admin/domain/ProductAdminDisplay";

import {
  EMPTY_PRODUCT_ADMIN_FILTERS,
} from "@/modules/products-admin/domain/ProductAdminFilters";

import type {
  ProductAdminViewMode,
} from "@/modules/products-admin/domain/ProductAdminViewMode";

import ProductsToolbar from "./ProductsToolbar";
import { PRODUCT_ADMIN_SORT_OPTIONS } from "../../domain/ProductAdminSort";

function renderToolbar(
  viewMode: ProductAdminViewMode,
  onSortChange = vi.fn(),
  enableSorting = true,
) {
  return render(
    <ProductsToolbar
      filters={EMPTY_PRODUCT_ADMIN_FILTERS}
      categories={[]}
      campaigns={[]}
      resultCount={0}
      visibleCount={0}
      sellableCount={0}
      viewMode={viewMode}
      density="comfortable"
      columns={DEFAULT_PRODUCT_ADMIN_COLUMNS}
      hasActiveFilters={false}
      {...(enableSorting ? { sort: "relevance" as const, onSortChange } : {})}
      onFiltersChange={vi.fn()}
      onViewModeChange={vi.fn()}
      onDensityChange={vi.fn()}
      onToggleColumn={vi.fn()}
      onClear={vi.fn()}
    />,
  );
}

describe("ProductsToolbar", () => {
  it.each([
    "grid",
    "list",
  ] as const)(
    "oculta configuración tabular en vista %s",
    (viewMode) => {
      renderToolbar(viewMode);

      expect(
        screen.queryByLabelText(
          "Densidad de productos",
        ),
      ).not.toBeInTheDocument();

      expect(
        screen.queryByText(
          "Columnas",
        ),
      ).not.toBeInTheDocument();
    },
  );

  it(
    "muestra densidad y columnas únicamente en Tabla",
    () => {
      renderToolbar("table");

      expect(
        screen.getByLabelText(
          "Densidad de productos",
        ),
      ).toBeInTheDocument();

      expect(
        screen.getAllByText(
          "Columnas",
        ).length,
      ).toBeGreaterThan(0);
    },
  );
});

it.each(["grid", "list", "table"] as const)("expone el ordenamiento en vista %s", (viewMode) => {
  const onSortChange = vi.fn();
  renderToolbar(viewMode, onSortChange);
  const select = screen.getByLabelText("Ordenar productos");
  expect(select).toHaveValue("relevance");
  expect(screen.getAllByRole("option").filter(option =>
    option.parentElement === select
  )).toHaveLength(PRODUCT_ADMIN_SORT_OPTIONS.length);
  fireEvent.change(select, { target: { value: "price-desc" } });
  expect(onSortChange).toHaveBeenCalledExactlyOnceWith("price-desc");
});

it.each(["grid", "list", "table"] as const)("mantiene compatibilidad con consumidores sin ordenamiento en %s", (viewMode) => {
  renderToolbar(viewMode, vi.fn(), false);
  expect(screen.queryByLabelText("Ordenar productos")).not.toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: "Buscar productos" })).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Vista de productos" })).toBeInTheDocument();
});
