import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAdminSession, loadBrandAdminConfiguration, resolveAdminCoreUrl, loadAdminBrandProductsEnvelope } from "@/modules/admin-auth/services/AdminAuthClient";
import { PRODUCT_EDIT_TEST_BRAND } from "../../domain/ProductEditAccess";
import { JungCoreProtectedProductCreation } from "./JungCoreProtectedProductCreation";
vi.mock("@/modules/admin-auth/services/AdminAuthClient", () => ({
  loadAdminSession: vi.fn(), loadBrandAdminConfiguration: vi.fn(), resolveAdminCoreUrl: vi.fn(), loadAdminBrandProductsEnvelope: vi.fn(),
}));
const session = vi.mocked(loadAdminSession);
const config = vi.mocked(loadBrandAdminConfiguration);
const proxy = vi.mocked(resolveAdminCoreUrl);
const input = { brandId: PRODUCT_EDIT_TEST_BRAND, categoryId: "c", code: "001Ab", name: " Ramo   nuevo ", barcode: "001" };
const auth = (role = "ADMIN", brandId = PRODUCT_EDIT_TEST_BRAND): Awaited<ReturnType<typeof loadAdminSession>> => ({
  authenticated: true,
  user: { id: "test", displayName: "Admin Test" },
  session: { expiresAt: "2099-01-01T00:00:00Z" },
  accesses: [{ role, brand: { id: brandId, slug: "wooly", code: "WOOLY", name: "Wooly" } }],
});
const configuration: Awaited<ReturnType<typeof loadBrandAdminConfiguration>> = {
  success: true, message: "OK",
  data: {
    brandId: PRODUCT_EDIT_TEST_BRAND, publicationPolicy: {}, publicationPolicySource: "TEST",
    inventoryLocations: [], campaigns: [], badgeDefinitions: [],
    categories: [{ id: "c", name: "Flores", code: "F", slug: "flores", status: "ACTIVE",
      description: null, priority: 1, ogMediaAssetId: null, ogMediaAsset: null }],
    defaultPriceList: { id: "list", name: "Lista", currency: "PEN" },
  },
};
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DEV", true);
  vi.stubEnv("VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS", "true");
  const values = new Map<string,string>();
  const localStorage = { getItem: (key:string) => values.get(key) ?? null, setItem: (key:string,value:string) => values.set(key,value), removeItem: (key:string) => values.delete(key) };
  vi.stubGlobal("window", { location: { origin: "http://localhost:8000" }, localStorage });
  vi.mocked(loadAdminBrandProductsEnvelope).mockResolvedValue({success:true,data:[]});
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

describe("Preflight y conciliación de identidad", () => {
  const row = {id:"existing",code:"001Ab",barcode:"001",name:"Existente",status:"ARCHIVED"};
  it("bloquea código y barcode duplicados incluidos archivados, sin POST", async () => {
    vi.mocked(loadAdminBrandProductsEnvelope).mockResolvedValue({success:true,data:[row]});
    const service=new JungCoreProtectedProductCreation();
    expect((await service.checkIdentity(input)).matches).toEqual([{...row,matchedBy:["code","barcode"]}]);
    await expect(service.create(input)).rejects.toThrow("existente en WOOLY TEST");
    await expect(service.create({...input,code:"otro"})).rejects.toThrow("existente en WOOLY TEST");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("falla cerrado si la lectura no incluye identidad completa", async () => {
    vi.mocked(loadAdminBrandProductsEnvelope).mockResolvedValue({success:true,data:[{...row,barcode:undefined}]});
    await expect(new JungCoreProtectedProductCreation().create(input)).rejects.toThrow("ALTA_BLOQUEADA");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("persiste intento incierto, exige coincidencia y nunca reenvía automáticamente", async () => {
    fetchMock.mockRejectedValueOnce(new Error("TIMEOUT"));
    await expect(new JungCoreProtectedProductCreation().create(input)).rejects.toThrow("TIMEOUT");
    const service=new JungCoreProtectedProductCreation();
    const recovery=await service.recoverPending(input.brandId);
    expect(recovery?.pending?.code).toBe(input.code);
    expect(recovery?.matches).toEqual([]);
    await expect(service.create(input)).rejects.toThrow("pendiente");
    await expect(service.acknowledgePending(input.brandId,recovery!.pending!.attemptId)).rejects.toThrow("no conciliada");
    vi.mocked(loadAdminBrandProductsEnvelope).mockResolvedValue({success:true,data:[row]});
    await service.acknowledgePending(input.brandId,recovery!.pending!.attemptId);
    expect(await service.recoverPending(input.brandId)).toBeNull();
    await expect(service.create(input)).rejects.toThrow("existente");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("libera un rechazo explícito 409 sin afirmar disponibilidad global", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}",{status:409}));
    const service=new JungCoreProtectedProductCreation();
    await expect(service.create(input)).rejects.toThrow("conflicto global");
    expect(await service.recoverPending(input.brandId)).toBeNull();
  });
});
