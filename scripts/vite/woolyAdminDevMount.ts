import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

import { createServer, loadEnv } from "vite";
import type { Connect, Plugin, ViteDevServer } from "vite";

import { REPO_ROOT } from "./woolyViteShared";
import { validateCommercialSheetSource, canonicalBulkV2Schema, directSnapshotSchema, buildDirectPriceDataset, buildDirectMerchandisingDataset, verifyDirectMerchandisingProduct, buildDirectCommercialDataset, verifyDirectCommercialProduct, buildDirectCreationPlan, verifyDirectCreatedProduct, compareDirectCommercial, directInventoryLocationSchema } from "../../admin/ui/src/modules/integrations/services/CommercialReconciliationService";

/*
 * W12-03A · Punto de acceso único de desarrollo.
 *
 * Wooly Admin (admin/ui) se ejecuta como una segunda instancia Vite
 * en modo middleware DENTRO del mismo proceso y del mismo servidor
 * HTTP de Wooly Público (puerto 8000). No abre ningún puerto propio.
 *
 *   http://localhost:8000/          → Wooly Público (ui/)
 *   http://localhost:8000/admin/... → Wooly Admin   (admin/ui/, base /admin/)
 *
 * Cada aplicación conserva su configuración, su grafo de módulos,
 * su HTML y su HMR. El WebSocket de HMR de Admin se monta sobre el
 * mismo servidor HTTP en la ruta /admin/ (Vite distingue ambos
 * canales por ruta: "/" para Público y "/admin/" para Admin).
 *
 * Las peticiones a /jung-core y /jung-core-shadow las sigue
 * atendiendo el proxy único de JUNG CORE de la instancia pública.
 */

const ADMIN_CONFIG_FILE = path.resolve(REPO_ROOT, "admin/ui/vite.config.ts");
const ADMIN_BASE = "/admin/";

