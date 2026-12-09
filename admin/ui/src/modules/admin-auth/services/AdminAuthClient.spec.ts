import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadAdminSession,
  loginAdmin,
  resolveAdminCoreUrl,
  updateAdminCategory,
} from "./AdminAuthClient";

describe("AdminAuthClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("construye rutas sobre el proxy de JUNG CORE", () => {
    expect(resolveAdminCoreUrl("/admin-auth/me", "/jung-core")).toBe("/jung-core/admin-auth/me");
  });

  it("usa credentials include y no envía llaves internas al consultar sesión", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,

      json: async () => ({
        authenticated: true,

        user: {
          id: "admin-1",

          displayName: "Admin Test",
        },

        accesses: [],

        session: {
          expiresAt: new Date().toISOString(),
        },
      }),
    });

    vi.stubGlobal("fetch", fetchMock);

    await loadAdminSession();

    expect(fetchMock).toHaveBeenCalledWith(
      "/jung-core/admin-auth/me",
      expect.objectContaining({
        method: "GET",

        credentials: "include",
      }),
    );

    const request = fetchMock.mock.calls[0]?.[1];

    expect(request.headers["x-jung-core-read-key"]).toBeUndefined();

    expect(request.headers["x-jung-core-write-key"]).toBeUndefined();
  });

  it("envía DNI y password solo en el body del login", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,

      json: async () => ({
        authenticated: true,

        user: {
          id: "admin-1",

          displayName: "Admin Test",
        },

        accesses: [],

        session: {
          expiresAt: new Date().toISOString(),
        },
      }),
    });

    vi.stubGlobal("fetch", fetchMock);

    await loginAdmin({
      documentNumber: "12345678",

      password: "password-test",
    });

    const [url, request] = fetchMock.mock.calls[0];

    expect(url).toBe("/jung-core/admin-auth/login");

    expect(request.credentials).toBe("include");

    expect(JSON.parse(request.body)).toEqual({
      documentType: "DNI",

      documentNumber: "12345678",

      password: "password-test",
    });
  });

  it("usa PUT con sesión HttpOnly y sin machine keys al editar categoría", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,

      json: async () => ({
        success: true,

        message: "Category updated",

        data: {},
      }),
    });

    vi.stubGlobal("fetch", fetchMock);

    await updateAdminCategory("brand wooly", "category/1", {
      name: "Peluches",

      icon: "🧸",

      accentColor: "#E94F8A",

      ogMediaRef: "flores-amarillas.jpg",
    });

    const [url, request] = fetchMock.mock.calls[0];

    expect(url).toBe("/jung-core/catalog-commercial/brands/brand%20wooly/categories/category%2F1");

    expect(request.method).toBe("PUT");

    expect(request.credentials).toBe("include");

    expect(request.headers["x-jung-core-read-key"]).toBeUndefined();

    expect(request.headers["x-jung-core-write-key"]).toBeUndefined();

    expect(JSON.parse(request.body)).toEqual({
      name: "Peluches",

      icon: "🧸",

      accentColor: "#E94F8A",

      ogMediaRef: "flores-amarillas.jpg",
    });
  });
});

import * as attributeClient from "./AdminAuthClient";
describe("Human category attribute HTTP commands", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("preserves exact routes and session, with human CREATE bodies and no machine keys or DELETE", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [] }) });
    vi.stubGlobal("fetch", fetchMock);
    const fields = {
      label: "Tamaño",
      type: "SELECT" as const,
      role: "SIZE" as const,
      required: false,
      multiple: false,
      allowCustomValue: false,
      config: {},
    };
    await attributeClient.loadAdminCategoryAttributes("b/a", "c/a");
    await attributeClient.createAdminCategoryAttribute("b/a", "c/a", fields);
    await attributeClient.updateAdminCategoryAttribute("b/a", "c/a", "d/a", {
      label: "Medida",
      status: "INACTIVE",
    });
    await attributeClient.createAdminCategoryAttributeOption("b/a", "c/a", "d/a", {
      label: "25 cm",
      amount: "25",
      unitCode: "cm",
    });
    const base = "/jung-core/catalog-commercial/brands/b%2Fa/categories/c%2Fa/attributes";
    expect(fetchMock.mock.calls.map(([url, request]) => [url, request.method])).toEqual([
      [base, "GET"],
      [base, "POST"],
      [base + "/d%2Fa", "PUT"],
      [base + "/d%2Fa/options", "POST"],
    ]);
    for (const [, request] of fetchMock.mock.calls) {
      expect(request.credentials).toBe("include");
      expect(request.cache).toBe("no-store");
      expect(Object.keys(request.headers).sort()).toEqual(
        request.body ? ["Accept", "Content-Type"] : ["Accept"],
      );
    }
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(fields);
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({
      label: "25 cm",
      amount: "25",
      unitCode: "cm",
    });
  });
  it("preserves the CORE error message and status with an HTTP fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          json: async () => ({ message: "El nombre ya está registrado." }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 503,
          json: async () => {
            throw new Error("HTML");
          },
        }),
    );
    await expect(
      attributeClient.createAdminCategoryAttributeOption("b", "c", "d", { label: "Blanco" }),
    ).rejects.toMatchObject({ message: "El nombre ya está registrado.", status: 400 });
    await expect(attributeClient.loadAdminCategoryAttributes("b", "c")).rejects.toMatchObject({
      message: "JUNG CORE respondió HTTP 503",
      status: 503,
    });
  });
});

