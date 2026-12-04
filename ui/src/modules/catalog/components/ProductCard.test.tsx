import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import {
  MemoryRouter,
  Route,
  Routes,
} from "react-router-dom";

import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  Product,
} from "@wooly/contracts/types/product";

import {
  downloadProductCardCapture,
} from "@/modules/catalog/utils/ProductCardCapture";

import {
  ProductCard,
} from "./ProductCard";

vi.mock(
  "@/modules/catalog/utils/ProductCardCapture",
  () => ({
    downloadProductCardCapture: vi.fn(),
  }),
);

function createProduct(
  overrides: Partial<Product> = {},
): Product {
  return {
    id: "FLOR-001",
    title: "Rosa premium",
    description: "Producto de prueba.",
    category: "flores",
    price_1: 10,
    price_offer: 8,
    price_3: 9,
    price_12: 7,
    price_50: 6,
    price_100: 5,
    stock: 20,
    img: "https://example.com/product.jpg",
    status: "publicado",
    campaigns: [],
    ...overrides,
  };
}

describe(
  "ProductCard pricing",
  () => {
    it(
      "integra la oferta exclusiva y oculta los tiers mayoristas",
      () => {
        const { container } =
          render(
            <MemoryRouter
              future={{
                v7_startTransition: true,
                v7_relativeSplatPath: true,
              }}
            >
              <ProductCard
                product={createProduct()}
                onAddToCart={vi.fn()}
              />
            </MemoryRouter>,
          );

        const text =
          container.textContent ??
          "";

        expect(text).toContain(
          "8.0",
        );
        expect(text).toContain(
          "S/10.0",
        );
        expect(text).not.toContain(
          "Por Mayor (3u)",
        );
        expect(text).not.toContain(
          "Por Docena (12u)",
        );
        expect(text).not.toContain(
          "Medio ciento (50u)",
        );
        expect(text).not.toContain(
          "Por Caja (100u)",
        );
      },
    );

    it(
      "rechaza una oferta mayor y omite tiers inválidos",
      () => {
        const { container } =
          render(
            <MemoryRouter
              future={{
                v7_startTransition: true,
                v7_relativeSplatPath: true,
              }}
            >
              <ProductCard
                product={createProduct({
                  price_offer: 12,
                  price_3: -5,
                  price_12:
                    Number.POSITIVE_INFINITY,
                  price_50:
                    Number.NaN,
                  price_100: 0,
                })}
                onAddToCart={vi.fn()}
              />
            </MemoryRouter>,
          );

        const text =
          container.textContent ??
          "";

        expect(text).toContain(
          "10.0",
        );
        expect(
          container.querySelector(
            ".line-through",
          ),
        ).toBeNull();
        expect(text).not.toContain(
          "Precios mayorista",
        );
      },
    );
  },
);
describe(
  "ProductCard accessibility",
  () => {
    it(
      "permite abrir el detalle con teclado desde la tarjeta",
      () => {
        render(
          <MemoryRouter
            initialEntries={[
              "/",
            ]}
            future={{
              v7_startTransition: true,
              v7_relativeSplatPath: true,
            }}
          >
            <Routes>
              <Route
                path="/"
                element={
                  <ProductCard
                    product={createProduct()}
                    onAddToCart={vi.fn()}
                  />
                }
              />

              <Route
                path="/catalogo/producto.html"
                element={
                  <div>
                    Detalle destino
                  </div>
                }
              />
            </Routes>
          </MemoryRouter>,
        );

        fireEvent.keyDown(
          screen.getByRole(
            "link",
            {
              name:
                "Ver detalle de Rosa premium",
            },
          ),
          {
            key:
              "Enter",
          },
        );

        expect(
          screen.getByText(
            "Detalle destino",
          ),
        ).toBeInTheDocument();
      },
    );
  },
);

