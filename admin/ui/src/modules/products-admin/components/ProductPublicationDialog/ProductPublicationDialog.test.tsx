import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ProductPublicationDialog from "./ProductPublicationDialog";

const base = {
  productId: "p",
  ready: false,
  reasons: [],
  warnings: [],
  blockers: [],
  requiredConfirmations: [],
} as const;

describe("PUB-01.9C publication dialog", () => {
  it("shows blockers and never authorizes publishing", () => {
    const onConfirm = vi.fn();
    render(
      <ProductPublicationDialog
        open
        productName="Producto"
        readiness={{ ...base, blockers: ["PRICING_INVALID"] }}
        submitting={false}
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText(/precio unitario debe ser mayor/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar publicación" })).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("requires independent image and stock acknowledgements", () => {
    const onConfirm = vi.fn();
    render(
      <ProductPublicationDialog
        open
        productName="Producto"
        readiness={{
          ...base,
          warnings: ["PUBLIC_MEDIA_MISSING", "INVENTORY_OUT_OF_STOCK"],
          requiredConfirmations: ["useDefaultImage", "publishWithoutStock"],
        }}
        submitting={false}
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    const confirm = screen.getByRole("button", { name: "Confirmar publicación" });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Publicar con imagen predeterminada"));
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Publicar aunque no exista stock/));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith({
      useDefaultImage: true,
      publishWithoutStock: true,
    });
  });

  it("permits explicit publication without warnings", () => {
    const onConfirm = vi.fn();
    render(
      <ProductPublicationDialog
        open
        productName="Producto"
        readiness={base}
        submitting={false}
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirmar publicación" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

it("prevents dismissal and duplicate submission while CORE responds", () => {
  const onClose = vi.fn();
  const onConfirm = vi.fn();
  render(<ProductPublicationDialog open productName="Producto" submitting
    readiness={{ ...base, ready: true }} onClose={onClose} onConfirm={onConfirm} />);
  expect(screen.getByRole("progressbar")).not.toHaveAttribute("value");
  fireEvent.click(screen.getByRole("button", { name: /Publicando/ }));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("keeps warnings visible but hides exceptions until merchandising is resolved", () => {
  const onCorrect = vi.fn();
  render(<ProductPublicationDialog open productName="Producto" submitting={false}
    readiness={{ ...base, blockers: ["MERCHANDISING_MISSING"],
      warnings: ["PUBLIC_MEDIA_MISSING", "INVENTORY_MISSING"],
      requiredConfirmations: ["useDefaultImage", "publishWithoutStock"] }}
    onClose={vi.fn()} onConfirm={vi.fn()} onCorrect={onCorrect} />);
  expect(screen.getByText(/Revisa la configuración comercial/)).toBeInTheDocument();
  expect(screen.getByText(/No hay inventario registrado/)).toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Confirmar publicación" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Revisar configuración comercial" }));
  expect(onCorrect).toHaveBeenCalledTimes(1);
});
