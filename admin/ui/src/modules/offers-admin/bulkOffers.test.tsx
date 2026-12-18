import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { applyOffers, planOffers, type Rule } from "./bulkOffers";
import { saveTestOffer, type Item } from "./offers";
import BulkOffersDialog from "./BulkOffersDialog";
import OffersAdminPage from "./OffersAdminPage";
import { loadProtectedBrandProducts } from "../products-admin/integrations/JungCoreProtectedProducts";

vi.mock("./offers", async original => ({ ...await original<typeof import("./offers")>(), saveTestOffer: vi.fn() }));
vi.mock("../products-admin/integrations/JungCoreProtectedProducts", () => ({ loadProtectedBrandProducts: vi.fn() }));
vi.mock("../admin-auth/context/AdminAuthContext", () => ({
  useOptionalAdminAuth: () => null,
  useAdminAuth: () => ({ status:"authenticated", configuration:{ brandId:"b", campaigns:[{id:"c1",name:"Navidad"},{id:"c2",name:"Verano"}] },
    session:{ authenticated:true, user:{id:"user"}, accesses:[{brand:{slug:"wooly",id:"b"},role:"VIEWER"}] } }),
}));
const item: Item = { id:"1", name:"Rosas", code:"R1", status:"DRAFT", category:null, offer:null,
  pricing:{ currency:"PEN", tiers:[{ minimumQuantity:1, unitPrice:10 },{ minimumQuantity:12, unitPrice:8 }] } };
const second = { ...item, id:"2", code:"R2" };
const existing = { ...second, offer:{ unitPrice:6, status:"ACTIVE", startsAt:null, endsAt:null } };
const rule: Rule = { operation:"Crear", mode:"Porcentaje", raw:"25", start:"", end:"" };
const save = vi.mocked(saveTestOffer);
beforeEach(() => { vi.resetAllMocks(); });

it("calcula por producto y protege ofertas y escalas", () => {
  const plan = planOffers([item, existing], rule);
  expect(plan.eligible).toHaveLength(1);
  expect(plan.eligible[0].offer?.unitPrice).toBe(7.5);
  expect(plan.rows[1].reason).toMatch(/protegida/);
  expect(planOffers([item], { ...rule, raw:"10" }).eligible).toHaveLength(0);
  expect(planOffers([item,item], rule).eligible).toHaveLength(0);
  expect(planOffers([item], { ...rule, end:"2000-01-01T10:00" }).invalidDates).toBe(true);
});
it("solo actualiza o retira las existentes", () => {
  const update = planOffers([item,existing], { ...rule, operation:"Actualizar", start:"2030-02-01T00:00" });
  expect(update.eligible.map(r => r.item.id)).toEqual(["2"]);
  expect(update.eligible[0].offer?.startsAt).toBe("2030-02-01T05:00:00.000Z");
  expect(planOffers([item,existing], { ...rule, operation:"Retirar", raw:"" }).eligible)
    .toEqual([{ item:existing, reason:"", offer:null }]);
});
it("se detiene en el primer error y no repite escrituras", async () => {
  save.mockResolvedValueOnce().mockRejectedValueOnce(new Error());
  const plan = planOffers([item,second,{ ...item,id:"3" }],rule);
  expect(await applyOffers("b",plan.rows,()=>true,()=>false,vi.fn())).toEqual({confirmed:1,stopped:true,failure:"R2"});
  expect(save).toHaveBeenCalledTimes(2);
});
it("respeta la detención después del producto en curso", async () => {
  const plan = planOffers([item,second],rule);
  expect(await applyOffers("b",plan.rows,()=>true,()=>save.mock.calls.length > 0,vi.fn())).toEqual({confirmed:1,stopped:true});
  expect(save).toHaveBeenCalledTimes(1);
});
it("exige confirmación explícita y excluye las protegidas", async () => {
  render(<BulkOffersDialog brand="b" items={[item,existing]} editable close={vi.fn()} refresh={vi.fn()} />);
  fireEvent.change(screen.getByPlaceholderText("0.00"),{target:{value:"25"}});
  fireEvent.click(screen.getByText("Revisar lote"));
  const button = screen.getByText("Crear 1 en TEST");
  expect(button).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button);
  expect(await screen.findByText(/Proceso completado/)).toBeVisible();
  expect(save).toHaveBeenCalledTimes(1);
});
it("selecciona todos los filtrados más allá de la página y conserva solo simulación para VIEWER", async () => {
  vi.mocked(loadProtectedBrandProducts).mockResolvedValue(Array.from({length:24}, (_,i)=>({
    ...item, id:String(i), code:"A"+i, slug:"a", description:null, image:null, media:{primary:null,gallery:[]},
    inventory:{tracked:true,availabilityOverride:null,balances:[]}, merchandising:null,
  })));
  render(<MemoryRouter><OffersAdminPage /></MemoryRouter>);
  fireEvent.click(await screen.findByText("Seleccionar resultados (24)"));
  expect(screen.getByText(/24 seleccionados · 4 fuera/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Buscar producto"), { target:{value:"A23"} });
  expect(screen.getByText(/24 seleccionados · 23 fuera/)).toBeVisible();
  fireEvent.click(screen.getByText("Ofertas masivas"));
  fireEvent.change(screen.getByPlaceholderText("0.00"),{target:{value:"30"}});
  expect(screen.getByText(/24 elegibles/)).toBeVisible();
  expect(screen.queryByText("Revisar lote")).not.toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
});

it("aísla campañas, incluye resultados no visibles y permite revisar sin perder la selección", async () => {
  vi.mocked(loadProtectedBrandProducts).mockResolvedValue(Array.from({length:26}, (_,i)=>({
    ...item, id:String(i), code:"F"+i, slug:"a", description:"Ramo para regalo", image:null,
    media:{primary:null,gallery:[]}, campaigns:[{campaignId:i === 25 ? "c2" : "c1"}],
    inventory:{tracked:true,availabilityOverride:null,balances:[]}, merchandising:null,
  })));
  render(<MemoryRouter><OffersAdminPage /></MemoryRouter>);
  fireEvent.click(await screen.findByLabelText("Seleccionar F0"));
  fireEvent.change(screen.getByLabelText("Campaña"), { target:{value:"c2"} });
  expect(screen.getByText("Ofertas masivas")).toBeDisabled();
  expect(screen.getByText("Seleccionar campaña completa (1)")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Campaña"), { target:{value:"c1"} });
  fireEvent.change(screen.getByLabelText("Buscar producto"), { target:{value:"F24"} });
  fireEvent.click(screen.getByText("Seleccionar campaña completa (25)"));
  expect(screen.getByText(/25 seleccionados · 5 fuera/)).toBeVisible();
  expect(screen.getByLabelText("Ver producto F0").querySelector("svg")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Ver producto F0"));
  expect(screen.getByText("Ramo para regalo")).toBeVisible();
  expect(screen.getByText("Imagen no disponible")).toBeVisible();
  fireEvent.click(screen.getByText("Volver a ofertas"));
  expect(screen.getByLabelText("Seleccionar F0")).toBeChecked();
  fireEvent.click(screen.getByText("Ofertas masivas"));
  expect(screen.getByText(/25 seleccionados$/, {selector:".wo-summary"})).toBeVisible();
  expect(screen.queryByText(/F25 · Rosas/)).toBeNull();
  expect(save).not.toHaveBeenCalled();
});
