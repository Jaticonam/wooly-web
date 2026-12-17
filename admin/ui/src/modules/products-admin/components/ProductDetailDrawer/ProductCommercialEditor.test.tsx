import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProductCommercialEditor from "./ProductCommercialEditor";
import { loadAdminProductDetail, loadBrandAdminConfiguration, updateAdminProduct } from "@/modules/admin-auth/services/AdminAuthClient";

vi.mock("@/modules/admin-auth/services/AdminAuthClient", () => ({
  loadAdminProductDetail: vi.fn(), loadBrandAdminConfiguration: vi.fn(), updateAdminProduct: vi.fn(),
}));
vi.mock("./ProductTierPriceEditor", () => ({ default: () => null }));
vi.mock("./ProductInventoryEditor", () => ({ default: () => null }));
vi.mock("./ProductMerchandisingEditor", () => ({ default: () => null }));

const original = {
  id: "product-test", code: "CT-554", name: "Ramo premium", description: "Descripción original",
  category: { id: "flowers", name: "Flores" }, status: "DRAFT", updatedAt: "2026-12-17T00:00:00Z",
};
const response = (data = original) => ({ success: true, data });
const detail = vi.mocked(loadAdminProductDetail);
const config = vi.mocked(loadBrandAdminConfiguration);
const update = vi.mocked(updateAdminProduct);

beforeEach(() => {
  vi.resetAllMocks();
  detail.mockResolvedValue(response());
  config.mockResolvedValue({
    success: true, data: { brandId: "brand-test", categories: [
      { id: "flowers", name: "Flores", status: "ACTIVE" },
      { id: "plush", name: "Peluches", status: "ACTIVE" },
      { id: "inactive", name: "Inactiva", status: "INACTIVE" },
    ] },
  } as unknown as Awaited<ReturnType<typeof loadBrandAdminConfiguration>>);
});

async function openEditor() {
  const onSaved = vi.fn().mockResolvedValue(undefined);
  render(<ProductCommercialEditor identityOnly brandId="brand-test" productId="product-test" onSaved={onSaved} />);
  fireEvent.click(screen.getByRole("button", { name: "Editar producto" }));
  await screen.findByRole("button", { name: "Guardar cambios" });
  return onSaved;
}
const save = () => fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

describe("ProductCommercialEditor / perfil General", () => {
  it("carga datos autorizados, mantiene códigos en lectura y bloquea guardado sin cambios", async () => {
    await openEditor();
    expect(screen.getByLabelText("Nombre comercial")).toHaveValue(original.name);
    expect(screen.getByLabelText("Descripción comercial")).toHaveValue(original.description);
    expect(screen.getByLabelText("Categoría")).toHaveValue("flowers");
    expect(screen.getByText("Código interno: CT-554")).toBeVisible();
    expect(screen.queryByRole("option", { name: "Inactiva" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
    expect(update).not.toHaveBeenCalled();
  });

  it("valida límites de nombre y descripción y normaliza espacios antes de habilitar", async () => {
    await openEditor();
    const name = screen.getByLabelText("Nombre comercial");
    const description = screen.getByLabelText("Descripción comercial");
    fireEvent.change(name, { target: { value: "  Ramo   premium  " } });
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
    fireEvent.change(name, { target: { value: "a" } });
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
    fireEvent.change(name, { target: { value: "Ramo actualizado" } });
    fireEvent.change(description, { target: { value: "x".repeat(4001) } });
    expect(description).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
    fireEvent.change(description, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeEnabled();
    expect(update).not.toHaveBeenCalled();
  });

  it("envía únicamente cambios autorizados y verifica respuesta antes de actualizar el catálogo", async () => {
    const onSaved = await openEditor();
    update.mockResolvedValue({ success: true, data: { ...original, name: "Ramo nuevo", description: null, category: { id: "plush", name: "Peluches" } } });
    fireEvent.change(screen.getByLabelText("Nombre comercial"), { target: { value: "  Ramo   nuevo " } });
    fireEvent.change(screen.getByLabelText("Descripción comercial"), { target: { value: " " } });
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "plush" } });
    save();
    await screen.findByText("Cambios confirmados por JUNG CORE TEST.");
    expect(update).toHaveBeenCalledExactlyOnceWith("brand-test", "product-test", { name: "Ramo nuevo", description: null, categoryId: "plush" });
    expect(detail).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  });

  it("descarta edición sin escritura y vuelve a leer al reabrir", async () => {
    await openEditor();
    fireEvent.change(screen.getByLabelText("Nombre comercial"), { target: { value: "Cambio temporal" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Editar producto" }));
    expect(await screen.findByLabelText("Nombre comercial")).toHaveValue(original.name);
    expect(detail).toHaveBeenCalledTimes(2);
  });

  it("bloquea cambios concurrentes antes de PUT", async () => {
    await openEditor();
    detail.mockResolvedValue(response({ ...original, updatedAt: "2026-12-17T01:00:00Z" }));
    fireEvent.change(screen.getByLabelText("Nombre comercial"), { target: { value: "Otro nombre" } });
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("El producto cambio.");
    expect(update).not.toHaveBeenCalled();
  });

  it("no confirma una escritura con respuesta distinta", async () => {
    const onSaved = await openEditor();
    update.mockResolvedValue(response());
    fireEvent.change(screen.getByLabelText("Nombre comercial"), { target: { value: "Otro nombre" } });
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Resultado no confirmado.");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("rechaza un producto distinto y no habilita la edición", async () => {
    detail.mockResolvedValue(response({ ...original, id: "otro-producto" }));
    render(<ProductCommercialEditor identityOnly brandId="brand-test" productId="product-test" onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Editar producto" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("CORE devolvio otro producto.");
    expect(screen.queryByRole("button", { name: "Guardar cambios" })).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  it("mantiene la categoría histórica cuando no está entre las activas", async () => {
    detail.mockResolvedValue(response({ ...original, category: { id: "inactive", name: "Histórica" } }));
    await openEditor();
    expect(screen.getByLabelText("Categoría")).toHaveValue("inactive");
    expect(screen.getByRole("option", { name: "Histórica" })).toBeInTheDocument();
    update.mockResolvedValue(response({ ...original, name: "Ramo nuevo", category: { id: "inactive", name: "Histórica" } }));
    fireEvent.change(screen.getByLabelText("Nombre comercial"), { target: { value: "Ramo nuevo" } });
    save();
    await screen.findByText("Cambios confirmados por JUNG CORE TEST.");
    expect(update).toHaveBeenCalledExactlyOnceWith("brand-test", "product-test", { name: "Ramo nuevo" });
  });
});
