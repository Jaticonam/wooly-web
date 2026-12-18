import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Product } from "@wooly/contracts/types/product";
import ProductAdminExplorer from "./ProductAdminExplorer";

const product: Product = {
  id: "CT-553",
  title: "Ramo Minirosas Premium",
  description: "Ramo decorativo.",
  category: "flores",
  price_1: 5.5,
  stock: 24,
  img: "",
  status: "publicado",
};

describe("ProductAdminExplorer", () => {
  it.each(["grid", "list"] as const)("selecciona el producto desde la vista %s", (viewMode) => {
    const onSelectProduct = vi.fn();
    render(
      <ProductAdminExplorer
        products={[product]}
        campaigns={[]}
        viewMode={viewMode}
        isReady
        onSelectProduct={onSelectProduct}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: viewMode === "grid" ? `Ver detalle de ${product.title}` : `Abrir ${product.title}`,
      }),
    );
    expect(onSelectProduct).toHaveBeenCalledWith(product);
  });
});

it("keeps row opening explicit, selection independent and commercial columns ordered", () => {
  const select = vi.fn(),
    toggle = vi.fn();
  const { container } = render(
    <ProductAdminExplorer
      products={[product]}
      campaigns={[]}
      viewMode="list"
      isReady
      onSelectProduct={select}
      onToggleProductSelection={toggle}
    />,
  );
  expect(
    Array.from(container.querySelectorAll("section > header span")).map((x) => x.textContent),
  ).toEqual(["", "Producto", "Categoría", "Estado", "Precio", "Stock", "Acciones"]);
  expect(container.querySelector(".product-admin-row__open")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar " + product.title }));
  expect(toggle).toHaveBeenCalledWith(product);
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(product.title));
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Abrir " + product.title }));
  expect(select).toHaveBeenCalledWith(product);
});
it("orders optional table columns and always exposes Abrir under Acciones", () => {
  const select = vi.fn();
  const props = {
    products: [product],
    campaigns: [],
    viewMode: "table" as const,
    isReady: true,
    onSelectProduct: select,
  };
  const { rerender } = render(<ProductAdminExplorer {...props} />);
  expect(screen.getAllByRole("columnheader").map((x) => x.textContent)).toEqual([
    "",
    "Código",
    "Producto",
    "Imagen",
    "Categoría",
    "Estado",
    "Precio",
    "Stock",
    "Prioridad",
    "Acciones",
  ]);
  expect(screen.queryByText("Ficha")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Abrir " + product.title }));
  expect(select).toHaveBeenCalledWith(product);
  rerender(
    <ProductAdminExplorer
      {...props}
      columns={{
        image: false,
        category: false,
        status: false,
        price: false,
        stock: false,
        priority: false,
      }}
    />,
  );
  expect(screen.getAllByRole("columnheader").map((x) => x.textContent)).toEqual([
    "",
    "Código",
    "Producto",
    "Acciones",
  ]);
  expect(screen.getByText("Abrir")).toBeInTheDocument();
});

it.each(["list", "table"] as const)(
  "publishes only the row product in %s, keeping opening separate",
  (viewMode) => {
    const onPublishProduct = vi.fn(),
      onSelectProduct = vi.fn();
    const draft = { ...product, status: "borrador" };
    const props = {
      products: [draft],
      campaigns: [],
      viewMode,
      isReady: true,
      onSelectProduct,
      onPublishProduct,
    };
    const { rerender } = render(<ProductAdminExplorer {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Publicar " + product.title }));
    expect(onPublishProduct).toHaveBeenCalledWith(draft);
    expect(onSelectProduct).not.toHaveBeenCalled();
    rerender(<ProductAdminExplorer {...props} publishingProductId={draft.id} />);
    expect(screen.getByText("Publicando…")).toBeDisabled();
    rerender(<ProductAdminExplorer {...props} products={[product]} />);
    expect(screen.getByRole("button", {name: "Publicar " + product.title})).toBeDisabled();
  },
);

it("wires grid publication and disables every card while a publication is pending", () => {
  const publish=vi.fn(), select=vi.fn();
  const draft={...product,status:"borrador"};
  const other={...draft,id:"other",title:"Otro producto"};
  const props={products:[draft,other], campaigns:[],viewMode:"grid" as const,isReady:true,onSelectProduct:select,onPublishProduct:publish};
  const {rerender}=render(<ProductAdminExplorer {...props} />);
  fireEvent.click(screen.getByRole("button",{name:"Publicar " + draft.title}));
  expect(publish).toHaveBeenCalledExactlyOnceWith(draft);
  expect(select).not.toHaveBeenCalled();
  rerender(<ProductAdminExplorer {...props} publishingProductId={draft.id} />);
  expect(screen.getByText("Publicando…")).toBeDisabled();
  const otherButton=screen.getByRole("button",{name:"Publicar " + other.title});
  expect(otherButton).toBeDisabled();
  fireEvent.click(otherButton);
  expect(publish).toHaveBeenCalledTimes(1);
  rerender(<ProductAdminExplorer {...props} onPublishProduct={undefined} />);
  expect(screen.queryByRole("button",{name:/Publicar/})).not.toBeInTheDocument();
});

it("activa filas independientes solo cuando el host lo solicita y conserva el orden", () => {
  const other = { ...product, id: "other", title: "Otro producto" };
  const select = vi.fn(), toggle = vi.fn();
  const props = { products: [other, product], campaigns: [], viewMode: "list" as const,
    isReady: true, onSelectProduct: select, onToggleProductSelection: toggle,
    selectedProductIds: new Set([product.id]) };
  const { container, rerender } = render(<ProductAdminExplorer {...props} adaptiveRows />);
  const list = screen.getByRole("region", { name: "Lista de productos" });
  expect(list).toHaveClass("is-adaptive");
  expect(list.querySelector("header")).toBeNull();
  expect(screen.getAllByRole("heading", { level: 2 }).map(node => node.textContent)).toEqual([other.title, product.title]);
  expect(screen.getByRole("button", { name: `Quitar ${product.title} de la selección` })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: `Seleccionar ${other.title}` }));
  expect(toggle).toHaveBeenCalledExactlyOnceWith(other);
  fireEvent.click(screen.getByRole("button", { name: `Abrir ${product.title}` }));
  expect(select).toHaveBeenCalledExactlyOnceWith(product);
  rerender(<ProductAdminExplorer {...props} />);
  expect(container.querySelector(".product-admin-explorer__list > header")).not.toBeNull();
  expect(container.querySelector(".is-adaptive-card")).toBeNull();
});

it("muestra ofertas y escalas verificadas y recupera imágenes fallidas en filas adaptativas", () => {
  const draft = { ...product, status: "borrador", img: "/foto.jpg", price_1: 25, price_offer: 20, price_3: 18, price_12: 16 };
  const props = { products: [draft], campaigns: [], viewMode: "list" as const,
    adaptiveRows: true, isReady: true, onSelectProduct: vi.fn(), onPublishProduct: vi.fn() };
  const { rerender } = render(<ProductAdminExplorer {...props} />);
  expect(screen.getByText("Oferta")).toBeInTheDocument();
  expect(screen.getByText("Normal")).toBeInTheDocument();
  expect(screen.getByText("Mayor (3u)")).toBeInTheDocument();
  expect(screen.getByText("Docena (12u)")).toBeInTheDocument();
  fireEvent.error(screen.getByRole("img", { name: draft.title }));
  expect(screen.getByRole("img", { name: `Imagen no disponible para ${draft.title}` })).toBeInTheDocument();
  rerender(<ProductAdminExplorer {...props} products={[{ ...draft, img: "/nueva.jpg" }]} />);
  expect(screen.getByRole("img", { name: draft.title })).toHaveAttribute("src", "/nueva.jpg");
  rerender(<ProductAdminExplorer {...props} products={[{ ...draft, status: " Publicado " }]} />);
  expect(screen.getByRole("button", { name: `Publicar ${draft.title}` })).toBeDisabled();
});

it("conserva selección y orden en las tres vistas con filas adaptativas habilitadas", () => {
  const other = { ...product, id: "other", title: "Otro producto" };
  const props = { products: [other, product], campaigns: [], adaptiveRows: true,
    isReady: true, onSelectProduct: vi.fn(), onToggleProductSelection: vi.fn(),
    selectedProductIds: new Set([product.id]) };
  const { rerender } = render(<ProductAdminExplorer {...props} viewMode="grid" />);
  for (const mode of ["grid", "list", "table"] as const) {
    rerender(<ProductAdminExplorer {...props} viewMode={mode} />);
    expect(screen.getByRole("button", { name: `Quitar ${product.title} de la selección` })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: `Seleccionar ${other.title}` })).toHaveAttribute("aria-pressed", "false");
  }
});

