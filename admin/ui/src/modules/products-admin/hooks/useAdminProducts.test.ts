import { createElement, type ReactNode } from "react";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, it, expect, vi } from "vitest";
import { loadAdminSession, loadBrandAdminConfiguration } from "@/modules/admin-auth/services/AdminAuthClient";
import { loadProtectedBrandProducts } from "../integrations/JungCoreProtectedProducts";
import { useAdminProducts, PRODUCT_ADMIN_AUTO_REFRESH_MS, resolveProtectedProductMode } from "./useAdminProducts";

vi.mock("@/modules/admin-auth/services/AdminAuthClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/admin-auth/services/AdminAuthClient")>()),
  loadAdminSession: vi.fn(),
  loadBrandAdminConfiguration: vi.fn(),
}));
vi.mock("../integrations/JungCoreProtectedProducts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../integrations/JungCoreProtectedProducts")>()),
  loadProtectedBrandProducts: vi.fn(),
}));
const configuration: Awaited<ReturnType<typeof loadBrandAdminConfiguration>> = {
  success: true, message: "OK",
  data: { brandId: "b", publicationPolicy: {}, publicationPolicySource: "test",
    defaultPriceList: null, inventoryLocations: [], campaigns: [], badgeDefinitions: [],
    categories: [{ id: "c", code: "F", slug: "flores", name: "Flores", description: null,
      priority: 0, status: "ACTIVE", ogMediaAssetId: null, ogMediaAsset: null }] },
};
const session: Awaited<ReturnType<typeof loadAdminSession>> = {
  authenticated: true, user: { id: "u", displayName: "Test" },
  accesses: [{ role: "ADMIN", brand: { id: "b", code: "W", name: "Wooly", slug: "wooly" } }],
  session: { expiresAt: "2099-01-01T00:00:00Z" },
};
function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  return { queryClient, wrapper };
}
afterEach(() => vi.resetAllMocks());
it("uses authenticated CORE sources, reloads both queries in parallel and configures controlled refresh", async () => {
  vi.mocked(loadAdminSession).mockResolvedValue(session);
  vi.mocked(loadBrandAdminConfiguration).mockResolvedValue(configuration);
  vi.mocked(loadProtectedBrandProducts).mockResolvedValue([]);
  const { queryClient, wrapper } = setup();
  const { result, unmount } = renderHook(() => useAdminProducts("b"), { wrapper });
  await waitFor(() => expect(result.current.categories).toEqual([{ id: "flores", name: "Flores" }]));
  expect(loadAdminSession).toHaveBeenCalledOnce();
  expect(loadProtectedBrandProducts).toHaveBeenCalledExactlyOnceWith("b");
  expect(loadBrandAdminConfiguration).toHaveBeenCalledExactlyOnceWith("b");
  expect(PRODUCT_ADMIN_AUTO_REFRESH_MS).toBe(300000);
  for (const query of queryClient.getQueryCache().getAll()) expect(query.options).toMatchObject({
    refetchInterval: 300000, refetchIntervalInBackground: false, refetchOnWindowFocus: true,
  });
  let finishProducts!: (value: []) => void;
  let finishConfiguration!: (value: typeof configuration) => void;
  vi.mocked(loadProtectedBrandProducts).mockImplementationOnce(() => new Promise(resolve => { finishProducts = resolve; }));
  vi.mocked(loadBrandAdminConfiguration).mockImplementationOnce(() => new Promise(resolve => { finishConfiguration = resolve; }));
  let done = false;
  let pending!: Promise<void>;
  act(() => { pending = result.current.reload().then(() => { done = true; }); });
  await waitFor(() => {
    expect(loadProtectedBrandProducts).toHaveBeenCalledTimes(2);
    expect(loadBrandAdminConfiguration).toHaveBeenCalledTimes(2);
  });
  await act(async () => { finishProducts([]); await Promise.resolve(); });
  expect(done).toBe(false);
  await act(async () => { finishConfiguration(configuration); await pending; });
  expect(done).toBe(true);
  unmount(); queryClient.clear();
});
it("blocks requests for an absent brand, including manual reload", async () => {
  const { queryClient, wrapper } = setup();
  const { result, unmount } = renderHook(() => useAdminProducts(), { wrapper });
  await act(async () => { await result.current.reload(); });
  expect(loadAdminSession).not.toHaveBeenCalled();
  expect(loadProtectedBrandProducts).not.toHaveBeenCalled();
  expect(result.current.isFullCatalogLoaded).toBe(false);
  unmount(); queryClient.clear();
});
it("denies cross-brand access before commercial queries", async () => {
  vi.mocked(loadAdminSession).mockResolvedValue(session);
  const { queryClient, wrapper } = setup();
  const { result, unmount } = renderHook(() => useAdminProducts("other"), { wrapper });
  await waitFor(() => expect(result.current.error).toMatchObject({ status: 403 }));
  expect(loadProtectedBrandProducts).not.toHaveBeenCalled();
  expect(loadBrandAdminConfiguration).not.toHaveBeenCalled();
  expect(result.current.data).toEqual([]);
  unmount(); queryClient.clear();
});
it("produccion exige proveedor protegido sin depender de variables locales", () => {
  expect(resolveProtectedProductMode(true, undefined)).toBe(true);
  expect(resolveProtectedProductMode(true, "false")).toBe(true);
  expect(resolveProtectedProductMode(true, "true")).toBe(true);
  expect(resolveProtectedProductMode(false, undefined)).toBe(false);
  expect(resolveProtectedProductMode(false, "true")).toBe(true);
});

