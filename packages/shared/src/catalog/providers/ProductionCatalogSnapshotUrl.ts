const SNAPSHOT_PATH = "/jung-core/public/catalog/snapshots/wooly";
const HEADLESS_ORIGIN = "https://www.woolyimports.com";

/** El navegador usa su propio origen; los consumidores sin navegador conservan el origen canónico. */
export function resolveProductionCatalogSnapshotUrl(
  browserOrigin?: string,
): string {
  return new URL(SNAPSHOT_PATH, browserOrigin ?? HEADLESS_ORIGIN).href;
}