it("la tabla PRO delega selección de página y conserva IDs fuera de página", () => {
  const other = { ...product, id: "other", title: "Otro producto" };
  const toggle = vi.fn(), togglePage = vi.fn();
  const props = { products: [product, other], campaigns: [], viewMode: "table" as const,
    professionalTable: true, isReady: true, onSelectProduct: vi.fn(),
    onToggleProductSelection: toggle, onTogglePageSelection: togglePage };
  const { rerender } = render(<ProductAdminExplorer {...props} selectedProductIds={new Set([product.id, "outside"])} />);
  expect(screen.getByRole("region", { name: "Tabla administrativa de productos" })).toHaveAttribute("tabindex", "0");
  expect(screen.getByRole("table")).toBeInTheDocument();
  expect(screen.getAllByRole("columnheader").every(header => header.getAttribute("scope") === "col")).toBe(true);
  const partial = screen.getByRole("button", { name: "Seleccionar página de tabla" });
  expect(partial).toHaveAttribute("aria-pressed", "mixed");
  fireEvent.click(partial);
  expect(togglePage).toHaveBeenCalledTimes(1);
  expect(toggle).not.toHaveBeenCalled();
  rerender(<ProductAdminExplorer {...props} selectedProductIds={new Set([product.id, other.id, "outside"])} />);
  expect(screen.getByRole("button", { name: "Deseleccionar página de tabla" })).toHaveAttribute("aria-pressed", "true");
  rerender(<ProductAdminExplorer {...props} onToggleProductSelection={undefined} onTogglePageSelection={undefined} />);
  expect(screen.getByRole("button", { name: "Seleccionar página de tabla" })).toBeDisabled();
  expect(screen.getByRole("button", { name: `Seleccionar ${product.title}` })).toBeDisabled();
});

