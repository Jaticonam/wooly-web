import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProductMerchandisingEditor from "./ProductMerchandisingEditor";
import { loadAdminProductDetail, loadBrandAdminConfiguration, updateAdminProductMerchandising } from "@/modules/admin-auth/services/AdminAuthClient";

vi.mock("@/modules/admin-auth/services/AdminAuthClient", () => ({
  loadAdminProductDetail: vi.fn(), loadBrandAdminConfiguration: vi.fn(), updateAdminProductMerchandising: vi.fn(),
}));
const detail = vi.mocked(loadAdminProductDetail);
const config = vi.mocked(loadBrandAdminConfiguration);
const update = vi.mocked(updateAdminProductMerchandising);
const data = (priority = 3, codes = ["old"]) => ({ success: true, data: { id: "p", merchandising: { priority, badges: codes.map(code => ({ code })) } } });
beforeEach(() => {
  vi.resetAllMocks();
  detail.mockResolvedValue(data());
  config.mockResolvedValue({ success: true, data: { brandId: "b", badgeDefinitions: [
    { code: "NEW", label: "Novedad", status: "ACTIVE" }, { code: "inactive", label: "Inactiva", status: "INACTIVE" },
  ] } } as unknown as Awaited<ReturnType<typeof loadBrandAdminConfiguration>>);
});
async function open() {
  const onSaved = vi.fn().mockResolvedValue(undefined);
  render(<ProductMerchandisingEditor brandId="b" productId="p" onSaved={onSaved} />);
  await screen.findByLabelText("Prioridad comercial");
  return onSaved;
}
const saveButton = () => screen.getByRole("button", { name: "Guardar merchandising" });
describe("ProductMerchandisingEditor", () => {
  it("carga datos reales y no habilita guardar sin cambios", async () => {
    await open();
    expect(screen.getByLabelText("Prioridad comercial")).toHaveValue(3);
    expect(screen.getByRole("checkbox", { name: /old/ })).toBeChecked();
    expect(screen.queryByText("Inactiva")).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    expect(update).not.toHaveBeenCalled();
  });
  it("valida prioridad y descarta sin escrituras", async () => {
    await open();
    const input = screen.getByLabelText("Prioridad comercial");
    for (const value of ["", "-1", "1.5", "2147483648"]) {
      fireEvent.change(input, { target: { value } });
      expect(saveButton()).toBeDisabled();
      expect(input).toHaveAttribute("aria-invalid", "true");
    }
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Novedad" }));
    expect(saveButton()).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(input).toHaveValue(3);
    expect(screen.getByRole("checkbox", { name: "Novedad" })).not.toBeChecked();
    expect(saveButton()).toBeDisabled();
    expect(update).not.toHaveBeenCalled();
  });
  it("permite conservar o retirar etiquetas históricas y deshacer antes de guardar", async () => {
    await open();
    const historical = screen.getByRole("checkbox", { name: /old/ });
    fireEvent.click(historical);
    expect(historical).not.toBeChecked();
    expect(saveButton()).toBeEnabled();
    fireEvent.click(historical);
    expect(saveButton()).toBeDisabled();
  });
  it("envía solo prioridad y etiquetas y verifica respuesta", async () => {
    const onSaved = await open();
    update.mockResolvedValue(data(4, ["new", "old"]));
    fireEvent.change(screen.getByLabelText("Prioridad comercial"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Novedad" }));
    fireEvent.click(saveButton());
    await screen.findByText("Merchandising guardado.");
    expect(update).toHaveBeenCalledExactlyOnceWith("b", "p", { priority: 4, manualBadgeCodes: ["new", "old"] });
    expect(onSaved).toHaveBeenCalledOnce();
  });
  it("bloquea concurrencia antes de escribir", async () => {
    await open();
    detail.mockResolvedValue(data(7));
    fireEvent.change(screen.getByLabelText("Prioridad comercial"), { target: { value: "4" } });
    fireEvent.click(saveButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("El registro cambio");
    expect(update).not.toHaveBeenCalled();
  });
  it("no confirma respuesta discrepante", async () => {
    const onSaved = await open();
    update.mockResolvedValue(data());
    fireEvent.change(screen.getByLabelText("Prioridad comercial"), { target: { value: "4" } });
    fireEvent.click(saveButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Respuesta de escritura no verificable");
    expect(onSaved).not.toHaveBeenCalled();
  });
  it("diferencia registro inicial de un registro existente sin cambios", async () => {
    detail.mockResolvedValue({ success: true, data: { id: "p", merchandising: null } });
    await open();
    expect(screen.getByRole("button", { name: "Registrar merchandising" })).toBeEnabled();
    expect(screen.getByText(/Guardar no publica el producto/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Descartar cambios" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Novedad" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(screen.getByLabelText("Prioridad comercial")).toHaveValue(0);
    expect(screen.getByRole("checkbox", { name: "Novedad" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Registrar merchandising" })).toBeEnabled();
    expect(update).not.toHaveBeenCalled();
  });
});
