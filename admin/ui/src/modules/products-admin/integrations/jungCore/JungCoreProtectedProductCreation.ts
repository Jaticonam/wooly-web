import { z } from "zod";
import { clearCreationAttempt, readCreationAttempt, reserveCreationAttempt } from "../../domain/ProductCreationJournal";
import { PRODUCT_EDIT_TEST_BRAND, PRODUCT_EDIT_LOCAL_ORIGIN } from "../../domain/ProductEditAccess";
import { normalizeCreationName, validateCreationIdentity, validCreationTiers } from "../../domain/ProductCreationValidation";
import {
  loadAdminSession,
  loadAdminBrandProductsEnvelope,
  loadBrandAdminConfiguration,
  resolveAdminCoreUrl,
} from "@/modules/admin-auth/services/AdminAuthClient";
import type {
  CreateCanonicalProductInput,
  CreationIdentityQuery,
  CreationIdentityReview,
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

const identityListSchema = z.object({
  success: z.literal(true),
  data: z.array(z.object({
    id: z.string().min(1), code: z.string().nullable(), barcode: z.string().nullable(),
    name: z.string(), status: z.string().min(1),
  })),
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

  private storage(): Storage {
    try {
      const storage = window.localStorage;
      if (!storage) throw new Error("storage unavailable");
      return storage;
    } catch {
      throw new Error("ALTA_BLOQUEADA: almacenamiento local no disponible.");
    }
  }

  private async inspect(brandId: string, query: CreationIdentityQuery): Promise<CreationIdentityReview> {
    if (query.brandId !== brandId || !query.code.trim() || query.code.trim().length > 64 || /[\u0000-\u001f\u007f-\u009f]/.test(query.code + (query.barcode ?? ""))) throw new Error("ALTA_BLOQUEADA: identidad inválida.");
    const normalized = { brandId, code: query.code.trim(), barcode: query.barcode?.trim() || undefined };
    const pending = readCreationAttempt(this.storage(), brandId);
    const envelope = identityListSchema.parse(await loadAdminBrandProductsEnvelope(brandId));
    if (new Set(envelope.data.map(row => row.id)).size !== envelope.data.length)
      throw new Error("ALTA_BLOQUEADA: listado de identidades inconsistente.");
    const matches = envelope.data.flatMap(row => {
      const matchedBy: ("code" | "barcode")[] = [];
      if (row.code === normalized.code) matchedBy.push("code");
      if (normalized.barcode && row.barcode === normalized.barcode) matchedBy.push("barcode");
      return matchedBy.length ? [{ ...row, matchedBy }] : [];
    });
    return { query: normalized, matches, pending };
  }

  async checkIdentity(query: CreationIdentityQuery): Promise<CreationIdentityReview> {
    return this.inspect(await this.woolyBrandId(), query);
  }

  async recoverPending(brandId: string): Promise<CreationIdentityReview | null> {
    if (await this.woolyBrandId() !== brandId) throw new Error("ALTA_BLOQUEADA: marca incorrecta.");
    const attempt = readCreationAttempt(this.storage(), brandId);
    return attempt ? this.inspect(brandId, attempt) : null;
  }

  async acknowledgePending(brandId: string, attemptId: string): Promise<void> {
    const review = await this.recoverPending(brandId);
    if (!review?.pending || review.pending.attemptId !== attemptId ||
        review.matches.length !== 1 ||
        review.matches[0].code !== review.pending.code ||
        review.matches[0].barcode !== (review.pending.barcode || null)) {
      throw new Error("ALTA_BLOQUEADA: identidad pendiente no conciliada. Requiere revisión en CORE.");
    }
    // Se reconoce que existe la identidad, no que el POST anterior fue exitoso.
    clearCreationAttempt(this.storage(), brandId, attemptId);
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
    // Lectura fresca de toda la marca, incluidos archivados. CORE impone unicidad global.
    let review: CreationIdentityReview;
    try {
      review = await this.inspect(brandId, input);
    } catch {
      throw new Error("ALTA_BLOQUEADA: no se pudo verificar la identidad en CORE o el registro local.");
    }
    if (review.pending) throw new Error("ALTA_BLOQUEADA: existe un alta pendiente de revisión.");
    if (review.matches.length) throw new Error("ALTA_BLOQUEADA: código o código de barras existente en WOOLY TEST.");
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
    const storage = this.storage();
    let attempt: ReturnType<typeof reserveCreationAttempt>;
    try {
      attempt = reserveCreationAttempt(storage, input);
    } catch {
      throw new Error("ALTA_BLOQUEADA: no se pudo reservar el intento local. Revisa altas pendientes.");
    }
    // Persiste antes del POST; una respuesta perdida o recarga conserva el bloqueo.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        // Únicamente rechazos explícitos: nunca liberar ante timeout, 5xx o respuesta ambigua.
        if ([400,401,403,409,422].includes(response.status)) {
          try { clearCreationAttempt(storage, brandId, attempt.attemptId); }
          catch { throw new Error("CORE rechazó el envío, pero el registro local requiere conciliación."); }
        }
        throw new Error(response.status === 409
          ? "ALTA_BLOQUEADA: CORE rechazó la identidad por conflicto global. Revisa código y código de barras."
          : `WOOLY_ADMIN_PRODUCT_CREATE_HTTP_${response.status}`);
      }
      const envelope = z.object({ success: z.literal(true), data: createdViewSchema }).parse(await response.json());
      const data = envelope.data;
      if (data.category?.id !== input.categoryId) throw new Error("WOOLY_ADMIN_CREATED_CATEGORY_MISMATCH");
      if (data.code !== body.code || data.name !== body.name || data.barcode !== body.barcode || data.sunatCode !== body.sunatCode) throw new Error("WOOLY_ADMIN_CREATED_IDENTITY_MISMATCH");
      try { clearCreationAttempt(storage, brandId, attempt.attemptId); }
      catch { throw new Error("CORE respondió, pero el registro local requiere conciliación."); }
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
    } finally {
      clearTimeout(timer);
    }
  }
}

export const jungCoreProtectedProductCreation = new JungCoreProtectedProductCreation();
