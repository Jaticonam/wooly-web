import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import ProductInventoryEditor from "./ProductInventoryEditor";

import {
  loadAdminProductDetail,
  loadBrandAdminConfiguration,
  updateAdminProductInventoryPolicy,
  updateAdminProductInventoryBalance,
} from "@/modules/admin-auth/services/AdminAuthClient";

vi.mock("@/modules/admin-auth/services/AdminAuthClient", () => ({
  loadAdminProductDetail: vi.fn(),
  loadBrandAdminConfiguration: vi.fn(),
  updateAdminProductInventoryPolicy: vi.fn(),
  updateAdminProductInventoryBalance: vi.fn(),
}));

const detail = vi.mocked(loadAdminProductDetail);
const config = vi.mocked(loadBrandAdminConfiguration);
const policy = vi.mocked(updateAdminProductInventoryPolicy);
const stock = vi.mocked(updateAdminProductInventoryBalance);

const location = {
  id: "location-test",
  code: "MAIN",
  name: "Almacen principal",
  status: "ACTIVE",
  countsForPublicCatalog: true,
};

function balance(onHand = 10, reserved = 2) {
  return {
    locationId: location.id,
    locationCode: location.code,
    locationName: location.name,
    locationStatus: location.status,
    countsForPublicCatalog: true,
    onHand,
    reserved,
    available: onHand - reserved,
    updatedAt: "2026-11-27T00:00:00.000Z",
  };
}