/* /admin, /admin/..., /admin?x — pero no /admin-auth ni /administrar. */
const ADMIN_PATH = /^\/admin(?:[/?#]|$)/;


/* WOOLY-SYNC-01: lectura dual local, sin proxy genérico ni escrituras. */
const CORE_SYNC_PATH = "/wooly-core-sync/snapshot";
const PRICE_SYNC_PATH = "/wooly-core-sync/prices";
const COMMERCIAL_SYNC_PATH = "/wooly-core-sync/commercial";
const DIRECT_PATH = "/wooly-core-sync/direct";
const DIRECT_PREVIEW_PATH = DIRECT_PATH + "/preview";
const DIRECT_APPLY_PATH = DIRECT_PATH + "/apply";
const TEST_CORE = "http://127.0.0.1:3100";
const PROD_CORE = "https://core.jungnegocios.com";

const envelope = <T extends z.ZodTypeAny>(data: T) =>
  z.object({ success: z.literal(true), data });

const syncSession = z.object({
  authenticated: z.literal(true),
  accesses: z.array(z.object({
    role: z.string(), brand: z.object({ id: z.string().min(1), slug: z.string() }),
  })),
});
const syncCategory = z.object({
  id: z.string().min(1), code: z.string().min(1),
  name: z.string(), slug: z.string(), status: z.string(),
  description: z.string().nullable().optional(), commercialLabel: z.string().nullable().optional(),
  icon: z.string().nullable().optional(), accentColor: z.string().nullable().optional(), priority: z.number().int().optional(),
});
const syncProduct = z.object({
  id: z.string().min(1), code: z.string().nullable(),
  name: z.string(), slug: z.string(), status: z.string(),
  description: z.string().nullable(),
  barcode: z.string().nullable().optional(), sunatCode: z.string().nullable().optional(), sku: z.string().nullable().optional(),
  category: z.object({ id: z.string(), code: z.string() }).nullable(),
});

class CoreSyncReadError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

async function readSyncJson<T extends z.ZodTypeAny>(
  origin: string, endpoint: string, headers: Record<string, string>, schema: T,
): Promise<z.infer<T>> {
  const response = await fetch(origin + endpoint, {
    method: "GET", headers: { Accept: "application/json", ...headers },
    redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store",
  });
  if (!response.ok) {
    throw new CoreSyncReadError(502, "CORE_READ_HTTP_" + response.status);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new CoreSyncReadError(502, "CORE_EMPTY_RESPONSE");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8 * 1024 * 1024) {
        await reader.cancel();
        throw new CoreSyncReadError(502, "CORE_RESPONSE_TOO_LARGE");
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    return schema.parse(JSON.parse(body));
  } finally {
    reader.releaseLock();
  }
}

async function readSyncBrand(
  origin: string, brandId: string, headers: Record<string, string>,
) {
  const base = "/catalog-commercial/brands/" + encodeURIComponent(brandId);
  const [config, products] = await Promise.all([
    readSyncJson(origin, base + "/admin-configuration", headers,
      envelope(z.object({ brandId: z.string(), categories: z.array(syncCategory) }))),
    readSyncJson(origin, base + "/products", headers, envelope(z.array(syncProduct))),
  ]);
  if (config.data.brandId !== brandId) {
    throw new CoreSyncReadError(502, "CORE_BRAND_MISMATCH");
  }
  return { brandId, categories: config.data.categories, products: products.data };
}

const priceProduct = z.object({
  code: z.string().nullable(), name: z.string(), status: z.string(),
  category: z.object({ code: z.string() }).nullable(),
  pricing: z.object({ currency: z.string().nullable(), tiers: z.array(z.object({
    minimumQuantity: z.number().int().positive(), unitPrice: z.number().finite().nonnegative(),
  })) }),
});
async function readPriceBrand(origin: string, brandId: string, headers: Record<string, string>) {
  const base = "/catalog-commercial/brands/" + encodeURIComponent(brandId);
  const [config, products] = await Promise.all([
    readSyncJson(origin, base + "/admin-configuration", headers, envelope(z.object({
      brandId: z.string(), defaultPriceList: z.object({ code: z.string().min(1), currency: z.string() }).nullable(),
    }))),
    readSyncJson(origin, base + "/products", headers, envelope(z.array(priceProduct))),
  ]);
  if (config.data.brandId !== brandId) throw new CoreSyncReadError(502, "CORE_BRAND_MISMATCH");
  return { brandId, capturedAt: new Date().toISOString(), defaultPriceList: config.data.defaultPriceList, products: products.data };
}

const commercialProduct = priceProduct.extend({
  id:z.string().uuid().optional(),slug:z.string().optional(),updatedAt:z.string().datetime().optional(),
  description:z.string().nullable(),barcode:z.string().nullable(),sunatCode:z.string().nullable(),
  category:z.object({code:z.string(),name:z.string()}).nullable(),
  offer:z.object({unitPrice:z.number(),startsAt:z.string().nullable(),endsAt:z.string().nullable(),status:z.string()}).nullable(),
  merchandising:z.object({priority:z.number(),badges:z.array(z.object({code:z.string(),label:z.string().nullable(),active:z.boolean()}))}).nullable(),
  inventory:z.object({tracked:z.boolean().nullable(),availabilityOverride:z.string().nullable(),balances:z.array(z.object({locationCode:z.string(),locationName:z.string(),onHand:z.number(),reserved:z.number(),available:z.number()}))}),
});
async function readCommercialBrand(origin:string,brandId:string,headers:Record<string,string>){
  const base="/catalog-commercial/brands/"+encodeURIComponent(brandId);
  const [config,products]=await Promise.all([
    readSyncJson(origin,base+"/admin-configuration",headers,envelope(z.object({brandId:z.string(),defaultPriceList:z.object({code:z.string(),currency:z.string()}).nullable(),categories:z.array(z.object({id:z.string().uuid().optional(),code:z.string(),name:z.string(),slug:z.string(),status:z.string()})),inventoryLocations:z.array(directInventoryLocationSchema).optional(),badgeDefinitions:z.array(z.object({code:z.string(),label:z.string(),status:z.string(),kind:z.string().optional()}))}))),
    readSyncJson(origin,base+"/products",headers,envelope(z.array(commercialProduct))),
  ]);
  if(config.data.brandId!==brandId)throw new CoreSyncReadError(502,"CORE_BRAND_MISMATCH");
  return {...config.data,capturedAt:new Date().toISOString(),products:products.data};
}

const PROD_LOGIN_PATH = "/wooly-core-sync/login";
const PROD_SESSION_COOKIE = "wooly_core_prod_session";
const CORE_SESSION_COOKIE = "jung_admin_session";

function syncCookie(header: string | undefined, name: string): string | undefined {
  const matches = (header ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(name + "="));
  if (matches.length !== 1) return undefined;
  const value = matches[0].slice(name.length + 1);
  return value && /^[A-Za-z0-9._~%+-]+$/.test(value) ? value : undefined;
}

const loginInput = z.object({
  documentNumber: z.string().regex(/^\d{8}$/),
  password: z.string().min(1).max(512),
}).strict();

const APPLY_PATH = "/wooly-core-sync/apply";
const applyInput = z.object({
  confirmed: z.literal(true),
  selection: z.array(z.object({ entity: z.enum(["CATEGORY", "PRODUCT"]), code: z.string().min(1).max(200) }).strict()).min(1).max(250),
}).strict();

async function createSyncRecord(endpoint: string, headers: Record<string, string>, body: object) {
  const response = await fetch(PROD_CORE + endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Accept: "application/json", "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  // Always verify through the protected catalog, not an automatic retry.
  await response.body?.cancel();
  if (!response.ok) throw new CoreSyncReadError(502, "CORE_CREATE_HTTP_" + response.status);
}


const directSelection=z.object({selection:z.array(z.string().min(1).max(300)).min(1).max(1000),domain:z.enum(["PRICE","MERCHANDISING","COMMERCIAL"]).default("PRICE")}).strict();
const directConfirmation=z.object({planId:z.string().uuid(),confirmed:z.literal(true)}).strict();
const bulkPreviewResponse=z.object({changeSet:z.object({id:z.string().uuid(),brandId:z.string().uuid(),contractVersion:z.literal("catalog-bulk-edit.v2"),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),status:z.literal("UPDATE")}),preview:z.object({status:z.literal("UPDATE"),products:z.array(z.object({productId:z.string().uuid(),status:z.enum(["UPDATE","UNCHANGED"]),units:z.array(z.object({section:z.string(),key:z.string().nullable().optional(),status:z.enum(["UPDATE","UNCHANGED"])}))}))})});
const bulkApplyResponse=z.object({applicationId:z.string().uuid(),changeSetId:z.string().uuid(),appliedAt:z.string().datetime(),appliedUnits:z.number().int().nonnegative(),replayed:z.boolean()});
async function readDirectBrand(origin:string,brandId:string,headers:Record<string,string>){
  const [catalog,bulk]=await Promise.all([readCommercialBrand(origin,brandId,headers),readSyncJson(origin,"/catalog-bulk/brands/"+encodeURIComponent(brandId)+"/export",headers,canonicalBulkV2Schema)]);
  return {catalog,bulk};
}
async function postDirectCore<T extends z.ZodTypeAny>(endpoint:string,key:string,body:unknown,schema:T):Promise<z.infer<T>>{
  const response=await fetch(PROD_CORE+endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(60000),headers:{Accept:"application/json","Content-Type":"application/json","x-jung-core-write-key":key},body:JSON.stringify(body)});
  if(!response.ok){await response.body?.cancel();throw new CoreSyncReadError(response.status===409?409:502,"CORE_BULK_HTTP_"+response.status);}
  const raw=await response.text();
  if(Buffer.byteLength(raw)>8*1024*1024)throw new CoreSyncReadError(502,"CORE_BULK_RESPONSE_TOO_LARGE");
  return schema.parse(JSON.parse(raw));
}
const directDigest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
type DirectDomain="PRICE"|"MERCHANDISING"|"COMMERCIAL";
type DirectPlan=ReturnType<typeof buildDirectPriceDataset>|ReturnType<typeof buildDirectMerchandisingDataset>|ReturnType<typeof buildDirectCommercialDataset>;
const buildDirectPlan=(domain:DirectDomain,snapshot:z.infer<typeof directSnapshotSchema>,selection:string[]):DirectPlan=>domain==="PRICE"?buildDirectPriceDataset(snapshot,selection):domain==="MERCHANDISING"?buildDirectMerchandisingDataset(snapshot,selection):buildDirectCommercialDataset(snapshot,selection);
const expectedDirectUnits=(plan:DirectPlan,domain:DirectDomain):{productId:string;section:string;key?:string}[]=>"units" in plan?plan.units:plan.dataset.products.map(p=>({productId:p.productId,section:domain==="PRICE"?"pricing":"merchandising"}));
const planFingerprint=(plan:DirectPlan)=>directDigest({brand:plan.dataset.brandId,products:plan.dataset.products,rows:plan.rows});
function validateDirectDiff(result:z.infer<typeof bulkPreviewResponse>,plan:DirectPlan,domain:DirectDomain){
  const ids=new Set(plan.dataset.products.map(p=>p.productId)),actual=result.preview.products;
  const unitIdentity=(productId:string,section:string,key?:string|null)=>JSON.stringify([productId,section,section==="inventory-balance"?key??null:null]);
  const expected=expectedDirectUnits(plan,domain).map(u=>unitIdentity(u.productId,u.section,u.key)).sort();
  const updates=actual.flatMap(p=>p.units.filter(u=>u.status==="UPDATE").map(u=>unitIdentity(p.productId,u.section,u.key))).sort();
  if(result.changeSet.brandId!==plan.dataset.brandId||actual.length!==ids.size||new Set(actual.map(p=>p.productId)).size!==ids.size||actual.some(p=>!ids.has(p.productId)||p.status!=="UPDATE")||JSON.stringify(expected)!==JSON.stringify(updates))throw new CoreSyncReadError(409,"CORE_BULK_DIFF_UNEXPECTED");
}

// Exported for the existing isolated integration suite; runtime registration is unchanged.
export function coreSyncReadMiddleware(mode: string): Connect.NextHandleFunction {
  let applying = false;
  let directPlan: {id:string;session:string;expires:number;selection:string[];domain:DirectDomain;fingerprint:string;changeSetId:string;plan:DirectPlan}|undefined;
  let creationPlan: {id:string;session:string;expires:number;selection:string[];fingerprint:string;plan:ReturnType<typeof buildDirectCreationPlan>}|undefined;
  const prodWriteKey = process.env.WOOLY_CORE_PROD_WRITE_KEY?.trim() ||
    loadEnv(mode, REPO_ROOT, "WOOLY_CORE_PROD_WRITE_KEY").WOOLY_CORE_PROD_WRITE_KEY?.trim();

  return (req, res, next) => {
    const url = req.url ?? "";
    const route = url.split("?")[0];
    if (![CORE_SYNC_PATH, PRICE_SYNC_PATH, COMMERCIAL_SYNC_PATH, PROD_LOGIN_PATH, APPLY_PATH, DIRECT_PATH, DIRECT_PREVIEW_PATH, DIRECT_APPLY_PATH].includes(route)) return next();
    const send = (status: number, data: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(JSON.stringify(data));
    };
    const peer = req.socket.remoteAddress;
    const host = req.headers.host;
    const origin = req.headers.origin;
    if (
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer ?? "") ||
      !["localhost:8000", "127.0.0.1:8000"].includes(host ?? "") ||
      (origin !== undefined && origin !== "http://" + host) ||
      req.headers["sec-fetch-site"] === "cross-site" ||
      req.headers["x-wooly-sync"] !== "1"
    ) return send(403, { success: false, code: "CORE_SYNC_LOCAL_ONLY" });
    const isLogin = route === PROD_LOGIN_PATH;
    const isApply = route === APPLY_PATH;
    const directWrite = route === DIRECT_PREVIEW_PATH || route === DIRECT_APPLY_PATH;
    if (url !== route || req.method !== (isLogin || isApply || directWrite ? "POST" : "GET") ||
        ((isLogin || isApply || directWrite) && origin !== "http://" + host)) {
      return send(405, { success: false, code: "CORE_SYNC_METHOD_NOT_ALLOWED" });
    }
    const testToken = syncCookie(req.headers.cookie, CORE_SESSION_COOKIE);
    if (!testToken) return send(401, { success: false, code: "ADMIN_SESSION_REQUIRED" });
    void (async () => {
      try {
        const testHeaders = { Cookie: CORE_SESSION_COOKIE + "=" + testToken };
        const session = await readSyncJson(TEST_CORE, "/admin-auth/me", testHeaders, syncSession);
        const access = session.accesses.find(item => item.brand.slug === "wooly");
        if (!access) throw new CoreSyncReadError(403, "WOOLY_ACCESS_REQUIRED");
        if (isLogin) {
          if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) {
            throw new CoreSyncReadError(415, "CORE_SYNC_JSON_REQUIRED");
          }
          let body = "";
          for await (const chunk of req) {
            body += String(chunk);
            if (Buffer.byteLength(body) > 4096) throw new CoreSyncReadError(413, "CORE_SYNC_LOGIN_TOO_LARGE");
          }
          const parsed = loginInput.safeParse(JSON.parse(body));
          if (!parsed.success) throw new CoreSyncReadError(400, "CORE_SYNC_LOGIN_INVALID");
          const response = await fetch(PROD_CORE + "/admin-auth/login", {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
            headers: { Accept: "application/json", "Content-Type": "application/json", Origin: origin! },
            body: JSON.stringify({ documentType: "DNI", ...parsed.data }),
          });
          if (!response.ok) throw new CoreSyncReadError(response.status === 429 ? 429 : 401, "CORE_PROD_LOGIN_REJECTED");
          const token = syncCookie(response.headers.get("set-cookie") ?? undefined, CORE_SESSION_COOKIE);
          await response.body?.cancel();
          if (!token) throw new CoreSyncReadError(502, "CORE_PROD_SESSION_MISSING");
          const prodSession = await readSyncJson(PROD_CORE, "/admin-auth/me",
            { Cookie: CORE_SESSION_COOKIE + "=" + token }, syncSession);
          if (!prodSession.accesses.some(item => item.brand.slug === "wooly")) {
            throw new CoreSyncReadError(403, "CORE_PROD_WOOLY_ACCESS_REQUIRED");
          }
          // Separate HttpOnly cookie: never replace the existing TEST session.
          res.setHeader("Set-Cookie", PROD_SESSION_COOKIE + "=" + token +
            "; Path=/wooly-core-sync; HttpOnly; SameSite=Strict; Max-Age=1800");
          return send(200, { success: true });
        }
        const prodToken = syncCookie(req.headers.cookie, PROD_SESSION_COOKIE);
        if (!prodToken) return send(401, { success: false, code: "CORE_PROD_LOGIN_REQUIRED" });
        const prodHeaders = { Cookie: CORE_SESSION_COOKIE + "=" + prodToken };
        const prodSession = await readSyncJson(PROD_CORE, "/admin-auth/me", prodHeaders, syncSession);
        const prodAccess = prodSession.accesses.find(item => item.brand.slug === "wooly");
        if (!prodAccess) throw new CoreSyncReadError(403, "CORE_PROD_WOOLY_ACCESS_REQUIRED");

        if ([DIRECT_PATH,DIRECT_PREVIEW_PATH,DIRECT_APPLY_PATH].includes(route)) {
          if(access.brand.id!=="9c9db775-ad35-4f39-959c-d9c5ce9a123a"||prodAccess.brand.id!=="0bf6aa4e-0c5b-4010-8f7c-f8f0df477c5f"||![access.role,prodAccess.role].every(role=>["OWNER","ADMIN"].includes(role)))throw new CoreSyncReadError(403,"DIRECT_BRAND_OR_ROLE_DENIED");
          const snapshot=async()=>{
            const [test,production]=await Promise.all([readDirectBrand(TEST_CORE,access.brand.id,testHeaders),readDirectBrand(PROD_CORE,prodAccess.brand.id,prodHeaders)]);
            return directSnapshotSchema.parse({success:true,contract:"wooly-commercial-direct.v1",test,production});
          };
          if(route===DIRECT_PATH)return send(200,await snapshot());
          if(!prodWriteKey)throw new CoreSyncReadError(503,"CORE_PROD_WRITE_KEY_REQUIRED");
          if(applying)throw new CoreSyncReadError(409,"CORE_SYNC_ALREADY_RUNNING");
          applying=true;
          try{
            if(!/^application[/]json(?:;|$)/i.test(req.headers["content-type"]??""))throw new CoreSyncReadError(415,"CORE_SYNC_JSON_REQUIRED");
            let raw="";
            for await(const chunk of req){raw+=String(chunk);if(Buffer.byteLength(raw)>512*1024)throw new CoreSyncReadError(413,"DIRECT_BODY_TOO_LARGE");}
            const session=directDigest([testToken,prodToken]);
            if(route===DIRECT_PREVIEW_PATH){
              directPlan=undefined;creationPlan=undefined;
              const {selection,domain}=directSelection.parse(JSON.parse(raw));
              const current=await snapshot();
              if(domain==="COMMERCIAL"){
                const selected=compareDirectCommercial(current).filter(r=>selection.includes(r.key));
                if(selected.some(r=>r.field==="PRODUCT_CREATE")){
                  if(selected.some(r=>r.field!=="PRODUCT_CREATE"))throw new CoreSyncReadError(409,"DIRECT_CREATE_BATCH_SEPARATE");
                  const plan=buildDirectCreationPlan(current,selection);
                  creationPlan={id:randomUUID(),session,expires:Date.now()+5*60*1000,selection,fingerprint:directDigest(plan),plan};
                  return send(200,{success:true,writeAuthorized:true,kind:"CREATE",planId:creationPlan.id,expiresAt:new Date(creationPlan.expires).toISOString(),rows:plan.rows,summary:plan.summary});
                }
              }
              const plan=buildDirectPlan(domain,current,selection);
              const result=await postDirectCore("/catalog-bulk/brands/"+encodeURIComponent(prodAccess.brand.id)+"/preview",prodWriteKey,plan.dataset,bulkPreviewResponse);
              validateDirectDiff(result,plan,domain);
              directPlan={id:randomUUID(),session,expires:Date.now()+5*60*1000,selection,domain,fingerprint:planFingerprint(plan),changeSetId:result.changeSet.id,plan};
              return send(200,{success:true,writeAuthorized:true,planId:directPlan.id,changeSetId:directPlan.changeSetId,expiresAt:new Date(directPlan.expires).toISOString(),rows:plan.rows,summary:plan.summary});
            }
            const {planId}=directConfirmation.parse(JSON.parse(raw));
            if(creationPlan?.id===planId){
              const pending=creationPlan;
              if(pending.session!==session||pending.expires<=Date.now())throw new CoreSyncReadError(409,"DIRECT_PLAN_EXPIRED_OR_INVALID");
              creationPlan=undefined;
              const fresh=buildDirectCreationPlan(await snapshot(),pending.selection);
              if(directDigest(fresh)!==pending.fingerprint)throw new CoreSyncReadError(409,"DIRECT_PLAN_STALE");
              const completed:string[]=[];
              let currentCode="";
              try{
                for(const item of fresh.creates){
                  currentCode=item.body.code;
                  await createSyncRecord("/products",{"x-jung-core-write-key":prodWriteKey,Origin:origin!},item.body);
                  completed.push(item.body.code);
                }
                const after=await snapshot();
                if(!fresh.creates.every(item=>verifyDirectCreatedProduct(after,item)))throw new CoreSyncReadError(502,"DIRECT_CREATE_POST_APPLY_UNVERIFIED");
                return send(200,{success:true,verified:true,kind:"CREATE",operationId:pending.id,created:completed,summary:pending.plan.summary});
              }catch(error){
                const safe=error instanceof CoreSyncReadError?error:new CoreSyncReadError(502,"DIRECT_CREATE_UNCONFIRMED");
                return send(safe.status,{success:false,code:safe.code,completed,current:currentCode});
              }
            }
            const pending=directPlan;
            if(!pending||pending.id!==planId||pending.session!==session||pending.expires<=Date.now())throw new CoreSyncReadError(409,"DIRECT_PLAN_EXPIRED_OR_INVALID");
            directPlan=undefined;
            const current=await snapshot();
            const fresh=buildDirectPlan(pending.domain,current,pending.selection);
            if(planFingerprint(fresh)!==pending.fingerprint)throw new CoreSyncReadError(409,"DIRECT_PLAN_STALE");
            const receipt=await postDirectCore("/catalog-bulk/change-sets/"+encodeURIComponent(pending.changeSetId)+"/apply",prodWriteKey,{},bulkApplyResponse);
            if(receipt.changeSetId!==pending.changeSetId||receipt.appliedUnits!==expectedDirectUnits(pending.plan,pending.domain).length)throw new CoreSyncReadError(502,"DIRECT_APPLY_RECEIPT_UNVERIFIED");
            const after=await snapshot();
            const verified=pending.plan.dataset.products.every(expected=>{
              const actual=after.production.bulk.products.find(p=>p.productId===expected.productId);
              if(!actual)return false;
              if("units" in pending.plan){
                const selectedUnits=pending.plan.units.filter(u=>u.productId===expected.productId);
                return verifyDirectCommercialProduct(actual,expected,selectedUnits.map(u=>u.section),selectedUnits.filter(u=>u.section==="inventory-balance").map(u=>u.key!));
              }
              if(pending.domain==="MERCHANDISING")return verifyDirectMerchandisingProduct(actual,expected);
              const sort=(tiers:{minimumQuantity:number;unitPrice:number}[])=>[...tiers].sort((a,b)=>a.minimumQuantity-b.minimumQuantity);
              return actual.pricing.priceListId===expected.pricing.priceListId&&actual.pricing.value!==null&&expected.pricing.value!==null&&actual.pricing.value.offer===null&&JSON.stringify(sort(actual.pricing.value.tiers))===JSON.stringify(sort(expected.pricing.value.tiers))&&actual.content.baseVersionToken===expected.content.baseVersionToken&&actual.inventoryPolicy.baseVersionToken===expected.inventoryPolicy.baseVersionToken&&actual.merchandising.baseVersionToken===expected.merchandising.baseVersionToken&&JSON.stringify(actual.inventoryBalances.map(x=>[x.locationId,x.baseVersionToken]).sort())===JSON.stringify(expected.inventoryBalances.map(x=>[x.locationId,x.baseVersionToken]).sort());
            });
            if(!verified)return send(502,{success:false,code:"DIRECT_POST_APPLY_UNVERIFIED",changeSetId:receipt.changeSetId,applicationId:receipt.applicationId});
            return send(200,{success:true,verified:true,receipt,summary:pending.plan.summary});
          }catch(error){
            const safe=error instanceof CoreSyncReadError?error:new CoreSyncReadError(409,"DIRECT_OPERATION_BLOCKED_OR_UNCONFIRMED");
            return send(safe.status,{success:false,code:safe.code});
          }finally{applying=false;}
        }
        if (route === COMMERCIAL_SYNC_PATH) {
          if (access.brand.id !== "9c9db775-ad35-4f39-959c-d9c5ce9a123a" || prodAccess.brand.id !== "0bf6aa4e-0c5b-4010-8f7c-f8f0df477c5f") throw new CoreSyncReadError(403, "CORE_COMMERCIAL_BRAND_MISMATCH");
          const [test, production, sheet] = await Promise.all([
            readCommercialBrand(TEST_CORE, access.brand.id, testHeaders),
            readCommercialBrand(PROD_CORE, prodAccess.brand.id, prodHeaders),
            readSyncJson(TEST_CORE, "/catalog-bulk/brands/"+encodeURIComponent(access.brand.id)+"/google-sheets/original/commercial-snapshot", testHeaders, z.record(z.unknown())),
          ]);
          try {
            validateCommercialSheetSource(sheet, access.brand.id,
              serialized => createHash("sha256").update(serialized).digest("hex"));
          } catch (error) {
            const code = error instanceof Error && error.message === "CORE_SHEET_CONTRACT_INVALID"
              ? "CORE_SHEET_CONTRACT_INVALID" : "CORE_SHEET_INTEGRITY_INVALID";
            throw new CoreSyncReadError(502, code);
          }
          return send(200,{success:true,contract:"wooly-commercial-triangle.read.v1",readOnly:true,writeAuthorized:false,brand:"WOOLY",test,production,sheet});
        }
        if (route === PRICE_SYNC_PATH) {
          if (access.brand.id !== "9c9db775-ad35-4f39-959c-d9c5ce9a123a" ||
              prodAccess.brand.id !== "0bf6aa4e-0c5b-4010-8f7c-f8f0df477c5f") {
            throw new CoreSyncReadError(403, "CORE_PRICE_BRAND_MISMATCH");
          }
          const [test, production] = await Promise.all([
            readPriceBrand(TEST_CORE, access.brand.id, testHeaders),
            readPriceBrand(PROD_CORE, prodAccess.brand.id, prodHeaders),
          ]);
          return send(200, { success: true, contract: "wooly-commercial-prices.read.v1",
            readOnly: true, writeAuthorized: false, brand: "WOOLY", test, production });
        }
        const [test, production] = await Promise.all([
          readSyncBrand(TEST_CORE, access.brand.id, testHeaders),
          readSyncBrand(PROD_CORE, prodAccess.brand.id, prodHeaders),
        ]);
        if (isApply) {
          if (!["OWNER", "ADMIN"].includes(access.role) || !["OWNER", "ADMIN"].includes(prodAccess.role))
            throw new CoreSyncReadError(403, "CORE_SYNC_WRITE_ROLE_REQUIRED");
          if (applying) throw new CoreSyncReadError(409, "CORE_SYNC_ALREADY_RUNNING");
          applying = true;
          const completed: string[] = [];
          let current = "";
          try {
            if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? ""))
              throw new CoreSyncReadError(415, "CORE_SYNC_JSON_REQUIRED");
            let body = "";
            for await (const chunk of req) {
              body += String(chunk);
              if (Buffer.byteLength(body) > 65536) throw new CoreSyncReadError(413, "CORE_SYNC_SELECTION_TOO_LARGE");
            }
            const input = applyInput.parse(JSON.parse(body));
            const keys = input.selection.map(item => item.entity + ":" + item.code);
            if (new Set(keys).size !== keys.length) throw new CoreSyncReadError(400, "CORE_SYNC_DUPLICATE_SELECTION");
            const cats = input.selection.filter(item => item.entity === "CATEGORY");
            const products = input.selection.filter(item => item.entity === "PRODUCT");
            if (products.length && !prodWriteKey) throw new CoreSyncReadError(503, "CORE_PROD_WRITE_KEY_REQUIRED");
            const selectedCats = cats.map(item => {
              const found = test.categories.filter(row => row.code === item.code);
              if (found.length !== 1 || production.categories.some(row => row.code === item.code || row.slug === found[0].slug))
                throw new CoreSyncReadError(409, "CORE_SYNC_CATEGORY_CHANGED");
              return found[0];
            });
            const selectedProducts = products.map(item => {
              const found = test.products.filter(row => row.code === item.code);
              if (found.length !== 1 || production.products.some(row => row.code === item.code || row.slug === found[0].slug))
                throw new CoreSyncReadError(409, "CORE_SYNC_PRODUCT_CHANGED");
              const row = found[0];
              if (!row.code || !row.category || row.barcode === undefined || row.sunatCode === undefined || row.sku === undefined)
                throw new CoreSyncReadError(409, "CORE_SYNC_PRODUCT_IDENTITY_INCOMPLETE");
              const sourceCat = test.categories.find(cat => cat.id === row.category!.id && cat.code === row.category!.code);
              if (!sourceCat || (!production.categories.some(cat => cat.code === sourceCat.code) &&
                  !selectedCats.some(cat => cat.code === sourceCat.code)))
                throw new CoreSyncReadError(409, "CORE_SYNC_SELECT_CATEGORY_FIRST");
              return row;
            });
            const categoryIds = new Map(production.categories.map(row => [row.code, row.id]));
            for (const row of selectedCats) {
              current = "CATEGORY:" + row.code;
              await createSyncRecord("/catalog-commercial/brands/" + encodeURIComponent(prodAccess.brand.id) + "/categories",
                { ...prodHeaders, Origin: origin! },
                { code: row.code, name: row.name, slug: row.slug, status: row.status,
                  description: row.description ?? undefined, commercialLabel: row.commercialLabel,
                  icon: row.icon, accentColor: row.accentColor, priority: row.priority });
              const verified = await readSyncBrand(PROD_CORE, prodAccess.brand.id, prodHeaders);
              const match = verified.categories.find(cat => cat.code === row.code && cat.slug === row.slug && cat.name === row.name);
              if (!match) throw new CoreSyncReadError(502, "CORE_SYNC_CATEGORY_UNVERIFIED");
              categoryIds.set(row.code, match.id);
              completed.push(current);
            }
            for (const row of selectedProducts) {
              current = "PRODUCT:" + row.code;
              const categoryId = categoryIds.get(row.category!.code);
              if (!categoryId) throw new CoreSyncReadError(409, "CORE_SYNC_CATEGORY_REQUIRED");
              await createSyncRecord("/products", { "x-jung-core-write-key": prodWriteKey!, Origin: origin! },
                { code: row.code, name: row.name, slug: row.slug, description: row.description ?? undefined,
                  barcode: row.barcode, sunatCode: row.sunatCode, sku: row.sku,
                  brandId: prodAccess.brand.id, categoryId, status: "DRAFT" });
              const verified = await readSyncBrand(PROD_CORE, prodAccess.brand.id, prodHeaders);
              const match = verified.products.find(product => product.code === row.code && product.category?.id === categoryId &&
                product.slug === row.slug && product.status === "DRAFT");
              if (!match) throw new CoreSyncReadError(502, "CORE_SYNC_PRODUCT_UNVERIFIED");
              completed.push(current);
            }
            return send(200, { success: true, completed });
          } catch (error) {
            const safe = error instanceof CoreSyncReadError ? error : new CoreSyncReadError(502, "CORE_SYNC_APPLY_UNCONFIRMED");
            return send(safe.status, { success: false, code: safe.code, completed, current });
          } finally { applying = false; }
        }
        send(200, { success: true, contract: "wooly-core-sync.read.v1",
          readOnly: true, brand: "wooly", test, production });
      } catch (error) {
        const safe = error instanceof CoreSyncReadError ? error :
          new CoreSyncReadError(502, "CORE_SYNC_READ_FAILED");
        send(safe.status, { success: false, code: safe.code });
      }
    })();
  };
}

