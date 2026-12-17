import { describe, expect, it } from "vitest";
import type { Product, ProductMediaAsset } from "@wooly/contracts/types/product";
import { resolveProductProfileMedia } from "./ProductProfileMedia";

const asset = (assetId: string, position: number, isPrimary = false): ProductMediaAsset => ({
  assetId, position, isPrimary, url: "https://example.com/" + assetId + ".jpg",
  thumbnailUrl: null, altText: "", role: isPrimary ? "PRIMARY" : "GALLERY",
  origin: "MEDIA_ASSET", temporarySource: null, assetStatus: "ACTIVE",
});
const product: Product = { id: "p", title: "Producto", description: "", category: "flores", price_1: 1, img: "/legacy.jpg", gallery: "/legacy.jpg|/extra.jpg" };

describe("ProductProfileMedia", () => {
  it("prioriza contrato canónico, deduplica identidad y ordena sin modificar el original", () => {
    const primary = asset("p", 9, true);
    const gallery = [asset("b", 3), asset("a", 1), primary];
    const items = resolveProductProfileMedia({ ...product, media: { primary, gallery } });
    expect(items.map(i => i.key)).toEqual(["p", "a", "b"]);
    expect(items.map(i => i.primary)).toEqual([true, false, false]);
    expect(gallery.map(i => i.assetId)).toEqual(["b", "a", "p"]);
  });
  it("no rescata enlaces legacy si el contrato canónico está vacío", () => {
    expect(resolveProductProfileMedia({ ...product, media: { primary: null, gallery: [] } })).toEqual([]);
  });
  it("no infiere principal a partir de posición o bandera contradictoria", () => {
    const [item] = resolveProductProfileMedia({ ...product, media: { primary: null, gallery: [asset("g", 1, true)] } });
    expect(item.primary).toBe(false);
  });
  it("mantiene activos distintos aunque compartan URL", () => {
    const a = asset("a", 1), b = { ...asset("b", 2), url: a.url };
    expect(resolveProductProfileMedia({ ...product, media: { primary: a, gallery: [b] } }).map(i => i.key)).toEqual(["a", "b"]);
  });
  it("conserva fallback legacy sin duplicar URL ni inventar metadatos", () => {
    expect(resolveProductProfileMedia(product)).toEqual([
      { key: "/legacy.jpg", url: "/legacy.jpg", thumbnailUrl: null, primary: true, asset: null },
      { key: "/extra.jpg", url: "/extra.jpg", thumbnailUrl: null, primary: false, asset: null },
    ]);
  });
});