it("propaga el fallo de recarga manual sin simular una lectura exitosa", async () => {
  vi.mocked(loadAdminSession).mockResolvedValue(session);
  vi.mocked(loadBrandAdminConfiguration).mockResolvedValue(configuration);
  vi.mocked(loadProtectedBrandProducts).mockResolvedValue([]);
  const { queryClient, wrapper } = setup();
  const { result, unmount } = renderHook(() => useAdminProducts("b"), { wrapper });
  await waitFor(() => expect(result.current.isFullCatalogLoaded).toBe(true));
  const lastSuccess = result.current.lastSuccessfulAt;
  expect(lastSuccess).toBeGreaterThan(0);
  vi.mocked(loadProtectedBrandProducts).mockRejectedValueOnce(new Error("CORE offline"));
  await act(async () => { await expect(result.current.reload()).rejects.toThrow("CORE offline"); });
  await waitFor(() => expect(result.current.isFullCatalogLoaded).toBe(false));
  expect(result.current.data).toEqual([]);
  expect(result.current.error).toMatchObject({ message: "CORE offline" });
  expect(result.current.lastSuccessfulAt).toBe(lastSuccess);
  unmount(); queryClient.clear();
});

it("entrega snapshot de lectura nueva y no reutiliza catálogo previo ante error", async () => {
  vi.mocked(loadAdminSession).mockResolvedValue(session);
  vi.mocked(loadBrandAdminConfiguration).mockResolvedValue(configuration);
  vi.mocked(loadProtectedBrandProducts).mockResolvedValue([]);
  const {queryClient,wrapper}=setup();
  const {result,unmount}=renderHook(()=>useAdminProducts("b"),{wrapper});
  await waitFor(()=>expect(result.current.isFullCatalogLoaded).toBe(true));
  await act(async()=>{expect(await result.current.reloadSnapshot!()).toEqual([]);});
  expect(loadProtectedBrandProducts).toHaveBeenCalledTimes(2);
  vi.mocked(loadProtectedBrandProducts).mockRejectedValueOnce(new Error("CORE offline"));
  await act(async()=>{await expect(result.current.reloadSnapshot!()).rejects.toThrow("CORE offline");});
  unmount();queryClient.clear();
});
