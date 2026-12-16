import {
  describe,
  expect,
  it,
} from "vitest";

import type {
  Product,
} from "@wooly/contracts/types/product";

import {
  EMPTY_PRODUCT_ADMIN_FILTERS,
  filterAdminProducts,
} from "./ProductAdminFilters";

const products: Product[] = [
  {
    id: "FL-001",
    title: "Ramo corazón",
    description: "Flores rojas",
    category: "flores",
    price_1: 10,
    stock: 12,
    img: "/flor.jpg",
    status: "PUBLICADO",
    campaigns: ["san-valentin"],
  },
  {
    id: "CJ-002",
    title: "Caja premium",
    description: "Caja rígida",
    category: "cajas",
    price_1: 5,
    stock: 3,
    img: "/caja.jpg",
    status: "publicado",
    campaigns: ["dia-novia"],
  },
  {
    id: "PL-003",
    title: "Peluche oso",
    description: "Preventa",
    category: "peluches",
    price_1: 20,
    stock: 0,
    img: "/oso.jpg",
    status: "preventa",
  },
];

describe("ProductAdminFilters", () => {
  it("busca sin depender de tildes ni mayúsculas", () => {
    expect(filterAdminProducts(products, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS,
      search: "CORAZON",
    }).map((product) => product.id)).toEqual(["FL-001"]);
  });

  it("combina categoría, campaña, stock y estado", () => {
    expect(filterAdminProducts(products, {
      search: "",
      categoryId: "cajas",
      campaignId: "dia-novia",
      stock: "low",
      status: "publicado",
    }).map((product) => product.id)).toEqual(["CJ-002"]);
  });

  it("consume el estado normalizado por la política comercial", () => {
    expect(filterAdminProducts(products, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS,
      status: "publicado",
    }).map((product) => product.id)).toEqual(["FL-001", "CJ-002"]);
  });

  // LAB-02B.2 - SEARCH PRO V1

  it("encuentra palabras sin depender de su orden", () => {
    const result = filterAdminProducts(products, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS,
      search: "rojas ramo",
    });

    expect(result.map((product) => product.id)).toEqual(["FL-001"]);
  });

  it("prioriza el codigo comercial exacto sobre coincidencias parciales", () => {
    const catalog: Product[] = [
      { ...products[1], id: "PARCIAL", code: "TC-6320" },
      { ...products[0], id: "EXACTO", code: "TC-632" },
    ];

    const result = filterAdminProducts(catalog, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS,
      search: "TC-632",
    });

    expect(result.map((product) => product.id)).toEqual([
      "EXACTO",
      "PARCIAL",
    ]);
  });

  it("permite buscar por codigo de barras", () => {
    const catalog: Product[] = [
      { ...products[0], barcode: "7751234567890" },
      products[1],
    ];

    const result = filterAdminProducts(catalog, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS,
      search: "7751234567890",
    });

    expect(result.map((product) => product.id)).toEqual(["FL-001"]);
  });

  it("mantiene los filtros combinados con busqueda por palabras", () => {
    const result = filterAdminProducts(products, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS,
      search: "premium caja",
      categoryId: "cajas",
      campaignId: "dia-novia",
      stock: "low",
      status: "publicado",
    });

    expect(result.map((product) => product.id)).toEqual(["CJ-002"]);
  });

  it("conserva el orden original sin busqueda", () => {
    const result = filterAdminProducts(
      products,
      EMPTY_PRODUCT_ADMIN_FILTERS,
    );

    expect(result.map((product) => product.id)).toEqual([
      "FL-001",
      "CJ-002",
      "PL-003",
    ]);
  });
});

describe("WPM-01B.1 — búsqueda de metadatos comerciales", () => {
  const catalog: Product[] = [
    { ...products[0], code: "ROJ-001", badges: ["NUEVO"], sku: "LEGACY-1" },
    { ...products[1], code: "CJ-002", badges: ["OFERTA"] },
    products[2],
  ];
  const metadata = {
    categories: [{ id: "flores", name: "Arreglos florales" }],
    campaigns: [
      { id: "san-valentin", name: "Día del amor", code: "VAL-26", slug: "san-valentin" },
      { id: "dia-novia", name: "Día de la novia" },
      { id: "sin-relacion", name: "Campaña exclusiva" },
    ],
    badges: [
      { code: "NUEVO", label: "Recién llegado" },
      { code: "OFERTA", label: "Precio especial" },
      { code: "NO_ASOCIADO", label: "Edición limitada" },
    ],
  };
  const search = (query: string) => filterAdminProducts(catalog,
    { ...EMPTY_PRODUCT_ADMIN_FILTERS, search: query }, metadata).map(product => product.id);

  it.each([
    ["arreglos florales", ["FL-001"]],
    ["flores", ["FL-001"]],
    ["amor dia", ["FL-001"]],
    ["VAL-26", ["FL-001"]],
    ["san-valentin", ["FL-001"]],
    ["recien llegado", ["FL-001"]],
    ["NUEVO", ["FL-001"]],
    ["especial caja", ["CJ-002"]],
    ["rojas recien amor", ["FL-001"]],
    ["LEGACY-1", ["FL-001"]],
    ["campaña exclusiva", []],
    ["edicion limitada", []],
  ] as const)("busca %s solo en asociaciones reales", (query, ids) => {
    expect(search(query)).toEqual(ids);
  });

  it("permite buscar códigos de etiquetas y campañas sin metadatos auxiliares", () => {
    expect(filterAdminProducts(catalog, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS, search: "NUEVO san-valentin",
    }).map(product => product.id)).toEqual(["FL-001"]);
  });

  it("preserva los filtros combinados con la búsqueda ampliada", () => {
    expect(filterAdminProducts(catalog, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS, search: "recien", categoryId: "cajas",
    }, metadata)).toEqual([]);
  });

  it("mantiene prioridad del código exacto sobre metadatos y orden original sin búsqueda", () => {
    const sameText: Product[] = [
      { ...catalog[1], badges: ["ROJ-001"] }, catalog[0],
    ];
    expect(filterAdminProducts(sameText, {
      ...EMPTY_PRODUCT_ADMIN_FILTERS, search: "ROJ-001",
    }, metadata).map(product => product.id)).toEqual(["FL-001", "CJ-002"]);
    expect(filterAdminProducts(sameText, EMPTY_PRODUCT_ADMIN_FILTERS, metadata)).toEqual(sameText);
  });
});
