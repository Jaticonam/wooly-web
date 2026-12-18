import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import OfferEditor from "./OfferEditor";
import { PRODUCT_EDIT_TEST_BRAND } from "../products-admin/domain/ProductEditAccess";
import { saveTestOffer, type Item } from "./offers";

vi.mock("./offers", async original => ({
  ...await original<typeof import("./offers")>(), saveTestOffer: vi.fn(),
}));

const item: Item = { id:"x", code:"CT-1", name:"Rosas", category:null, status:"DRAFT", offer:null,
  pricing:{ currency:"PEN", tiers:[{ minimumQuantity:1, unitPrice:10 }, { minimumQuantity:12, unitPrice:7 }] } };
function setup(editable: boolean) {
  render(<OfferEditor item={item} brand={PRODUCT_EDIT_TEST_BRAND} editable={editable} close={vi.fn()} refresh={vi.fn()} />);
  return screen.getByPlaceholderText("0.00");
}
it("permite simular sin controles de escritura en consulta", () => {
  fireEvent.change(setup(false), { target: { value:"6" } });
  expect(screen.getByText("−40.0%")).toBeVisible();
  expect(screen.queryByRole("button", { name:"Revisar oferta" })).toBeNull();
});
it("bloquea alzas y requiere una confirmación independiente con el producto visible", () => {
  const input = setup(true);
  fireEvent.change(input,{target:{value:"8"}});
  expect(screen.getByRole("alert")).toHaveTextContent("encarecería");
  expect(screen.getByRole("button",{name:"Revisar oferta"})).toBeDisabled();
  fireEvent.change(input,{target:{value:"6"}});
  fireEvent.click(screen.getByRole("button",{name:"Revisar oferta"}));
  expect(screen.getByText("CT-1 · Rosas")).toBeVisible();
  expect(screen.getByRole("button",{name:"Guardar en TEST"})).toBeEnabled();
  expect(saveTestOffer).not.toHaveBeenCalled();
});
