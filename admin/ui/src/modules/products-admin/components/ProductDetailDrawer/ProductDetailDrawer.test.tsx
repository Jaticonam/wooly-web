import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import ProductDetailDrawer from "./ProductDetailDrawer";
import { useProfileEditor } from "./ProfileEditorCoordinator";
import type { Campaign, Product, ProductMediaAsset } from "@wooly/contracts/types/product";

const product: Product = {
  id: "technical-uuid", code: "CT-553", barcode: "00123", sunatCode: "10101501",
  title: "Ramo Minirosas Premium",
  description: "Ramo decorativo de seis tallos.",
  category: "flores",
  price_1: 5.5,
  price_3: 5,
  price_12: 4.7,
  price_50: null,
  price_100: 4.1,
  stock: 24,
  img: "https://example.com/product.jpg",
  gallery: "https://example.com/gallery.jpg|https://example.com/gallery-03.jpg",
  status: "publicado",
  campaigns: ["novio"],
  badges: ["Novedad"],
};

const campaigns: Campaign[] = [{
  id: "novio", name: "Día del Novio", icon: "heart",
  themeToken: "rose", colorClass: "rose",
  startDate: "2026-09-01", endDate: "2026-09-30",
  priority: 1, publicationStatus: "publicado",
  computedStatus: "activa",
}];

const renderDrawer = (item: Product = product) => render(
  <ProductDetailDrawer product={item} campaigns={campaigns} open onOpenChange={vi.fn()} />,
);

