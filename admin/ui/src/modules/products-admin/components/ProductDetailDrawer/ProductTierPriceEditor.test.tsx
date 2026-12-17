import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ProductTierPriceEditor from "./ProductTierPriceEditor";

import {
  loadAdminProductPricing,
  updateAdminProductTierPrices,
} from "@/modules/admin-auth/services/AdminAuthClient";

vi.mock("@/modules/admin-auth/services/AdminAuthClient", () => ({
  loadAdminProductPricing: vi.fn(),
  updateAdminProductTierPrices: vi.fn(),
}));

const tiers = [
  { minimumQuantity: 1, unitPrice: 18 },
  { minimumQuantity: 3, unitPrice: 16 },
  { minimumQuantity: 12, unitPrice: 15.5 },
  { minimumQuantity: 100, unitPrice: 15 },
];

const response = (values = tiers) => ({
  success: true,
  data: {
    priceList: {
      id: "a8960b95-a2a6-4924-94d7-698059c6457e",
      code: "WOOLY-PEN-TEST",
      name: "Wooly PEN TEST",
      currency: "PEN",
    },
    tiers: values,
    offer: null,
  },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadAdminProductPricing).mockResolvedValue(response());
});

async function openEditor() {
  const onSaved = vi.fn().mockResolvedValue(undefined);

  render(
    <ProductTierPriceEditor
      brandId="brand-test"
      productId="product-test"
      onSaved={onSaved}
    />,
  );

  fireEvent.click(screen.getByRole("button", {
    name: "Editar precios",
  }));

  await screen.findByRole("button", {
    name: "Guardar precios",
  });

  return onSaved;
}