it("tabla PRO conserva fotografía completa, fallback, estado normalizado y columnas opcionales", () => {
  const item = { ...product, img: "/foto.jpg", status: " Publicado ", priority: NaN };
  const publish = vi.fn();
  const props = { products: [item], campaigns: [], viewMode: "table" as const, professionalTable: true,
    isReady: true, onSelectProduct: vi.fn(), onPublishProduct: publish };
  const { rerender } = render(<ProductAdminExplorer {...props} />);
  fireEvent.error(screen.getByRole("img", { name: item.title }));
  expect(screen.getByRole("img", { name: `Imagen no disponible para ${item.title}` })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: `Publicar ${item.title}` })).toBeDisabled();
  expect(screen.getByText("—")).toBeInTheDocument();
  rerender(<ProductAdminExplorer {...props} products={[{ ...item, img: "/nueva.jpg" }]} />);
  expect(screen.getByRole("img", { name: item.title })).toHaveAttribute("src", "/nueva.jpg");
  rerender(<ProductAdminExplorer {...props} columns={{ image: false, category: false, status: false, price: false, stock: false, priority: false }} />);
  expect(screen.getAllByRole("columnheader").map(header => header.textContent)).toEqual(["", "Código", "Producto", "Acciones"]);
  expect(screen.queryByRole("img", { name: item.title })).not.toBeInTheDocument();
  expect(publish).not.toHaveBeenCalled();
});

it("mantiene la tabla legada cuando el consumidor no solicita modo PRO", () => {
  const { container } = render(<ProductAdminExplorer products={[product]} campaigns={[]} viewMode="table" isReady onSelectProduct={vi.fn()} />);
  expect(container.querySelector(".product-admin-table.is-professional")).toBeNull();
  expect(screen.queryByRole("button", { name: "Seleccionar página de tabla" })).not.toBeInTheDocument();
  expect(screen.getByRole("table")).toBeInTheDocument();
});

it.each(["grid", "list", "table"] as const)("muestra saldo de borradores en %s", viewMode => {
  render(<ProductAdminExplorer adaptiveRows professionalTable products={[{ ...product, stock: 200, status: "borrador" }]}
    campaigns={[]} viewMode={viewMode} isReady onSelectProduct={vi.fn()} />);
  expect(screen.getByText("Disponible · 200")).toHaveClass("is-available");
  expect(screen.getByText("Borrador")).toBeVisible();
});
