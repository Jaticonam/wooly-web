import { z } from "zod";
import type { CreationAttempt, CreationIdentityQuery } from "../integrations/jungCore/JungCoreProductCreation";

const attemptSchema = z.object({
  brandId: z.string().min(1), code: z.string().min(1), barcode: z.string().optional(),
  attemptId: z.string().min(1), startedAt: z.string().datetime(),
});
const key = (brandId: string) => "wooly:product-creation:pending:v1:" + brandId;

/** Un intento pendiente por marca y navegador. No es una clave de idempotencia de CORE. */
export function readCreationAttempt(storage: Storage, brandId: string): CreationAttempt | null {
  const raw = storage.getItem(key(brandId));
  if (raw === null) return null;
  const attempt = attemptSchema.parse(JSON.parse(raw));
  if (attempt.brandId !== brandId) throw new Error("ALTA_BLOQUEADA: registro local inconsistente.");
  return attempt;
}
export function reserveCreationAttempt(storage: Storage, query: CreationIdentityQuery): CreationAttempt {
  if (readCreationAttempt(storage, query.brandId)) throw new Error("ALTA_BLOQUEADA: existe un alta pendiente de revisión.");
  const attempt = attemptSchema.parse({
    brandId: query.brandId, code: query.code.trim(), barcode: query.barcode?.trim() || undefined,
    attemptId: crypto.randomUUID(), startedAt: new Date().toISOString(),
  });
  storage.setItem(key(query.brandId), JSON.stringify(attempt));
  if (readCreationAttempt(storage, query.brandId)?.attemptId !== attempt.attemptId)
    throw new Error("ALTA_BLOQUEADA: no se pudo reservar el intento local.");
  return attempt;
}
export function clearCreationAttempt(storage: Storage, brandId: string, attemptId: string): void {
  if (readCreationAttempt(storage, brandId)?.attemptId !== attemptId)
    throw new Error("ALTA_BLOQUEADA: el registro pendiente cambió.");
  storage.removeItem(key(brandId));
}