describe("ProductTierPriceEditor", () => {
  it("preserva los tramos y deja vacio el tramo inexistente", async () => {
    await openEditor();

    expect(screen.getByLabelText("1 unidad")).toHaveValue(18);
    expect(screen.getByLabelText("50 unidades")).toBeDisabled();
    expect(screen.getByLabelText("6 unidades")).toBeDisabled();
    expect(screen.getByLabelText("6 unidades")).toHaveValue(null);
    expect(screen.getByLabelText("50 unidades")).toHaveValue(null);
    expect(updateAdminProductTierPrices).not.toHaveBeenCalled();
  });

  it("no envia PUT cuando no existen cambios", async () => {
    await openEditor();

    const save = screen.getByRole("button", { name: "Guardar precios" });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(screen.getByText("Sin cambios · CORE TEST")).toBeVisible();
    expect(updateAdminProductTierPrices).not.toHaveBeenCalled();
  });

  it("actualiza solo importes y envia el snapshot esperado", async () => {
    const onSaved = await openEditor();

    const updated = tiers.map(tier =>
      tier.minimumQuantity === 3
        ? { ...tier, unitPrice: 17 }
        : tier,
    );

    vi.mocked(updateAdminProductTierPrices)
      .mockResolvedValue(response(updated));

    fireEvent.change(screen.getByLabelText("3 unidades"), {
      target: { value: "17" },
    });

    fireEvent.click(screen.getByRole("button", {
      name: "Guardar precios",
    }));

    await screen.findByText(
      "Precios confirmados por JUNG CORE TEST.",
    );

    expect(updateAdminProductTierPrices).toHaveBeenCalledExactlyOnceWith(
      "brand-test",
      "product-test",
      { tiers: updated, expectedTiers: tiers },
    );

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  });

  it("muestra las seis escalas y una oferta de solo lectura sin inventar importes", async () => {
    const full = [...tiers, { minimumQuantity: 6, unitPrice: 15.75 }, { minimumQuantity: 50, unitPrice: 15.2 }];
    vi.mocked(loadAdminProductPricing).mockResolvedValue({
      ...response(full), data: { ...response(full).data, offer: {
        unitPrice: 14, status: "ACTIVE", startsAt: null, endsAt: null,
      } },
    });
    await openEditor();
    expect(screen.getByLabelText("50 unidades")).toHaveValue(15.2);
    expect(screen.getByLabelText("50 unidades")).toBeEnabled();
    expect(screen.getByText("S/ 14.00")).toBeVisible();
    expect(screen.getByText("Estado CORE: Activa")).toBeVisible();
    expect(screen.getByText("Solo lectura")).toBeVisible();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(6);
    expect(screen.getByLabelText("6 unidades")).toHaveValue(15.75);
    expect(screen.getByLabelText("6 unidades")).toBeEnabled();
    const unit = screen.getByLabelText("1 unidad").closest(".product-tier-editor__tier");
    const offer = screen.getByText("S/ 14.00").closest(".product-tier-editor__offer");
    expect(unit?.parentElement).toBe(offer?.parentElement);
    expect(screen.getByLabelText("3 unidades").closest(".product-tier-editor__tier")?.parentElement).not.toBe(unit?.parentElement);
    expect(updateAdminProductTierPrices).not.toHaveBeenCalled();
  });

  it("deshabilita guardar con importes vacíos, cero o más de dos decimales", async () => {
    await openEditor();
    const input = screen.getByLabelText("3 unidades");
    const save = screen.getByRole("button", { name: "Guardar precios" });
    for (const invalid of ["", "0", "-1", "12.345", "10000000000"]) {
      fireEvent.change(input, { target: { value: invalid } });
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(save).toBeDisabled();
    }
    fireEvent.change(input, { target: { value: "17.25" } });
    expect(input).toHaveAttribute("aria-invalid", "false");
    expect(save).toBeEnabled();
    expect(screen.getByText("Anterior: S/ 16.00")).toBeVisible();
    fireEvent.change(input, { target: { value: "16.00" } });
    expect(save).toBeDisabled();
    expect(updateAdminProductTierPrices).not.toHaveBeenCalled();
  });

  it("bloquea importe base igual o inferior a una oferta activa", async () => {
    vi.mocked(loadAdminProductPricing).mockResolvedValue({
      ...response(), data: { ...response().data, offer: {
        unitPrice: 14, status: "ACTIVE", startsAt: null, endsAt: null,
      } },
    });
    await openEditor();
    const base = screen.getByLabelText("1 unidad");
    const save = screen.getByRole("button", { name: "Guardar precios" });
    fireEvent.change(base, { target: { value: "14" } });
    expect(save).toBeDisabled();
    expect(screen.getByText("Debe superar la oferta activa.")).toBeVisible();
    fireEvent.change(base, { target: { value: "14.01" } });
    expect(save).toBeEnabled();
    expect(updateAdminProductTierPrices).not.toHaveBeenCalled();
  });

  it("cancela cambios y vuelve a cargar desde CORE al reabrir", async () => {
    await openEditor();
    fireEvent.change(screen.getByLabelText("3 unidades"), { target: { value: "17" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar precios" }));
    expect(updateAdminProductTierPrices).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Editar precios" }));
    expect(await screen.findByLabelText("3 unidades")).toHaveValue(16);
    expect(loadAdminProductPricing).toHaveBeenCalledTimes(2);
  });

  it("no confirma una respuesta de escritura discrepante", async () => {
    const onSaved = await openEditor();
    vi.mocked(updateAdminProductTierPrices).mockResolvedValue(response());
    fireEvent.change(screen.getByLabelText("3 unidades"), { target: { value: "17" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar precios" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Resultado no confirmado.");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("bloquea la escritura cuando detecta cambios concurrentes", async () => {
    await openEditor();

    vi.mocked(loadAdminProductPricing).mockResolvedValue(
      response(tiers.map(tier =>
        tier.minimumQuantity === 1
          ? { ...tier, unitPrice: 19 }
          : tier,
      )),
    );

    fireEvent.change(screen.getByLabelText("3 unidades"), {
      target: { value: "17" },
    });

    fireEvent.click(screen.getByRole("button", {
      name: "Guardar precios",
    }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Los precios cambiaron",
    );

    expect(updateAdminProductTierPrices).not.toHaveBeenCalled();
  });
});

it("modifica 6u existente conservando el snapshot y las otras escalas", async () => {
  const original = [...tiers.slice(0,2), {minimumQuantity:6,unitPrice:15.75}, ...tiers.slice(2)];
  const updated = original.map(tier => tier.minimumQuantity === 6 ? {...tier,unitPrice:15.8} : tier);
  vi.mocked(loadAdminProductPricing).mockResolvedValue(response(original));
  vi.mocked(updateAdminProductTierPrices).mockResolvedValue(response(updated));
  await openEditor();
  fireEvent.change(screen.getByLabelText("6 unidades"), {target:{value:"15.8"}});
  fireEvent.click(screen.getByRole("button",{name:"Guardar precios"}));
  await screen.findByText("Precios confirmados por JUNG CORE TEST.");
  expect(updateAdminProductTierPrices).toHaveBeenCalledExactlyOnceWith("brand-test","product-test",{tiers:updated,expectedTiers:original});
});