it("publishes one encoded canonical product using only the human session", async () => {
  const { publishAdminProduct } = await import("./AdminAuthClient");
  const fetchMock = vi
    .fn()
    .mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        message: "OK",
        data: { id: "p/1", status: "PUBLISHED" },
      }),
    });
  vi.stubGlobal("fetch", fetchMock);
  try {
    await expect(publishAdminProduct("b/1", "p/1")).resolves.toMatchObject({
      success: true,
      data: { id: "p/1" },
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/catalog-commercial/brands/b%2F1/products/p%2F1/publish");
    expect(init).toMatchObject({ method: "POST", credentials: "include" });
    expect(init.body).toBeUndefined();
    expect(Object.keys(init.headers)).toEqual(["Accept"]);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("Consolidated commercial read", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });
  it("uses typed HTTP errors and the same-origin proxy without machine keys", async () => {
    const mock = vi.fn().mockResolvedValue({ ok: false, status: 403,
      json: async () => ({ message: "Forbidden", reasons: ["BRAND"] }) });
    vi.stubGlobal("fetch", mock);
    await expect(attributeClient.loadAdminBrandProductsEnvelope("b/1"))
      .rejects.toMatchObject({ status: 403, reasons: ["BRAND"] });
    expect(mock).toHaveBeenCalledWith("/jung-core/catalog-commercial/brands/b%2F1/products",
      expect.objectContaining({ method: "GET", credentials: "include", cache: "no-store",
        redirect: "error", headers: { Accept: "application/json" } }));
  });
  it("rejects an external administrative base before fetch", async () => {
    vi.stubEnv("VITE_JUNG_CORE_ADMIN_BASE_URL", "https://example.invalid");
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    await expect(attributeClient.loadAdminBrandProductsEnvelope("b")).rejects.toMatchObject({ status: 403 });
    expect(mock).not.toHaveBeenCalled();
  });
  it("aborts an unresponsive commercial read at ten seconds", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      })));
    const result = attributeClient.loadAdminBrandProductsEnvelope("b");
    const assertion = expect(result).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
  });
});

describe("Commercial Sheets authenticated commands", () => {
  const brandId = "9c9db775-ad35-4f39-959c-d9c5ce9a123a";
  const workbook = "official-workbook-fixture";
  const session = { authenticated: true, user: { id: "user", displayName: "Test" },
    accesses: [{ role: "ADMIN", brand: { id: brandId, slug: "wooly" } }],
    session: { expiresAt: "2099-01-01T00:00:00Z" } };
  const target = { brandId, workbook, userId: "user", expiresAt: session.session.expiresAt, role: "ADMIN" };
  function mockSession(value: unknown = session) {
    vi.stubGlobal("location", new URL("http://localhost:8000/admin/"));
    vi.stubEnv("VITE_JUNG_CORE_SHEETS_WORKBOOK_ID", workbook);
    const mock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => value })
      .mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", mock);
    return mock;
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it.each([
    [{ kind: "transfer-preview" }, "commercial-transfer/preview", { sheetName: "*" }],
    [{ kind: "transfer-apply", changeSetId: "reserved" }, "commercial-transfer/apply", { sheetName: "*", changeSetId: "reserved" }],
    [{ kind: "export-preview" }, "commercial-export/preview", {}],
    [{ kind: "export-apply", fingerprint: "plan" }, "commercial-export/apply", { fingerprint: "plan" }],
  ] as const)("uses only the exact authenticated command %j", async (command, suffix, body) => {
    const mock = mockSession();
    await attributeClient.requestCommercialSheets(target, command);
    expect(mock).toHaveBeenCalledTimes(2);
    expect(mock).toHaveBeenLastCalledWith(
      `/jung-core/catalog-bulk/brands/${brandId}/google-sheets/${workbook}/temporary-master/${suffix}`,
      expect.objectContaining({ method: "POST", credentials: "include", cache: "no-store",
        redirect: "error", headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(body) }));
  });
  it("blocks a different workbook before any fetch", async () => {
    const mock = mockSession();
    await expect(attributeClient.requestCommercialSheets({ ...target, workbook: "different-workbook" }, { kind: "export-preview" }))
      .rejects.toMatchObject({ status: 403 });
    expect(mock).not.toHaveBeenCalled();
  });
  it("blocks a changed user before POST", async () => {
    const mock = mockSession({ ...session, user: { id: "other" } });
    await expect(attributeClient.requestCommercialSheets(target, { kind: "transfer-apply", changeSetId: "reserved" }))
      .rejects.toMatchObject({ status: 403 });
    expect(mock).toHaveBeenCalledTimes(1);
  });
  it("blocks a reader before POST", async () => {
    const mock = mockSession({ ...session, accesses: [{ ...session.accesses[0], role: "READER" }] });
    await expect(attributeClient.requestCommercialSheets(target, { kind: "export-preview" }))
      .rejects.toMatchObject({ status: 403 });
    expect(mock).toHaveBeenCalledTimes(1);
  });
});
