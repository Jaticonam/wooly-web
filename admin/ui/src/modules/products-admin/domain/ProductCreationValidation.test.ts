import { describe, expect, it } from "vitest";
import { normalizeCreationName, validateCreationIdentity, validCreationTiers } from "./ProductCreationValidation";
const input = { code: "001Ab", name: "Ramo nuevo", categoryId: "c", barcode: "0001", sunatCode: "10101501" };
describe("ProductCreationValidation", () => {
  it("preserva código comercial y ceros, normaliza nombre solamente", () => {
    expect(Object.values(validateCreationIdentity(input)).every(value => !value)).toBe(true);
    expect(normalizeCreationName(" Ramo   nuevo ")).toBe("Ramo nuevo");
  });
  it("valida límites CORE y caracteres de control incluso antes de trim", () => {
    const errors = validateCreationIdentity({ ...input, code: "x".repeat(65), name: "x", description: "x".repeat(4001), barcode: "001\n", sunatCode: "\u007f" });
    for (const field of ["code","name","description","barcode","sunatCode"] as const) expect(errors[field]).not.toBe("");
    expect(validateCreationIdentity({ ...input, code: "x".repeat(64), name: "x".repeat(160), description: "x".repeat(4000) }).code).toBe("");
  });
  it("valida escalas sin duplicar ni crear importes inexistentes", () => {
    expect(validCreationTiers(undefined)).toBe(true);
    expect(validCreationTiers([{ minimumQuantity:1, unitPrice:5.55 }, { minimumQuantity:6, unitPrice:4.75 }])).toBe(true);
    for (const tiers of [[{minimumQuantity:3,unitPrice:5}], [{minimumQuantity:1,unitPrice:5.555}], [{minimumQuantity:1,unitPrice:5},{minimumQuantity:1,unitPrice:4}], [{minimumQuantity:1,unitPrice:5},{minimumQuantity:2,unitPrice:4}]]) expect(validCreationTiers(tiers)).toBe(false);
  });
});
