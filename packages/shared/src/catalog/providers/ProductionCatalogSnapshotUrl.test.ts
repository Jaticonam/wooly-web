import { describe, expect, it, vi } from "vitest";
import { woolyApplicationConfig } from "../../config/application";
import type { CatalogProvider } from "./CatalogProvider";
import { createCatalogRuntimeComposition } from "./CatalogRuntimeComposition";
import { resolveProductionCatalogSnapshotUrl } from "./ProductionCatalogSnapshotUrl";

describe("WOOLY-PUBLIC-RECOVERY-01C", () => {
  const snapshotPath = "/jung-core/public/catalog/snapshots/wooly";

  it.each([
    "https://woolyimports.com",
    "https://www.woolyimports.com",
  ])("solicita el snapshot desde el mismo origen %s sin fallback", (origin) => {
    const provider: CatalogProvider = {
      source: "jung-core",
      getCategories: () => [],
      loadCampaigns: async () => [],
      loadCategoryProducts: async () => [],
    };
    const createHttpJungCoreProvider = vi.fn(() => provider);
    const snapshotUrl = resolveProductionCatalogSnapshotUrl(origin);

    expect(snapshotUrl).toBe(origin + snapshotPath);
    expect(new URL(snapshotUrl).origin).toBe(origin);

    const composition = createCatalogRuntimeComposition(
      woolyApplicationConfig,
      "production",
      { jungCoreHttp: { snapshotUrl, allowInsecureHttp: false, fallbackEnabled: false, timeoutMs: 8000 } },
      { createHttpJungCoreProvider },
    );

    expect(createHttpJungCoreProvider).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ snapshotUrl, allowInsecureHttp: false, timeoutMs: 8000 }),
    );
    expect(composition.provider).toBe(provider);
    expect(composition.transport).toBe("jung-core-http");
    expect(composition.fallbackEnabled).toBe(false);
  });

  it("conserva el origen canónico en consumidores sin navegador", () => {
    expect(resolveProductionCatalogSnapshotUrl()).toBe(
      "https://www.woolyimports.com" + snapshotPath,
    );
  });

  it("no permite degradar la conexión a HTTP en producción", () => {
    const snapshotUrl = resolveProductionCatalogSnapshotUrl("http://woolyimports.com");
    expect(() => createCatalogRuntimeComposition(
      woolyApplicationConfig,
      "production",
      { jungCoreHttp: { snapshotUrl, allowInsecureHttp: true } },
    )).toThrow("productionJungCoreHttps");
  });
});
