import type { Product, ProductMediaAsset } from "@wooly/contracts/types/product";

/** Modelo exclusivamente de presentación. CORE conserva la autoridad de relaciones. */
export interface ProfileMediaItem {
  key: string;
  url: string;
  thumbnailUrl: string | null;
  primary: boolean;
  asset: ProductMediaAsset | null;
}

export function resolveProductProfileMedia(product: Product): ProfileMediaItem[] {
  if (product.media !== undefined) {
    const { primary, gallery } = product.media;
    const ordered = [...gallery].sort((a, b) => a.position - b.position || a.assetId.localeCompare(b.assetId));
    const assets = [...(primary ? [primary] : []), ...ordered];
    const seen = new Set<string>();
    return assets.flatMap(asset => {
      if (seen.has(asset.assetId)) return [];
      seen.add(asset.assetId);
      return [{
        key: asset.assetId,
        url: asset.url.trim(),
        thumbnailUrl: asset.thumbnailUrl?.trim() || null,
        primary: primary?.assetId === asset.assetId,
        asset,
      }];
    });
  }

  // Compatibilidad de lectura únicamente si CORE no entregó el campo canónico.
  const primary = product.img.trim();
  const urls = [...new Set([primary, ...(product.gallery?.split("|") ?? [])].map(url => url.trim()).filter(Boolean))];
  return urls.map(url => ({ key: url, url, thumbnailUrl: null, primary: url === primary, asset: null }));
}
