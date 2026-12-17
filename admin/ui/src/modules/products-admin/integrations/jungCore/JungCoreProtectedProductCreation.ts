import { z } from "zod";
import { PRODUCT_EDIT_TEST_BRAND, PRODUCT_EDIT_LOCAL_ORIGIN } from "../../domain/ProductEditAccess";
import { normalizeCreationName, validateCreationIdentity, validCreationTiers } from "../../domain/ProductCreationValidation";
import {
  loadAdminSession,
  loadBrandAdminConfiguration,
  resolveAdminCoreUrl,
} from "@/modules/admin-auth/services/AdminAuthClient";
import type {
  CreateCanonicalProductInput,
  CreatedCanonicalProduct,
  ProductCreationOptions,
  ProductCreationProvider,
} from "./JungCoreProductCreation";

const createdViewSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  barcode: z.string().nullable(),
  sunatCode: z.string().nullable(),
  name: z.string(),
  status: z.literal("DRAFT"),
  category: z.object({ id: z.string() }).nullable(),
});

/** Cliente protegido independiente: no modifica el proveedor vigente. */
export class JungCoreProtectedProductCreation implements ProductCreationProvider {
  private async woolyBrandId(): Promise<string> {
    if (!import.meta.env.DEV || import.meta.env.VITE_WOOLY_ADMIN_PROTECTED_PRODUCTS !== "true" ||
        window.location.origin !== PRODUCT_EDIT_LOCAL_ORIGIN ||
        resolveAdminCoreUrl("/admin-auth/me") !== "/jung-core/admin-auth/me") {
      throw new Error("ALTA_BLOQUEADA: entorno o proxy no autorizado para CORE TEST.");
    }
    const session = await loadAdminSession();
    const brands = session.accesses.filter(entry => entry.brand.slug === "wooly");
    if (session.authenticated !== true || brands.length !== 1 ||
        brands[0].brand.id !== PRODUCT_EDIT_TEST_BRAND || !["OWNER", "ADMIN"].includes(brands[0].role)) {
      throw new Error("ALTA_BLOQUEADA: sesión o rol no autorizado para WOOLY TEST.");
    }
    return brands[0].brand.id;
  }

  async loadOptions(): Promise<ProductCreationOptions> {
    const brandId = await this.woolyBrandId();
    const response = await loadBrandAdminConfiguration(brandId);
    if (!response.success || response.data.brandId !== brandId) {
      throw new Error("WOOLY_ADMIN_CONFIGURATION_MISMATCH");
    }
    const priceList = z.object({
      id: z.string().min(1), name: z.string(), currency: z.string(),
    }).nullable().parse(response.data.defaultPriceList);
    return {
      id: brandId,
      name: "Wooly",
      categories: response.data.categories
        .filter(category => category.status === "ACTIVE")
        .map(category => ({ id: category.id, name: category.name })),
      priceLists: priceList ? [priceList] : [],
    };
  }

  async create(input: CreateCanonicalProductInput): Promise<CreatedCanonicalProduct> {
    const brandId = await this.woolyBrandId();
    if (input.brandId !== brandId) throw new Error("ALTA_BLOQUEADA: marca incorrecta.");
    const errors = Object.values(validateCreationIdentity(input)).filter(Boolean);
    if (errors.length || !validCreationTiers(input.tiers)) {
      throw new Error("ALTA_BLOQUEADA: " + (errors.join(" ") || "Escalas de precios inválidas."));
    }
    const configuration = await loadBrandAdminConfiguration(brandId);
    if (!configuration.success || configuration.data.brandId !== brandId ||
        !configuration.data.categories.some(category => category.id === input.categoryId && category.status === "ACTIVE")) {
      throw new Error("ALTA_BLOQUEADA: categoría activa no confirmada en CORE TEST.");
    }
    if (input.tiers?.length && !z.object({ id: z.string().min(1), currency: z.literal("PEN") }).safeParse(configuration.data.defaultPriceList).success) {
      throw new Error("ALTA_BLOQUEADA: lista de precios PEN no confirmada.");
    }
    const path = `/catalog-commercial/brands/${encodeURIComponent(brandId)}/products`;
    const url = resolveAdminCoreUrl(path);
    if (url !== `/jung-core${path}`) throw new Error("ALTA_BLOQUEADA: proxy de escritura no autorizado.");
    // Revalidación de sesión justo antes del POST; nunca se usa el proveedor legacy como fallback.
    if (await this.woolyBrandId() !== brandId) throw new Error("ALTA_BLOQUEADA: sesión cambió.");
    // brandId se obtiene de la sesion y la ruta; nunca del body.
    const body = {
      code: input.code.trim(),
      barcode: input.barcode?.trim() || null,
      sunatCode: input.sunatCode?.trim() || null,
      name: normalizeCreationName(input.name),
      description: input.description?.trim(),
      categoryId: input.categoryId,
      ...(input.tiers ? { tiers: input.tiers.map(tier => ({ minimumQuantity: tier.minimumQuantity, unitPrice: tier.unitPrice })) } : {}),
    };
    const response = await fetch(url, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`WOOLY_ADMIN_PRODUCT_CREATE_HTTP_${response.status}`);
    const envelope = z.object({ success: z.literal(true), data: createdViewSchema }).parse(await response.json());
    const data = envelope.data;
    if (data.category?.id !== input.categoryId) throw new Error("WOOLY_ADMIN_CREATED_CATEGORY_MISMATCH");
    if (data.code !== body.code || data.name !== body.name || data.barcode !== body.barcode || data.sunatCode !== body.sunatCode) throw new Error("WOOLY_ADMIN_CREATED_IDENTITY_MISMATCH");
    return {
      id: data.id,
      code: data.code,
      barcode: data.barcode,
      sunatCode: data.sunatCode,
      sku: null,
      name: data.name,
      status: data.status,
      categoryId: input.categoryId,
      brandId,
    };
  }
}

export const jungCoreProtectedProductCreation = new JungCoreProtectedProductCreation();