export function woolyAdminDevMount(): Plugin {
  let admin: ViteDevServer | undefined;

  return {
    name: "wooly:admin-dev-mount",

    /* Solo `vite` (dev). Nunca en build, preview ni Vitest. */
    apply(_config, env) {
      return env.command === "serve" && !env.isPreview && env.mode !== "test" && !process.env.VITEST;
    },

    async configureServer(server) {
      const httpServer = server.httpServer;

      if (!httpServer) {
        throw new Error("[wooly] Wooly Admin requiere el servidor HTTP de Wooly Público (no compatible con middlewareMode).");
      }

      admin = await createServer({
        configFile: ADMIN_CONFIG_FILE,
        mode: server.config.mode,
        logLevel: server.config.logLevel,
        clearScreen: false,
        server: {
          middlewareMode: true,
          hmr: {
            server: httpServer,
            overlay: false,
          },
        },
      });

      const adminMiddleware: Connect.NextHandleFunction = (req, res, next) => {
        const url = req.url ?? "/";

        if (!admin || !ADMIN_PATH.test(url)) {
          return next();
        }

        /* "/admin" y "/admin?x" se resuelven como la raíz de la base "/admin/". */
        if (url === "/admin" || url.startsWith("/admin?") || url.startsWith("/admin#")) {
          req.url = ADMIN_BASE + url.slice("/admin".length);
        }

        return admin.middlewares(req, res, next);
      };

      /* Registrado antes de los middlewares internos de Público (incluido su fallback SPA). */
      server.middlewares.use(coreSyncReadMiddleware(server.config.mode));
      server.middlewares.use(adminMiddleware);

      httpServer.once("close", () => {
        void admin?.close();
      });

      server.config.logger.info("  ➜  Wooly Admin: montado en /admin (mismo puerto, HMR propio)", {
        timestamp: true,
      });
    },
  };
}
