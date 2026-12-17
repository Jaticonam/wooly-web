import { describe, expect, it } from "vitest";
import { resolveProductEditAccess } from "./ProductEditAccess";

const allowed = {
  authenticated: true, development: true, protectedMode: true,
  testBrand: true, authorizedRole: true, localOrigin: true,
  protectedProxy: true, catalogReady: true, refreshing: false, productAvailable: true,
};
describe("ProductEditAccess", () => {
  it("habilita solo cuando todas las condiciones locales se cumplen", () => {
    expect(resolveProductEditAccess(allowed)).toEqual({ allowed: true, blockers: [] });
  });
  it.each([
    ["authenticated", "SESSION"], ["development", "DEV"], ["protectedMode", "PROTECTED_MODE"],
    ["testBrand", "BRAND"], ["authorizedRole", "ROLE"], ["localOrigin", "ORIGIN"],
    ["protectedProxy", "PROXY"], ["catalogReady", "CATALOG"], ["productAvailable", "PRODUCT"],
  ] as const)("bloquea %s", (key, code) => {
    expect(resolveProductEditAccess({ ...allowed, [key]: false })).toEqual({ allowed: false, blockers: [code] });
  });
  it("bloquea durante actualización manual", () => {
    expect(resolveProductEditAccess({ ...allowed, refreshing: true })).toEqual({ allowed: false, blockers: ["REFRESH"] });
  });
  it("explica todas las condiciones incumplidas sin datos privados", () => {
    expect(resolveProductEditAccess({ ...allowed, development: false, testBrand: false, localOrigin: false }))
      .toEqual({ allowed: false, blockers: ["DEV", "BRAND", "ORIGIN"] });
  });
});