describe("ProductDetailDrawer", () => {
  it("conserva campañas asociadas incluso si faltan sus definiciones y no ofrece edición de campaña", () => {
    renderDrawer({ ...product, campaigns: ["novio", "unknown-id"] });
    fireEvent.click(screen.getByRole("tab", { name: "Comercial" }));
    const panel = screen.getByRole("tabpanel", { name: "Comercial" });
    expect(within(panel).getByText("Día del Novio")).toBeVisible();
    expect(within(panel).getByText("Campaña sin datos: unknown-id")).toBeVisible();
    expect(within(panel).queryByRole("button", { name: /editar campaña/i })).not.toBeInTheDocument();
  });
  it("usa activos canónicos y permite consultar datos sin habilitar mutaciones", () => {
    const primary: ProductMediaAsset = {
      assetId: "asset-1", url: "https://example.com/canonical.jpg", thumbnailUrl: "https://example.com/thumb.jpg",
      altText: "Principal canónica", role: "PRIMARY", position: 1, isPrimary: true,
      origin: "MEDIA_ASSET", temporarySource: null, assetStatus: "ACTIVE",
    };
    const secondary: ProductMediaAsset = { ...primary, assetId: "asset-2", url: "https://example.com/secondary.jpg",
      thumbnailUrl: null, altText: "Secundaria canónica", role: "GALLERY", position: 2, isPrimary: false,
      origin: "TEMPORARY_LINK", temporarySource: "DROPBOX" };
    renderDrawer({ ...product, media: { primary, gallery: [secondary, primary] } });
    const gallery = screen.getByRole("group", { name: "Galería del producto" });
    expect(within(gallery).getByRole("img", { name: "Principal canónica" })).toHaveAttribute("src", primary.url);
    expect(within(gallery).getByRole("button", { name: "Ver imagen 1 (principal)" }).querySelector("img")).toHaveAttribute("src", primary.thumbnailUrl);
    fireEvent.click(screen.getByRole("tab", { name: "Multimedia" }));
    const panel = screen.getByRole("tabpanel", { name: "Multimedia" });
    fireEvent.click(within(panel).getByRole("button", { name: "Ver imagen 2 en pantalla completa" }));
    const viewer = screen.getByRole("dialog", { name: "Visor de imágenes" });
    expect(within(viewer).getByRole("img", { name: "Secundaria canónica" })).toHaveAttribute("src", secondary.url);
    fireEvent.click(within(viewer).getByRole("button", { name: "Cerrar visor" }));
    expect(within(gallery).getByRole("img", { name: "Secundaria canónica" })).toHaveAttribute("src", secondary.url);
    fireEvent.click(within(panel).getByText("Información técnica · imagen 2/2"));
    expect(within(panel).getByText("asset-2")).toBeVisible();
    expect(within(panel).getByText("Enlace temporal · DROPBOX")).toBeVisible();
    for (const action of ["Asociar imagen", "Definir principal", "Cambiar orden", "Desvincular imagen"]) {
      expect(within(panel).queryByRole("button", { name: action, hidden: true })).not.toBeInTheDocument();
    }
  });

  it("abre visor, navega por botones y teclado y vuelve a la selección sin cerrar el perfil", () => {
    const onOpenChange = vi.fn();
    render(<ProductDetailDrawer product={product} campaigns={campaigns} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("tab", { name: "Multimedia" }));
    const trigger = screen.getByRole("button", { name: "Ver imagen 1 principal en pantalla completa" });
    expect(screen.getByText("Información técnica · imagen 1/3").closest("details")).not.toHaveAttribute("open");
    fireEvent.click(trigger);
    const viewer = screen.getByRole("dialog", { name: "Visor de imágenes" });
    expect(within(viewer).getByRole("img", { name: product.title })).toHaveAttribute("src", product.img);
    fireEvent.click(within(viewer).getByRole("button", { name: "Siguiente en visor" }));
    expect(within(viewer).getByRole("img", { name: product.title })).toHaveAttribute("src", "https://example.com/gallery.jpg");
    fireEvent.keyDown(viewer, { key: "ArrowRight" });
    expect(within(viewer).getByRole("img", { name: product.title })).toHaveAttribute("src", "https://example.com/gallery-03.jpg");
    fireEvent.click(within(viewer).getByRole("button", { name: "Cerrar visor" }));
    expect(screen.queryByRole("dialog", { name: "Visor de imágenes" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver imagen 3 en pantalla completa" })).toHaveAttribute("aria-current", "true");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("no declara principal ni recupera imágenes legacy cuando CORE devuelve media vacío", () => {
    renderDrawer({ ...product, media: { primary: null, gallery: [] } });
    expect(screen.getByRole("img", { name: `Imagen no disponible para ${product.title}` })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Multimedia" }));
    expect(screen.getByText("Sin imagen principal.")).toBeVisible();
    expect(screen.queryByRole("group", { name: "Imágenes asociadas" })).not.toBeInTheDocument();
  });

  it("reintenta la URL principal cuando falla solamente la miniatura", () => {
    const primary: ProductMediaAsset = {
      assetId: "a", url: "https://example.com/a.jpg", thumbnailUrl: "https://example.com/thumb-a.jpg",
      altText: "Canónica", role: "PRIMARY", position: 1, isPrimary: true,
      origin: "MEDIA_ASSET", temporarySource: null, assetStatus: "ACTIVE",
    };
    renderDrawer({ ...product, media: { primary, gallery: [] } });
    fireEvent.click(screen.getByRole("tab", { name: "Multimedia" }));
    const image = screen.getByRole("button", { name: "Ver imagen 1 principal en pantalla completa" }).querySelector("img")!;
    fireEvent.error(image);
    expect(image).toHaveAttribute("src", primary.url);
    expect(screen.getByRole("img", { name: "Canónica" })).toBeVisible();
    expect(screen.getByText("Imagen principal registrada.")).toBeVisible();
  });
  it("muestra controles bloqueados con diagnóstico sin montar editores", () => {
    render(<ProductDetailDrawer product={product} campaigns={campaigns} open onOpenChange={vi.fn()}
      editAccess={{ allowed: false, blockers: ["BRAND", "ORIGIN"] }}
      sectionEditors={{ general: <button>Editor autorizado</button>, prices: <button>Guardar precios</button> }} />);
    expect(screen.getByText("Solo lectura", { exact: true })).toBeVisible();
    expect(screen.getByRole("button", { name: "Editar producto" })).toBeDisabled();
    expect(screen.queryByText("Editor autorizado")).not.toBeInTheDocument();
    const diagnostic = screen.getByText(/Diagnóstico de edición · 2 condiciones/);
    fireEvent.click(diagnostic);
    expect(screen.getByText("BRAND")).toBeVisible();
    expect(screen.getByText("ORIGIN")).toBeVisible();
    for (const [tab, action] of [["Precios","Editar precios"],["Inventario","Editar inventario"],["Comercial","Editar merchandising"]]) {
      fireEvent.click(screen.getByRole("tab", { name: tab }));
      expect(screen.getByRole("button", { name: action })).toBeDisabled();
    }
    expect(screen.queryByText("Guardar precios")).not.toBeInTheDocument();
  });

  it("mantiene el editor autorizado y no duplica acciones bloqueadas", () => {
    render(<ProductDetailDrawer product={product} campaigns={campaigns} open onOpenChange={vi.fn()}
      editAccess={{ allowed: true, blockers: [] }}
      sectionEditors={{ general: <button>Editar producto</button> }} />);
    expect(screen.getByText("Edición habilitada en CORE TEST")).toBeVisible();
    expect(screen.getByRole("button", { name: "Editar producto" })).toBeEnabled();
    expect(screen.queryByText(/Diagnóstico de edición/)).not.toBeInTheDocument();
  });
  it("conserva precios de BD de 1 a 100 unidades, sin inventar escalas", () => {
    renderDrawer();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: product.title })).toBeInTheDocument();
    expect(screen.getByText("Disponible · 24", { selector: "strong" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Precios" }));
    expect(screen.getByText("Desde 1 un.")).toBeVisible();
    expect(screen.getByText("Desde 3 un.")).toBeInTheDocument();
    expect(screen.getByText("Desde 12 un.")).toBeInTheDocument();
    expect(screen.getByText("Desde 100 un.")).toBeInTheDocument();
    expect(screen.queryByText("Desde 50 un.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Comercial" }));
    expect(screen.getByText("Día del Novio")).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "General" }));
    expect(screen.getByText(product.description)).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Multimedia" }));
    expect(screen.getByText("Galería registrada.")).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Publicación" }));
    expect(screen.getByText("Sin observaciones comerciales.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /editar/i })).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Precios comerciales del resumen" })).getByText("S/ 4.10")).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Precios" }));
    expect(within(screen.getByRole("tabpanel", { name: "Precios" })).getByText("S/ 4.10")).toBeVisible();
    expect(screen.queryByText("Operaciones")).not.toBeInTheDocument();
  });

  it("ordena código, unitario y oferta, volumen y datos generales sin duplicar inventario", () => {
    renderDrawer({ ...product, price_6: 4.9, price_offer: 4.5 });
    const summary = screen.getByRole("region", { name: "Resumen operativo" });
    const prices = within(summary).getByRole("region", { name: "Precios comerciales del resumen" });
    const general = within(summary).getByRole("region", { name: "Datos generales del resumen" });
    const code = within(summary).getByText("CT-553");
    const unit = within(prices).getByText("1 unidad");
    const offer = within(prices).getByText("Precio oferta");
    const volume = within(prices).getByText("6 unidades");
    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(code, unit)).toBe(true);
    expect(before(unit, offer)).toBe(true);
    expect(before(offer, volume)).toBe(true);
    expect(before(volume, general)).toBe(true);
    expect(within(general).getByText("flores")).toBeVisible();
    expect(within(general).getByText("00123")).toBeVisible();
    expect(within(general).getByText("10101501")).toBeVisible();
    expect(within(general).getByText("Disponible · 24")).toBeVisible();
    const description = within(summary).getByRole("region", { name: "Descripción comercial del resumen" });
    expect(within(description).getByText(product.description)).toBeVisible();
    expect(description.parentElement).toBe(summary);
    expect(before(general, description)).toBe(true);
    expect(within(general).queryByText(product.description)).not.toBeInTheDocument();
    expect(within(summary).getAllByText("Disponible · 24")).toHaveLength(1);
  });

  it("conserva galería y descripción a nivel del resumen, con ampliación reversible", () => {
    renderDrawer();
    const summary = screen.getByRole("region", { name: "Resumen operativo" });
    const gallery = within(summary).getByRole("group", { name: "Galería del producto" });
    const description = within(summary).getByRole("region", { name: "Descripción comercial del resumen" });
    expect(gallery.parentElement).toBe(summary);
    expect(description.parentElement).toBe(summary);
    expect(within(summary).queryByText("Precio oferta")).not.toBeInTheDocument();
    fireEvent.click(within(gallery).getByRole("button", { name: "Ampliar imagen" }));
    expect(summary).toHaveClass("is-expanded");
    expect(within(gallery).getByRole("img", { name: product.title })).toHaveAttribute("src", product.img);
    fireEvent.click(within(gallery).getByRole("button", { name: "Reducir imagen" }));
    expect(summary).not.toHaveClass("is-expanded");
    expect(description).toBeVisible();
  });

  it("presenta oferta por separado, sin reemplazar ni tachar precios de la BD", () => {
    renderDrawer({ ...product, price_offer: 4.5 });
    expect(within(screen.getByRole("region", { name: "Precios comerciales del resumen" })).getByText("Precio oferta")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Precios comerciales del resumen" })).getByText("S/ 4.50")).toBeVisible();
    const rows = [...document.querySelectorAll(".product-detail-drawer__priceRow")];
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.textContent?.replace(/\s/g, " "))).toEqual([
      "Desde 1 un.S/ 5.50", "Desde 3 un.S/ 5.00",
      "Desde 12 un.S/ 4.70", "Desde 100 un.S/ 4.10",
    ]);
    expect(document.querySelector("del")).toBeNull();
  });

  it("muestra las seis escalas y la oferta simultáneamente en el resumen", () => {
    renderDrawer({ ...product, price_6: 4.9, price_50: 4.4, price_offer: 4.5 });
    const summary = screen.getByRole("region", { name: "Precios comerciales del resumen" });
    const cards = [...summary.querySelectorAll(".product-detail-drawer__quickPrice")];
    expect(cards).toHaveLength(7);
    expect(cards.map(card => card.textContent?.replace(/\s/g, " ").trim())).toEqual([
      "1 unidadS/ 5.50", "Precio ofertaS/ 4.50Descuento del 18.2%", "3 unidadesS/ 5.00", "6 unidadesS/ 4.90",
      "12 unidadesS/ 4.70", "50 unidadesS/ 4.40", "100 unidadesS/ 4.10",
    ]);
    expect(cards[0]).toHaveClass("is-unit");
    expect(cards[1]).toHaveClass("is-offer");
    expect(cards[0].parentElement).toBe(cards[1].parentElement);
    expect(cards[2].parentElement).not.toBe(cards[0].parentElement);
    expect(screen.getByText(product.description)).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Precios" }));
    expect(summary).toBeVisible();
    expect(screen.getByText(product.description)).toBeVisible();
  });

  it("omite tramos inválidos y ofertas que no cumplen la política existente", () => {
    renderDrawer({ ...product, price_3: 0, price_12: NaN, price_50: -4, price_100: 4.1, price_offer: 6 });
    const summary = screen.getByRole("region", { name: "Precios comerciales del resumen" });
    expect(summary.querySelectorAll(".product-detail-drawer__quickPrice")).toHaveLength(2);
    expect(within(summary).getByText("1 unidad")).toBeVisible();
    expect(within(summary).getByText("100 unidades")).toBeVisible();
    expect(within(summary).queryByText("Precio oferta")).not.toBeInTheDocument();
  });

  it("no simula precio cuando el catálogo no registra ninguno", () => {
    renderDrawer({ ...product, price_1: 0, price_3: null, price_12: null, price_50: null, price_100: null, price_offer: null });
    const summary = screen.getByRole("region", { name: "Precios comerciales del resumen" });
    expect(within(summary).getByText("Sin precios registrados.")).toBeVisible();
    expect(summary.querySelectorAll(".product-detail-drawer__quickPrice")).toHaveLength(0);
  });

  it("navega imágenes con flechas compactas", () => {
    renderDrawer();
    expect(screen.getByRole("button", { name: "Ver imagen 1 (principal)" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Imagen siguiente" }));
    fireEvent.click(screen.getByRole("button", { name: "Imagen siguiente" }));
    expect(screen.getByRole("img", { name: product.title })).toHaveAttribute("src", "https://example.com/gallery-03.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Imagen anterior" }));
    expect(screen.getByRole("img", { name: product.title })).toHaveAttribute("src", "https://example.com/gallery.jpg");
  });

  it("distingue observaciones del catálogo de la revisión oficial y utiliza el callback existente", () => {
    const onPublish = vi.fn(), onOpenChange = vi.fn();
    render(<ProductDetailDrawer product={{ ...product, status: "borrador" }} campaigns={campaigns} open onOpenChange={onOpenChange} onPublish={onPublish} />);
    fireEvent.click(screen.getByRole("tab", { name: "Publicación" }));
    const panel = screen.getByRole("tabpanel", { name: "Publicación" });
    expect(within(panel).getByText(/No constituyen una aprobación de publicación/)).toBeVisible();
    expect(onPublish).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "Revisar publicación" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onPublish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: product.id }));
  });

  it("no permite revisión cuando no existe callback autorizado o hay revisión en curso", () => {
    const onPublish = vi.fn();
    const draft = { ...product, status: "borrador" };
    const { rerender } = renderDrawer(draft);
    fireEvent.click(screen.getByRole("tab", { name: "Publicación" }));
    expect(screen.getByRole("button", { name: "Revisar publicación" })).toBeDisabled();
    rerender(<ProductDetailDrawer product={draft} campaigns={campaigns} open onOpenChange={vi.fn()} onPublish={onPublish} publishing />);
    expect(screen.getByRole("button", { name: "Revisión en curso…" })).toBeDisabled();
    expect(onPublish).not.toHaveBeenCalled();
  });

  it("no ofrece publicar nuevamente un producto publicado", () => {
    const onPublish = vi.fn();
    render(<ProductDetailDrawer product={product} campaigns={campaigns} open onOpenChange={vi.fn()} onPublish={onPublish} />);
    fireEvent.click(screen.getByRole("tab", { name: "Publicación" }));
    const panel = screen.getByRole("tabpanel", { name: "Publicación" });
    expect(within(panel).getByText(/No se ofrece una segunda publicación/)).toBeVisible();
    expect(within(panel).queryByRole("button", { name: "Revisar publicación" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publicar producto" })).not.toBeInTheDocument();
    expect(onPublish).not.toHaveBeenCalled();
  });

  it("concentra la acción de publicación exclusivamente en su pestaña", () => {
    const onPublish = vi.fn();
    render(<ProductDetailDrawer product={{ ...product, status: "borrador" }} campaigns={campaigns} open onOpenChange={vi.fn()} onPublish={onPublish} />);
    expect(screen.queryByText("Operaciones")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publicar producto", hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Revisar publicación" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Publicación" }));
    const panel = screen.getByRole("tabpanel", { name: "Publicación" });
    const actions = screen.getAllByRole("button", { name: "Revisar publicación" });
    expect(actions).toHaveLength(1);
    expect(panel).toContainElement(actions[0]);
    expect(onPublish).not.toHaveBeenCalled();
    fireEvent.click(actions[0]);
    expect(onPublish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: product.id }));
  });

  it("protege cambios pendientes al cerrar y bloquea revisión de publicación", () => {
    function Draft() { useProfileEditor(true); return <p>Formulario con cambios</p>; }
    const onOpenChange = vi.fn(), onPublish = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      render(<ProductDetailDrawer product={{ ...product, status: "borrador" }} campaigns={campaigns} open onOpenChange={onOpenChange} onPublish={onPublish} sectionEditors={{ general: <Draft /> }} />);
      expect(screen.getByText("1 sección(es) con cambios sin guardar")).toBeVisible();
      fireEvent.click(screen.getByRole("tab", { name: "Publicación" }));
      const review = screen.getByRole("button", { name: "Revisar publicación" });
      expect(review).toBeDisabled();
      fireEvent.click(review);
      expect(onPublish).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
      expect(confirm).toHaveBeenCalledOnce();
      expect(onOpenChange).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(onPublish).not.toHaveBeenCalled();
    } finally { confirm.mockRestore(); }
  });

  it("solicita el cierre desde el botón de Sheet", () => {
    const onOpenChange = vi.fn();
    render(<ProductDetailDrawer product={product} campaigns={campaigns} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("identifica imagen rota y conserva los datos comerciales", () => {
    renderDrawer();
    fireEvent.error(screen.getByRole("img", { name: product.title }));
    fireEvent.click(screen.getByRole("tab", { name: "Multimedia" }));
    expect(screen.getByText("La imagen principal no está disponible.")).toBeVisible();
    expect(screen.getByRole("img", { name: `Imagen no disponible para ${product.title}` })).toBeInTheDocument();
  });

  it("mantiene galería real, miniaturas, ampliación y selección al cambiar de pestaña", () => {
    renderDrawer({ ...product, gallery: product.img + "|" + product.gallery });
    const gallery = screen.getByRole("group", { name: "Galería del producto" });
    const thumbnails = within(gallery).getByRole("group", { name: "Miniaturas de la galería" });
    expect(within(thumbnails).getAllByRole("button")).toHaveLength(3);
    fireEvent.click(within(thumbnails).getByRole("button", { name: "Ver imagen 3" }));
    expect(within(gallery).getByRole("img", { name: product.title })).toHaveAttribute("src", "https://example.com/gallery-03.jpg");
    expect(within(thumbnails).getByRole("button", { name: "Ver imagen 3" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(gallery).getByRole("button", { name: "Ampliar imagen" }));
    expect(within(gallery).getByRole("button", { name: "Reducir imagen" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("tab", { name: "Precios" }));
    expect(gallery).toBeVisible();
    expect(within(gallery).getByRole("img", { name: product.title })).toHaveAttribute("src", "https://example.com/gallery-03.jpg");
  });

  it("conserva el formulario al navegar y permite usar teclado", () => {
    render(<ProductDetailDrawer product={product} campaigns={campaigns} open onOpenChange={vi.fn()}
      sectionEditors={{ general: <input aria-label="Borrador de nombre" defaultValue="Original" />, prices: <p>Editor de precios autorizado</p> }} />);
    const input = screen.getByRole("textbox", { name: "Borrador de nombre" });
    fireEvent.change(input, { target: { value: "Cambio sin guardar" } });
    const general = screen.getByRole("tab", { name: "General" });
    general.focus();
    fireEvent.keyDown(general, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Precios" })).toHaveFocus();
    expect(screen.getByRole("tabpanel", { name: "Precios" })).toBeVisible();
    expect(screen.getByText("Editor de precios autorizado")).toBeVisible();
    expect(input).not.toBeVisible();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Precios" }), { key: "Home" });
    expect(screen.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    expect(input).toBeVisible();
    expect(input).toHaveValue("Cambio sin guardar");
  });

  it("distingue una imagen secundaria fallida de la principal", () => {
    renderDrawer();
    fireEvent.click(screen.getByRole("button", { name: "Imagen siguiente" }));
    fireEvent.error(screen.getByRole("img", { name: product.title }));
    fireEvent.click(screen.getByRole("tab", { name: "Multimedia" }));
    expect(screen.getByText("Imagen principal registrada.")).toBeVisible();
    expect(screen.queryByText("La imagen principal no está disponible.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver imagen 1 (principal)" }));
    expect(screen.getByRole("img", { name: product.title })).toHaveAttribute("src", product.img);
  });

  it("reinicia la sección y la galería al cambiar de producto", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(<ProductDetailDrawer product={product} campaigns={campaigns} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Imagen siguiente" }));
    fireEvent.click(screen.getByRole("tab", { name: "Multimedia" }));
    const next = { ...product, id: "another-product", title: "Otro producto", img: "", gallery: "" };
    rerender(<ProductDetailDrawer product={next} campaigns={campaigns} open onOpenChange={onOpenChange} />);
    expect(screen.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("img", { name: "Imagen no disponible para Otro producto" })).toBeVisible();
    expect(screen.queryByRole("group", { name: "Miniaturas de la galería" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ampliar imagen" })).not.toBeInTheDocument();
  });

  it("no inventa miniaturas, oferta ni precios no registrados", () => {
    renderDrawer({ ...product, gallery: "", price_offer: null, price_3: null, price_12: 0, price_100: null });
    expect(screen.queryByRole("group", { name: "Miniaturas de la galería" })).not.toBeInTheDocument();
    expect(screen.queryByText("Precio oferta")).not.toBeInTheDocument();
    expect(screen.queryByText("Desde 3 un.")).not.toBeInTheDocument();
    expect(screen.queryByText("Desde 12 un.")).not.toBeInTheDocument();
    expect(screen.queryByText("Desde 100 un.")).not.toBeInTheDocument();
  });
});

it("distingue el físico, las reservas y el disponible de un borrador", () => {
  const draft = { ...product, status: "borrador", stock: 193, adminInventory: { onHand: 200, reserved: 7 } };
  renderDrawer(draft);
  expect(screen.getByText("Disponible · 193", { selector: "strong" })).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "Inventario" }));
  const panel = within(screen.getByRole("tabpanel", { name: "Inventario" }));
  expect(panel.getByText("Disponible · 193")).toBeVisible();
  expect(panel.getByText("Existencias físicas: 200 · Reservadas: 7")).toBeVisible();
});

it("opens merchandising corrections in Comercial and restores General on normal entry", () => {
  const props = { product, campaigns, open: true, onOpenChange: vi.fn() };
  const view = render(<ProductDetailDrawer {...props} initialTab="commercial" />);
  expect(screen.getByRole("tabpanel", { name: "Comercial" })).toBeInTheDocument();
  view.rerender(<ProductDetailDrawer {...props} open={false} />);
  view.rerender(<ProductDetailDrawer {...props} />);
  expect(screen.getByRole("tabpanel", { name: "General" })).toBeInTheDocument();
});