describe(
  "ProductCard image loading",
  () => {
    it(
      "prioriza explícitamente imágenes del primer viewport",
      () => {
        const {
          container,
        } = render(
          <MemoryRouter
            future={{
              v7_startTransition: true,
              v7_relativeSplatPath: true,
            }}
          >
            <ProductCard
              product={createProduct()}
              onAddToCart={vi.fn()}
              imagePriority
            />
          </MemoryRouter>,
        );

        const heroImage =
          container.querySelector(
            ".card-product-image > img",
          );

        expect(
          heroImage,
        ).toHaveAttribute(
          "loading",
          "eager",
        );

        expect(
          heroImage,
        ).toHaveAttribute(
          "decoding",
          "async",
        );
      },
    );

    it(
      "mantiene lazy loading por defecto",
      () => {
        const {
          container,
        } = render(
          <MemoryRouter
            future={{
              v7_startTransition: true,
              v7_relativeSplatPath: true,
            }}
          >
            <ProductCard
              product={createProduct()}
              onAddToCart={vi.fn()}
            />
          </MemoryRouter>,
        );

        const heroImage =
          container.querySelector(
            ".card-product-image > img",
          );

        expect(
          heroImage,
        ).toHaveAttribute(
          "loading",
          "lazy",
        );
      },
    );
  },
);

describe(
  "ProductCard capture",
  () => {
    it(
      "muestra Capturar producto y descarga usando el codigo",
      async () => {
        vi.mocked(
          downloadProductCardCapture,
        ).mockResolvedValue();

        const { getByRole } =
          render(
            <MemoryRouter
              future={{
                v7_startTransition: true,
                v7_relativeSplatPath: true,
              }}
            >
              <ProductCard
                product={createProduct()}
                onAddToCart={vi.fn()}
              />
            </MemoryRouter>,
          );

        const captureButton =
          getByRole(
            "button",
            {
              name: "Capturar producto",
            },
          );

        expect(
          captureButton.className,
        ).toContain(
          "bottom-2.5",
        );

        expect(
          captureButton.className,
        ).toContain(
          "left-1/2",
        );

        fireEvent.click(
          captureButton,
        );

        await waitFor(
          () => {
            expect(
              downloadProductCardCapture,
            ).toHaveBeenCalledTimes(
              1,
            );
          },
        );

        expect(
          downloadProductCardCapture,
        ).toHaveBeenCalledWith(
          expect.any(
            HTMLElement,
          ),
          "FLOR-001",
        );

        const captureNode =
          vi.mocked(
            downloadProductCardCapture,
          ).mock.calls[0][0];

        expect(
          captureNode.dataset
            .productCaptureNode,
        ).toBe("true");

        expect(
          captureNode.style.left,
        ).toBe("");

        expect(
          captureNode.parentElement
            ?.dataset
            .productCaptureHost,
        ).toBe("true");

        expect(
          captureNode.parentElement
            ?.style.left,
        ).toBe(
          "-10000px",
        );
      },
    );
  },
);


describe("W-UX-01 wholesale shortcuts", () => {
  it("abre las cantidades 3 y 12 y conserva Agregar", () => {
    const product = createProduct({ price_offer: null });
    const onAddToCart = vi.fn();

    render(
      <MemoryRouter>
        <ProductCard
          product={product}
          onAddToCart={onAddToCart}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", {
      name: /Por Mayor/,
    }));
    expect(onAddToCart).toHaveBeenLastCalledWith(product, 3);

    fireEvent.click(screen.getByRole("button", {
      name: /Por Docena/,
    }));
    expect(onAddToCart).toHaveBeenLastCalledWith(product, 12);

    fireEvent.click(screen.getByRole("button", {
      name: "Agregar",
    }));
    expect(onAddToCart).toHaveBeenLastCalledWith(product);
    expect(onAddToCart).toHaveBeenCalledTimes(3);
  });
});


describe("W-PUBLIC-PROFILE-01 commercial code", () => {
  it("muestra el codigo comercial sin exponer el UUID", () => {
    const product = createProduct({
      id: "9ff7e86f-6d4b-4523-9a97-a73cedd614af",
      code: "CT-554",
      category: "flores",
    });

    const { container } = render(
      <MemoryRouter>
        <ProductCard
          product={product}
          onAddToCart={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(
      container.querySelector(".card-product-code")
    ).toHaveTextContent("CT-554");

    expect(
      container.querySelector(".card-product-code")
    ).not.toHaveTextContent(product.id);
  });
});