function response(
  tracked: boolean | null = null,
  availabilityOverride: string | null = null,
  balances: ReturnType<typeof balance>[] = [],
) {
  return {
    success: true,
    data: {
      id: "product-test",
      inventory: {
        tracked,
        availabilityOverride,
        balances,
      },
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  detail.mockResolvedValue(response());

  config.mockResolvedValue({
    success: true,
    data: {
      brandId: "brand-test",
      inventoryLocations: [location],
    },
  } as unknown as Awaited<
    ReturnType<typeof loadBrandAdminConfiguration>
  >);
});

async function openEditor() {
  const onSaved = vi.fn().mockResolvedValue(undefined);

  render(
    <ProductInventoryEditor
      brandId="brand-test"
      productId="product-test"
      onSaved={onSaved}
    />,
  );

  await screen.findByRole("button", {
    name: "Guardar inventario",
  });

  return onSaved;
}

function save() {
  fireEvent.click(screen.getByRole("button", {
    name: "Guardar inventario",
  }));
}

function changeOverride(value: string) {
  fireEvent.change(screen.getByLabelText(
    "Disponibilidad comercial",
  ), { target: { value } });
}

function changeStock(value: string) {
  fireEvent.change(screen.getByLabelText(
    "Existencias físicas",
  ), { target: { value } });
}

describe("ProductInventoryEditor", () => {
  it("carga directamente sin inventar politica ni stock", async () => {
    await openEditor();

    expect(screen.getByLabelText(
      "Existencias físicas",
    )).toHaveValue(null);

    expect(screen.getByRole("button", {
      name: "Guardar inventario",
    })).toBeDisabled();

    expect(policy).not.toHaveBeenCalled();
    expect(stock).not.toHaveBeenCalled();
  });

  it("normaliza AUTO y null como la misma disponibilidad", async () => {
    detail.mockResolvedValue(response(true, "AUTO"));

    await openEditor();

    expect(screen.getByLabelText(
      "Disponibilidad comercial",
    )).toHaveValue("AUTO");

    expect(screen.getByRole("button", {
      name: "Guardar inventario",
    })).toBeDisabled();

    expect(policy).not.toHaveBeenCalled();
  });

  it("envia null y confirma mediante una lectura independiente", async () => {
    detail.mockResolvedValue(response(true, "PREORDER"));

    const onSaved = await openEditor();

    detail
      .mockResolvedValueOnce(response(true, "PREORDER"))
      .mockResolvedValueOnce(response(true, null));

    policy.mockResolvedValue(response(true, "PREORDER"));

    changeOverride("AUTO");
    save();

    await screen.findByText("Inventario confirmado por CORE TEST.");

    expect(policy).toHaveBeenCalledExactlyOnceWith(
      "brand-test",
      "product-test",
      {
        tracked: true,
        availabilityOverride: null,
      },
    );

    expect(detail).toHaveBeenCalledTimes(3);
    expect(stock).not.toHaveBeenCalled();

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  });

  it("actualiza existencias preservando las reservas", async () => {
    detail.mockResolvedValue(response(true, null, [balance()]));

    const onSaved = await openEditor();

    detail
      .mockResolvedValueOnce(response(true, null, [balance()]))
      .mockResolvedValueOnce(response(true, null, [balance(15)]));

    stock.mockResolvedValue(response(true, null, [balance()]));

    changeStock("15");
    save();

    await screen.findByText("Inventario confirmado por CORE TEST.");

    expect(stock).toHaveBeenCalledExactlyOnceWith(
      "brand-test",
      "product-test",
      "MAIN",
      {
        onHand: 15,
        expected: {
          onHand: 10,
          reserved: 2,
          updatedAt: "2026-11-27T00:00:00.000Z",
        },
      },
    );

    expect(policy).not.toHaveBeenCalled();

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  });

  it("bloquea cantidades inferiores a las reservas", async () => {
    detail.mockResolvedValue(response(true, null, [balance()]));

    await openEditor();

    changeStock("1");
    save();

    expect(stock).not.toHaveBeenCalled();
    expect(policy).not.toHaveBeenCalled();
  });

  it("diferencia saldo confirmado y estimación, sin modificar reservas", async () => {
    detail.mockResolvedValue(response(true, null, [balance()]));
    await openEditor();
    expect(screen.getByText("Saldo confirmado")).toBeVisible();
    expect(screen.getByText("8", { exact: true })).toBeVisible();
    changeStock("15");
    expect(screen.getByText("13", { exact: true })).toBeVisible();
    expect(screen.getByText("8", { exact: true })).toBeVisible();
    expect(screen.getByText(/Pendiente de guardar y confirmar/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(screen.getByLabelText("Existencias físicas")).toHaveValue(10);
    expect(screen.queryByText(/Pendiente de guardar y confirmar/)).not.toBeInTheDocument();
    expect(stock).not.toHaveBeenCalled();
    expect(policy).not.toHaveBeenCalled();
  });

  it("bloquea saldo vacío, fraccionario y menor a reservas, incluso si cambia la política", async () => {
    detail.mockResolvedValue(response(true, null, [balance()]));
    await openEditor();
    changeOverride("PREORDER");
    const input = screen.getByLabelText("Existencias físicas");
    const button = screen.getByRole("button", { name: "Guardar inventario" });
    for (const value of ["", "1.5", "1", "2147483648"]) {
      changeStock(value);
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(button).toBeDisabled();
    }
    changeStock("2");
    expect(button).toBeEnabled();
    expect(stock).not.toHaveBeenCalled();
    expect(policy).not.toHaveBeenCalled();
  });

  it("expone seguimiento y bloquea disponibilidad incompatible", async () => {
    detail.mockResolvedValue(response(true, null, [balance()]));
    await openEditor();
    fireEvent.change(screen.getByLabelText("Seguimiento de inventario"), { target: { value: "false" } });
    changeOverride("PREORDER");
    expect(screen.getByRole("button", { name: "Guardar inventario" })).toBeDisabled();
    expect(screen.getByText(/Activa o define el seguimiento/)).toBeVisible();
    expect(policy).not.toHaveBeenCalled();
  });

  it("mantiene selección de almacén bloqueada con cambios físicos pendientes", async () => {
    config.mockResolvedValue({ success: true, data: { brandId: "brand-test", inventoryLocations: [
      location, { ...location, id: "secondary", code: "SECOND", name: "Secundario", countsForPublicCatalog: false },
    ] } } as unknown as Awaited<ReturnType<typeof loadBrandAdminConfiguration>>);
    detail.mockResolvedValue(response(true, null, [balance()]));
    await openEditor();
    const warehouse = screen.getByLabelText("Almacén");
    fireEvent.change(warehouse, { target: { value: location.id } });
    changeStock("12");
    expect(warehouse).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(warehouse).toBeEnabled();
    fireEvent.change(warehouse, { target: { value: "secondary" } });
    expect(screen.getByLabelText("Existencias físicas")).toHaveValue(null);
    expect(screen.getByText("Fuera del catálogo público")).toBeVisible();
    expect(stock).not.toHaveBeenCalled();
  });

  it("bloquea una politica desactualizada antes de escribir", async () => {
    await openEditor();

    detail.mockResolvedValue(response(false));

    changeOverride("PREORDER");
    save();

    expect(await screen.findByRole("alert"))
      .toHaveTextContent("La politica cambio");

    expect(policy).not.toHaveBeenCalled();
    expect(stock).not.toHaveBeenCalled();
  });

  it("no declara exito si la relectura no confirma la politica", async () => {
    detail.mockResolvedValue(response(true, null));

    const onSaved = await openEditor();

    policy.mockResolvedValue(response(true, "PREORDER"));

    changeOverride("PREORDER");
    save();

    expect(await screen.findByRole("alert"))
      .toHaveTextContent("Resultado no confirmado");

    expect(onSaved).not.toHaveBeenCalled();
  });

  it("informa resultados parciales sin reintentar automaticamente", async () => {
    detail.mockResolvedValue(response(true, null, [balance()]));

    const onSaved = await openEditor();

    detail
      .mockResolvedValueOnce(response(true, null, [balance()]))
      .mockResolvedValueOnce(response(true, "PREORDER", [balance()]));

    policy.mockResolvedValue(response(true, "PREORDER"));
    stock.mockRejectedValue(new Error("HTTP 409"));

    changeOverride("PREORDER");
    changeStock("15");
    save();

    expect(await screen.findByRole("alert"))
      .toHaveTextContent("Resultado parcial. Confirmado: politica");

    expect(policy).toHaveBeenCalledOnce();
    expect(stock).toHaveBeenCalledOnce();
    expect(onSaved).not.toHaveBeenCalled();

    expect(screen.getByRole("button", {
      name: "Guardar inventario",
    })).toBeDisabled();

    expect(screen.getByRole("button", {
      name: "Recargar inventario",
    })).toBeInTheDocument();
  });

  it("permite registrar un primer saldo sin inventar reservas", async () => {
    await openEditor();

    detail
      .mockResolvedValueOnce(response())
      .mockResolvedValueOnce(response(true))
      .mockResolvedValueOnce(response(true, null, [balance(8, 0)]));

    policy.mockResolvedValue(response(true));
    stock.mockResolvedValue(response(true));

    changeStock("8");
    save();

    await screen.findByText("Inventario confirmado por CORE TEST.");

    expect(policy).toHaveBeenCalledExactlyOnceWith(
      "brand-test",
      "product-test",
      {
        tracked: true,
        availabilityOverride: null,
      },
    );

    expect(stock).toHaveBeenCalledExactlyOnceWith(
      "brand-test",
      "product-test",
      "MAIN",
      {
        onHand: 8,
        expected: null,
      },
    );
  });
});