import ProductCategoryPlaceholder from "../products-admin/components/ProductCategoryPlaceholder";
import { useState } from "react";
import { ImageOff } from "lucide-react";
import AdminModal from "../admin/components/AdminModal/AdminModal";
import type { ProtectedProduct } from "../products-admin/integrations/JungCoreProtectedProducts";
import { stateOf } from "./offers";

export function belongsToCampaign(product: ProtectedProduct, id: string) {
  return Array.isArray(product.campaigns) && product.campaigns.some(link => link?.campaignId === id);
}

function productImages(item: ProtectedProduct) {
  return [item.media.primary?.url ? item.media.primary : item.image, ...[...item.media.gallery].sort((a,b) => a.position - b.position)]
    .filter(image => !!image?.url);
}

export function OfferThumbnail({ item }: { item: ProtectedProduct }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const url = productImages(item)[0]?.url;
  return url && url !== failedUrl
    ? <img src={url} alt="" loading="lazy" onError={() => setFailedUrl(url)} />
    : <ProductCategoryPlaceholder category={item.category?.name ?? ""} />;
}

export default function OfferProductPreview({ item, campaigns, close }: {
  item: ProtectedProduct; campaigns: string[]; close: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const images = productImages(item);
  const current = images[index];
  const format = (n: number) => (item.pricing.currency === "PEN" ? "S/" : item.pricing.currency ?? "") + " " + n.toFixed(2);
  return <AdminModal open size="compact" title="Vista rápida" onClose={close}>
    <div className="wo wo-quick">
      <div><strong>{item.name}</strong><small>{[item.code, item.category?.name].filter(Boolean).join(" · ")}</small></div>
      <div className="wo-photo">
        {current && !failed ? <img src={current.url} alt={current.altText || item.name} onError={() => setFailed(true)} />
          : <><ImageOff aria-hidden="true" size={28} />Imagen no disponible</>}
      </div>
      {images.length > 1 && <div className="wo-gallery">
        <button disabled={!index} onClick={() => { setIndex(index - 1); setFailed(false); }}>Anterior</button>
        <span aria-live="polite">{index + 1} / {images.length}</span>
        <button disabled={index === images.length - 1} onClick={() => { setIndex(index + 1); setFailed(false); }}>Siguiente</button>
      </div>}
      {item.description && <p>{item.description}</p>}
      {!!campaigns.length && <p><strong>Campañas</strong> · {campaigns.join(", ")}</p>}
      <p>{stateOf(item, Date.now())}{item.offer && " · " + format(item.offer.unitPrice)}</p>
      {!!item.pricing.tiers.length && <table>
        <thead><tr><th>Desde</th><th>Precio regular</th></tr></thead>
        <tbody>{[...item.pricing.tiers].sort((a,b) => a.minimumQuantity - b.minimumQuantity).map(t =>
          <tr key={t.minimumQuantity}><td>{t.minimumQuantity} un.</td><td>{format(t.unitPrice)}</td></tr>)}</tbody>
      </table>}
      <button onClick={close}>Volver a ofertas</button>
    </div>
  </AdminModal>;
}
