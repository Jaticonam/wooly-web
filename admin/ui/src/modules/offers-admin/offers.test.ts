import { beforeEach, expect, it, vi } from "vitest";
import { calculate, higherTiers, lima, saveTestOffer, stateOf, utc, type Item } from "./offers";
import { PRODUCT_EDIT_TEST_BRAND as brand } from "../products-admin/domain/ProductEditAccess";
import { loadAdminProductPricing, replaceTestOfferPricing } from "../admin-auth/services/AdminAuthClient";

vi.mock("../admin-auth/services/AdminAuthClient", () => ({
  loadAdminProductPricing: vi.fn(), replaceTestOfferPricing: vi.fn(),
}));
const get = vi.mocked(loadAdminProductPricing);
const put = vi.mocked(replaceTestOfferPricing);
const tiers = [{ minimumQuantity: 1, unitPrice: 10 }, { minimumQuantity: 12, unitPrice: 7.5 }];
const item: Item = { id: "p", name: "Ramo", code: "A", category: null, status: "DRAFT",
  pricing: { tiers, currency: "PEN" }, offer: null };
const offer = { status: "ACTIVE", unitPrice: 6, startsAt: null, endsAt: null };
const data = { priceList: { id: "a8960b95-a2a6-4924-94d7-698059c6457e", code: "WOOLY-PEN-TEST", currency: "PEN" }, tiers, offer: null };
const before = { success: true, data };
const after = { success: true, data: { ...data, offer } };
const yes = () => true;
beforeEach(() => { vi.resetAllMocks(); });

it("calcula a céntimos sin aceptar descuentos fuera de rango", () => {
  expect(calculate(10, "6,50", "Precio final")).toBe(6.5);
  expect(calculate(10, "25", "Porcentaje")).toBe(7.5);
  expect(calculate(10, "2.55", "Rebaja fija")).toBe(7.45);
  expect(calculate(10, "100", "Porcentaje")).toBeNull();
  expect(calculate(10, "10", "Precio final")).toBeNull();
  expect(calculate(10, "1.234", "Rebaja fija")).toBeNull();
});
it("distingue la vigencia de la publicación con límites inclusivos en Lima", () => {
  const start = utc("2030-01-01T00:00")!;
  expect(start).toBe("2030-01-01T05:00:00.000Z");
  expect(lima(start)).toBe("2030-01-01T00:00:00");
  const t = Date.parse(start);
  const p = { ...item, offer: { ...offer, startsAt: start, endsAt: new Date(t+1000).toISOString() } };
  expect(stateOf(p,t-1)).toBe("Programada");
  expect(stateOf(p,t)).toBe("Vigente");
  expect(stateOf(p,t+1000)).toBe("Vigente");
  expect(stateOf(p,t+1001)).toBe("Vencida");
  expect(stateOf(item,t)).toBe("Sin oferta");
});
it("bloquea incrementos mayoristas y marcas ajenas", async () => {
  expect(higherTiers(item, 8)).toEqual([tiers[1]]);
  await expect(saveTestOffer(brand,item,{ ...offer, unitPrice: 8 },yes)).rejects.toThrow();
  await expect(saveTestOffer("prod",item,offer,yes)).rejects.toThrow();
  expect(get).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});
it("vuelve a validar permisos y rechaza cambios de escalas u ofertas", async () => {
  get.mockResolvedValueOnce(after).mockResolvedValueOnce({ success:true, data:{ ...data, tiers:tiers.slice(0,1) } }).mockResolvedValueOnce(before);
  await expect(saveTestOffer(brand,item,offer,yes)).rejects.toThrow();
  await expect(saveTestOffer(brand,item,offer,yes)).rejects.toThrow();
  await expect(saveTestOffer(brand,item,offer,vi.fn().mockReturnValueOnce(true).mockReturnValue(false))).rejects.toThrow();
  expect(put).not.toHaveBeenCalled();
});
it("crea y retira sin alterar los importes y confirma cada operación", async () => {
  get.mockResolvedValueOnce(before).mockResolvedValueOnce(after).mockResolvedValueOnce(after).mockResolvedValueOnce(before);
  put.mockResolvedValueOnce(after).mockResolvedValueOnce(before);
  await saveTestOffer(brand,item,offer,yes);
  await saveTestOffer(brand,{ ...item, offer },null,yes);
  expect(put).toHaveBeenNthCalledWith(1,brand,"p",{ tiers, offer:{ unitPrice:6, startsAt:null, endsAt:null } });
  expect(put).toHaveBeenNthCalledWith(2,brand,"p",{ tiers, offer:null });
  expect(get).toHaveBeenCalledTimes(4);
});
it("no reintenta ante lectura posterior divergente", async () => {
  get.mockResolvedValue(before);
  put.mockResolvedValue(after);
  await expect(saveTestOffer(brand,item,offer,yes)).rejects.toThrow(/confirmar/);
  expect(put).toHaveBeenCalledTimes(1);
});
