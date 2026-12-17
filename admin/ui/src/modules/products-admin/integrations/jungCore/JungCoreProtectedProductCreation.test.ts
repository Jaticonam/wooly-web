import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAdminSession, loadBrandAdminConfiguration, resolveAdminCoreUrl } from "@/modules/admin-auth/services/AdminAuthClient";
import { PRODUCT_EDIT_TEST_BRAND } from "../../domain/ProductEditAccess";
import { JungCoreProtectedProductCreation } from "./JungCoreProtectedProductCreation";
vi.mock("@/modules/admin-auth/services/AdminAuthClient", () => ({
  loadAdminSession: vi.fn(), loadBrandAdminConfiguration: vi.fn(), resolveAdminCoreUrl: vi.fn(),
}));
const session = vi.mocked(loadAdminSession);
const config = vi.mocked(loadBrandAdminConfiguration);
const proxy = vi.mocked(resolveAdminCoreUrl);
const input = { brandId: PRODUCT_EDIT_TEST_BRAND, categoryId: "c", code: "001Ab", name: " Ramo   nuevo ", barcode: "001" };
const auth = (role = "ADMIN", brandId = PRODUCT_EDIT_TEST_BRAND) => ({ authenticated: true, accesses: [{ role, brand: { id: brandId, slug: "wooly" } }] }) as Awaited<ReturnType<typeof loadAdminSession>>;
const configuration = { success: true, data: { brandId: PRODUCT_EDIT_TEST_BRAND, categories: [{ id: "c", name: "Flores", status: "ACTIVE" }], defaultPriceList: { id: "list", name: "Lista", currency: "PEN" } } } as Awaited<ReturnType<typeof loadBrandAdminConfiguration>>;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DEV", true);
  vi.stubEnv("VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS", "true");
  vi.stubGlobal("window", { location: { origin: "http://localhost:8000" } });
  session.mockResolvedValue(auth());
  config.mockResolvedValue(configuration);
  proxy.mockImplementation(path => "/jung-core" + path);
  fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ success: true, data: { id: "p", code: "001Ab", name: "Ramo nuevo", barcode: "001", sunatCode: null, status: "DRAFT", category: { id: "c" } } }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("JungCoreProtectedProductCreation", () => {
  it("valida sesión y categoría y envía exclusivamente campos permitidos al proxy", async () => {
    const result = await new JungCoreProtectedProductCreation().create(input);
    expect(result.status).toBe("DRAFT");
    expect(session).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/jung-core/catalog-commercial/brands/" + PRODUCT_EDIT_TEST_BRAND + "/products");
    expect(init.redirect).toBe("error");
    expect(JSON.parse(init.body)).toEqual({ code:"001Ab", barcode:"001", sunatCode:null, name:"Ramo nuevo", categoryId:"c" });
  });
  it("bloquea VIEWER, marca no TEST, sesión ambigua y proxy externo", async () => {
    const service = new JungCoreProtectedProductCreation();
    session.mockResolvedValueOnce(auth("VIEWER"));
    await expect(service.create(input)).rejects.toThrow("ALTA_BLOQUEADA");
    session.mockResolvedValueOnce(auth("ADMIN","other"));
    await expect(service.create(input)).rejects.toThrow("ALTA_BLOQUEADA");
    session.mockResolvedValueOnce({ ...auth(), accesses: [...auth().accesses, ...auth().accesses] });
    await expect(service.create(input)).rejects.toThrow("ALTA_BLOQUEADA");
    proxy.mockReturnValueOnce("https://external.example/admin-auth/me");
    await expect(service.create(input)).rejects.toThrow("ALTA_BLOQUEADA");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("bloquea sin modo protegido y sin categoría activa", async () => {
    const service = new JungCoreProtectedProductCreation();
    vi.stubEnv("VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS", "false");
    await expect(service.create(input)).rejects.toThrow("ALTA_BLOQUEADA");
    vi.stubEnv("VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS", "true");
    config.mockResolvedValueOnce({ ...configuration, data: { ...configuration.data, categories: [] } });
    await expect(service.create(input)).rejects.toThrow("ALTA_BLOQUEADA");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("revalida el rol antes de POST", async () => {
    session.mockResolvedValueOnce(auth()).mockResolvedValueOnce(auth("VIEWER"));
    await expect(new JungCoreProtectedProductCreation().create(input)).rejects.toThrow("ALTA_BLOQUEADA");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
