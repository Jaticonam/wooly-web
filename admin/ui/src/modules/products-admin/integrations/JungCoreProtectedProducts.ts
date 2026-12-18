import { z } from "zod";
import { loadAdminBrandProductsEnvelope } from "@/modules/admin-auth/services/AdminAuthClient";

/**
 * WOOLY-ADMIN-CORE-SEC-01A — lector autenticado aislado.
 * No sustituye el contrato legacy hasta completar la paridad comercial.
 */
export const protectedMediaAssetSchema = z.object({
  assetId: z.string().min(1),
  url: z.string().min(1),
  thumbnailUrl: z.string().nullable(),
  altText: z.string(),
  role: z.string(),
  position: z.number().int(),
  isPrimary: z.boolean(),
  origin: z.enum(["MEDIA_ASSET", "TEMPORARY_LINK"]),
  temporarySource: z.enum(["GOOGLE_SHEETS", "DROPBOX"]).nullable(),
  assetStatus: z.string(),
});

export const protectedProductMediaSchema = z.object({
  primary: protectedMediaAssetSchema.nullable(),
  gallery: z.array(protectedMediaAssetSchema),
});

export const protectedProductSchema = z.object({
  id: z.string().min(1),
  code: z.string().nullable(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  status: z.string(),
  category: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    status: z.string(),
  }).nullable(),
  image: z.object({
    url: z.string(),
    thumbnailUrl: z.string().nullable(),
    altText: z.string(),
  }).nullable(),
  pricing: z.object({
    currency: z.string().nullable(),
    tiers: z.array(z.object({ minimumQuantity: z.number(), unitPrice: z.number() })),
  }),
  offer: z.object({
    unitPrice: z.number(),
    startsAt: z.string().nullable(),
    endsAt: z.string().nullable(),
    status: z.string(),
  }).nullable(),
  inventory: z.union([z.object({
    error: z.unknown().optional(),
    tracked: z.boolean().nullable(),
    availabilityOverride: z.string().nullable(),
    balances: z.array(z.object({
      onHand: z.number(), reserved: z.number(), available: z.number(),
    }).passthrough()),
  }), z.object({
    error: z.union([z.string().min(1), z.literal(true), z.record(z.string(), z.unknown())]),
  }).transform(({ error }) => ({
    error, tracked: null, availabilityOverride: null, balances: [],
  }))]),
  media: protectedProductMediaSchema,
  merchandising: z.object({
    priority: z.number(),
    badges: z.array(z.object({ code: z.string(), label: z.string().nullable(), active: z.boolean() })),
  }).nullable(),
}).passthrough();

export type ProtectedProduct = z.infer<typeof protectedProductSchema>;

const protectedListSchema = z.object({
  success: z.literal(true),
  data: z.array(protectedProductSchema),
});

/**
 * A diferencia del cliente antiguo, siempre remite la cookie de sesión Admin.
 * La autorización real y el ámbito por marca son responsabilidad del CORE.
 */
export async function loadProtectedBrandProducts(brandId: string): Promise<ProtectedProduct[]> {
  if (!brandId || !brandId.trim()) throw new Error("WOOLY_ADMIN_BRAND_REQUIRED");
  const envelope = await loadAdminBrandProductsEnvelope(brandId);
  return protectedListSchema.parse(envelope).data;
}

/**
 * Gate de paridad: no inventar ni borrar códigos de barras, SUNAT o campañas.
 * El ProductAdminView actual NO incluye estas propiedades; se mantiene
 * desacoplado de useAdminProducts hasta corregir CORE.
 */
export function assertLegacyListingParity(product: ProtectedProduct): void {
  const fields = product as Record<string, unknown>;
  const missing = ["barcode", "sunatCode", "campaigns"]
    .filter((key) => !Object.prototype.hasOwnProperty.call(fields, key));
  if (missing.length) throw new Error(`WOOLY_ADMIN_PARITY_BLOCKED:${missing.join(",")}`);
}
