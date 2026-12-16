import { z } from "zod";

export const MASTER_WORKBOOK = "1lcXoyQqN5bxsogVs8LYtvPJ2eQwf1MereI8ocPBOxX0";
export const RECONCILIATION_CONTRACT = "commercial-reconciliation.v1";
const brandIds = { test: "9c9db775-ad35-4f39-959c-d9c5ce9a123a", production: "0bf6aa4e-0c5b-4010-8f7c-f8f0df477c5f" } as const;
// WOOLY-COMMERCIAL-SYNC-02C.4B: explicit read-only mapping; never infer equivalence from currency alone.
const priceListMapping = Object.freeze({test:"WOOLY-PEN-TEST",production:"WOOLY-DEFAULT",currency:"PEN"});
type ListIdentity = {code:string;currency:string}|null;
function homologatedPriceLists(test:ListIdentity,production:ListIdentity):boolean {
  return test?.code===priceListMapping.test && production?.code===priceListMapping.production &&
    test.currency===priceListMapping.currency && production.currency===priceListMapping.currency;
}
const tier = z.object({ minimumQuantity: z.number().int().positive(), unitPrice: z.number().finite().nonnegative() });
const product = z.object({ code: z.string().nullable(), name: z.string(), status: z.string(), category: z.object({code:z.string()}).nullable(), pricing:z.object({currency:z.string().nullable(),tiers:z.array(tier)}) });
const environment = z.object({brandId:z.string(),capturedAt:z.string().datetime(),defaultPriceList:z.object({code:z.string().min(1),currency:z.string()}).nullable(),products:z.array(product)});
export const snapshotSchema = z.object({ success:z.literal(true),contract:z.literal("wooly-commercial-prices.read.v1"),readOnly:z.literal(true),writeAuthorized:z.literal(false),brand:z.literal("WOOLY"),test:environment,production:environment }).superRefine((s,ctx)=>{
  for(const key of ["test","production"] as const) if(s[key].brandId!==brandIds[key]) ctx.addIssue({code:"custom",path:[key,"brandId"],message:"CORE_PRICE_BRAND_MISMATCH"});
});
export type PriceSnapshot = z.infer<typeof snapshotSchema>;
type Product = z.infer<typeof product>;
export type PriceStatus = "MATCH"|"MISSING_IN_PRODUCTION"|"DIFFERENT_VALUE"|"PRODUCTION_ONLY"|"MISSING_IN_TEST"|"PROTECTED_CONFLICT"|"BLOCKED";
export type PriceRow = { key:string; code:string; name:string; category:string; quantity:number|null; test:number|null; production:number|null; status:PriceStatus; reasons:string[]; executable:false };
const protectedCodes = new Set(["CT-554","CT-533","CT-554-03"]);
const validCode = (code:string|null):code is string => !!code && code.trim()===code;
const cents = (n:number) => Math.round(n*100);
const validMoney = (n:number) => Number.isSafeInteger(cents(n)) && Math.abs(n*100-cents(n))<0.000001;
function index(rows:Product[]) {
  const result=new Map<string,Product[]>();
  for(const row of rows) if(validCode(row.code)) result.set(row.code,[...(result.get(row.code)??[]),row]);
  return result;
}
export function comparePrices(input:PriceSnapshot):PriceRow[] {
  const s=snapshotSchema.parse(input), t=index(s.test.products), p=index(s.production.products);
  const out:PriceRow[]=[];
  const sameList=!!s.test.defaultPriceList && !!s.production.defaultPriceList && s.test.defaultPriceList.code===s.production.defaultPriceList.code && s.test.defaultPriceList.currency==="PEN" && s.production.defaultPriceList.currency==="PEN";
  for(const [side,rows] of [["TEST",s.test.products],["PROD",s.production.products]] as const)
    rows.forEach((r,i)=>{if(!validCode(r.code))out.push({key:JSON.stringify([side,i]),code:r.code??"Sin código",name:r.name,category:r.category?.code??"",quantity:null,test:null,production:null,status:"BLOCKED",reasons:["IDENTITY_INVALID"],executable:false});});
  for(const code of [...new Set([...t.keys(),...p.keys()])].sort()){
    const ts=t.get(code)??[],ps=p.get(code)??[],a=ts[0],b=ps[0],r=a??b;
    const reasons:string[]=[];
    if(ts.length>1||ps.length>1) reasons.push("IDENTITY_DUPLICATE");
    if(!sameList) reasons.push("PRICE_LIST_UNVERIFIED");
    if(a&&b&&(!a.category||!b.category||a.category.code!==b.category.code)) reasons.push("CATEGORY_MISMATCH");
    for(const v of [a,b]) if(v && (new Set(v.pricing.tiers.map(x=>x.minimumQuantity)).size!==v.pricing.tiers.length || v.pricing.tiers.some(x=>!validMoney(x.unitPrice)) || (v.pricing.tiers.length>0&&v.pricing.currency!=="PEN"))) reasons.push("INVALID_PRICING");
    const common={code,name:r.name,category:r.category?.code??"",executable:false as const};
    if(reasons.length){out.push({...common,key:JSON.stringify([code,null]),quantity:null,test:null,production:null,status:"BLOCKED",reasons});continue;}
    const quantities=[...new Set([...(a?.pricing.tiers??[]),...(b?.pricing.tiers??[])].map(x=>x.minimumQuantity))].sort((x,y)=>x-y);
    for(const q of quantities.length?quantities:[null]){
      const tv=a?.pricing.tiers.find(x=>x.minimumQuantity===q)?.unitPrice??null;
      const pv=b?.pricing.tiers.find(x=>x.minimumQuantity===q)?.unitPrice??null;
      let status:PriceStatus=tv===null&&pv===null?"MISSING_IN_TEST":tv!==null&&pv!==null&&cents(tv)===cents(pv)?"MATCH":!a?"PRODUCTION_ONLY":tv===null?"MISSING_IN_TEST":pv===null?"MISSING_IN_PRODUCTION":"DIFFERENT_VALUE";
      const why=["MASTER_SHEET_NOT_VERIFIED"];
      if(!b){status="BLOCKED";why.push("PRODUCT_MISSING_IN_PRODUCTION");}
      if(status!=="MATCH"&&protectedCodes.has(code)){status="PROTECTED_CONFLICT";why.push("PROTECTED_PRODUCT");}
      out.push({...common,key:JSON.stringify([code,q]),quantity:q,test:tv,production:pv,status,reasons:why});
    }
  }
  return out;
}
export async function readPriceSnapshot():Promise<PriceSnapshot>{
  const response=await fetch("/wooly-core-sync/prices",{method:"GET",credentials:"same-origin",cache:"no-store",headers:{"X-Wooly-Sync":"1",Accept:"application/json"},signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw new Error("COMMERCIAL_READ_HTTP_"+response.status);
  return snapshotSchema.parse(await response.json());
}
export function reviewReport(snapshot:PriceSnapshot,selection:readonly string[]){
  const rows=comparePrices(snapshot);
  const keys=new Set(selection);
  return {contract:RECONCILIATION_CONTRACT,domain:"PRICE",mode:"READ_ONLY",writeAuthorized:false,applicable:false,writesExecuted:0,masterWorkbook:MASTER_WORKBOOK,masterSheetStatus:"NOT_EVALUATED",sources:{test:{brandId:snapshot.test.brandId,capturedAt:snapshot.test.capturedAt,defaultPriceList:snapshot.test.defaultPriceList},production:{brandId:snapshot.production.brandId,capturedAt:snapshot.production.capturedAt,defaultPriceList:snapshot.production.defaultPriceList}},items:rows.filter(r=>keys.has(r.key))} as const;
}

/** Triangular review. The original source is authenticated and hashed by the local middleware. */
const cell=z.union([z.string(),z.number(),z.boolean(),z.null()]);
const categories=["flores","peluches","papeles","cajas","cintas","globos","accesorios","llaveros","hotwheels"] as const;
const cat=z.enum(categories);
const sheetRow=z.object({gid:z.number().int(),rowNumber:z.number().int().min(2),category:cat,code:z.string().nullable(),rawCode:cell,name:cell,description:cell,barcode:cell,sunatCode:cell,prices:z.array(z.object({minimumQuantity:z.number().int().positive(),value:cell})),offer:cell,inventory:z.array(z.object({header:z.string(),value:cell})),priority:cell,badges:cell,duplicateCode:z.boolean(),identityConflict:z.boolean(),issues:z.array(z.string())});
const sheetTab=z.object({gid:z.number().int(),title:z.string(),category:cat,priceScales:z.array(z.object({minimumQuantity:z.number().int().positive(),header:z.string()})),commercialColumns:z.object({description:z.boolean(),barcode:z.boolean(),sunatCode:z.boolean()}),offerColumnPresent:z.boolean(),inventoryColumns:z.array(z.string()),rows:z.array(sheetRow)});
const extendedProduct=product.extend({id:z.string().uuid().optional(),slug:z.string().optional(),updatedAt:z.string().datetime().optional(),description:z.string().nullable(),barcode:z.string().nullable(),sunatCode:z.string().nullable(),category:z.object({code:z.string(),name:z.string()}).nullable(),offer:z.object({unitPrice:z.number(),startsAt:z.string().nullable(),endsAt:z.string().nullable(),status:z.string()}).nullable(),merchandising:z.object({priority:z.number(),badges:z.array(z.object({code:z.string(),label:z.string().nullable(),active:z.boolean()}))}).nullable(),inventory:z.object({tracked:z.boolean().nullable(),availabilityOverride:z.string().nullable(),balances:z.array(z.object({locationCode:z.string(),locationName:z.string(),onHand:z.number(),reserved:z.number(),available:z.number()}))})});
export const directInventoryLocationSchema=z.object({id:z.string().uuid(),code:z.string().min(1),name:z.string().min(1),status:z.string(),countsForPublicCatalog:z.boolean()});
const extendedEnv=environment.extend({products:z.array(extendedProduct),inventoryLocations:z.array(directInventoryLocationSchema).optional(),categories:z.array(z.object({id:z.string().uuid().optional(),code:z.string(),name:z.string(),slug:z.string(),status:z.string()})),badgeDefinitions:z.array(z.object({code:z.string(),label:z.string(),status:z.string(),kind:z.string().optional()}))});
export const triangleSchema=z.object({success:z.literal(true),contract:z.literal("wooly-commercial-triangle.read.v1"),readOnly:z.literal(true),writeAuthorized:z.literal(false),brand:z.literal("WOOLY"),test:extendedEnv,production:extendedEnv,sheet:z.object({contract:z.literal("wooly-commercial-source.v1"),mode:z.literal("READ_ONLY"),writeAuthorized:z.literal(false),applyAvailable:z.literal(false),brand:z.object({id:z.literal(brandIds.test),slug:z.literal("wooly")}),source:z.object({kind:z.literal("GOOGLE_SHEETS_ORIGINAL"),environment:z.literal("test"),reference:z.string().regex(/^[a-f0-9]{64}$/)}),capturedAt:z.string().datetime(),integrity:z.object({algorithm:z.literal("SHA-256"),scope:z.string(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/)}),tabs:z.array(sheetTab).length(9)})}).superRefine((v,ctx)=>{
  const fail=(message:string)=>ctx.addIssue({code:"custom",message});
  if(v.test.brandId!==brandIds.test||v.production.brandId!==brandIds.production)fail("BRAND_MISMATCH");
  if(new Set(v.sheet.tabs.map(t=>t.category)).size!==9||new Set(v.sheet.tabs.map(t=>t.gid)).size!==9)fail("INCOMPLETE_TABS");
  for(const t of v.sheet.tabs)if(t.rows.some(r=>r.gid!==t.gid||r.category!==t.category)||new Set(t.rows.map(r=>r.rowNumber)).size!==t.rows.length)fail("SHEET_ROW_MISMATCH");
});
export type TriangleSnapshot=z.infer<typeof triangleSchema>;
export type Domain="PRICE"|"PRODUCT"|"CATEGORY"|"OFFER"|"INVENTORY"|"PRIORITY"|"BADGE";
type Value={state:"PRESENT"|"EMPTY"|"ABSENT"|"NOT_REPRESENTED"|"INVALID";value:unknown};
export type CommercialRow={key:string;code:string;category:string;domain:Domain;field:string;sheet:Value;test:Value;production:Value;status:string;reasons:string[];executable:false};
const absent:Value={state:"ABSENT",value:null};
const unrepresented:Value={state:"NOT_REPRESENTED",value:null};
const val=(value:unknown):Value=>value===undefined?absent:value===null||value===""?{state:"EMPTY",value:null}:{state:"PRESENT",value};
const money=(value:unknown):Value=>{
  if(value===null||value===undefined||value==="")return val(value);
  const n=typeof value==="number"?value:typeof value==="string"&&/^\d+(\.\d{1,2})?$/.test(value.trim())?Number(value):NaN;
  return Number.isFinite(n)&&n>=0&&validMoney(n)?val(cents(n)/100):{state:"INVALID",value};
};
const norm=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g,"");
const eq=(a:Value,b:Value)=>a.state===b.state&&JSON.stringify(a.value)===JSON.stringify(b.value);
const identity=(v:string)=>v.normalize("NFC").toUpperCase();
export function compareCommercial(input:TriangleSnapshot):CommercialRow[]{
  const s=triangleSchema.parse(input),out:CommercialRow[]=[];
  const ss=s.sheet.tabs.flatMap(t=>t.rows);
  const group=<T extends {code:string|null}>(rows:T[])=>{const m=new Map<string,T[]>();for(const r of rows)if(validCode(r.code))m.set(r.code,[...(m.get(r.code)??[]),r]);return m;};
  const si=group(ss),ti=group(s.test.products),pi=group(s.production.products);
  const codes=[...new Set([...si.keys(),...ti.keys(),...pi.keys()])].sort();
  const collisions=new Map<string,number>();for(const c of codes)collisions.set(identity(c),(collisions.get(identity(c))??0)+1);
  function add(code:string,category:string,domain:Domain,field:string,a:Value,b:Value,c:Value,reasons:string[]=[]){
    let status=eq(a,b)&&eq(b,c)?"MATCH":a.state==="INVALID"||b.state==="INVALID"||c.state==="INVALID"?"INVALID_VALUE":a.state==="NOT_REPRESENTED"?"NOT_REPRESENTED":a.state==="ABSENT"?"MISSING_IN_SHEET":b.state==="ABSENT"&&c.state==="ABSENT"?"SHEET_ONLY":b.state==="ABSENT"?"MISSING_IN_TEST":c.state==="ABSENT"?"MISSING_IN_PRODUCTION":!eq(a,b)?"SOURCE_DIVERGENCE":"DIFFERENT_VALUE";
    if(reasons.length)status="BLOCKED";
    if(status!=="MATCH"&&protectedCodes.has(code)){status="PROTECTED_CONFLICT";reasons=[...reasons,"PROTECTED_PRODUCT"];}
    out.push({key:JSON.stringify([code,domain,field]),code,category,domain,field,sheet:a,test:b,production:c,status,reasons,executable:false});
  }
  for(const [side,rows] of [["SHEET",ss],["TEST",s.test.products],["PROD",s.production.products]] as const)
    rows.forEach((r,i)=>{if(!validCode(r.code))add("Sin código "+side+" "+i,"","PRODUCT","identity",absent,absent,absent,["IDENTITY_INVALID"]);});
  for(const code of codes){
    const a=si.get(code)??[],b=ti.get(code)??[],c=pi.get(code)??[],x=a[0],y=b[0],z=c[0];
    const category=x?.category??y?.category?.code??z?.category?.code??"";
    if(a.length>1||b.length>1||c.length>1||collisions.get(identity(code))!==1||a.some(r=>r.identityConflict||r.duplicateCode||r.issues.length)){
      add(code,category,"PRODUCT","identity",val(a),val(b.map(r=>r.code)),val(c.map(r=>r.code)),["IDENTITY_CONFLICT"]);continue;
    }
    const tab=s.sheet.tabs.find(t=>t.category===x?.category);
    const source=(field:"name"|"description"|"barcode"|"sunatCode")=>!x?absent:field!=="name"&&!tab?.commercialColumns[field]?unrepresented:val(x[field]);
    for(const field of ["name","description","barcode","sunatCode"] as const)add(code,category,"PRODUCT",field,source(field),val(y?.[field]),val(z?.[field]));
    const catValue=(v:typeof y)=>v?val(v.category?norm(v.category.name):null):absent;
    add(code,category,"CATEGORY","assignment",x?val(x.category):absent,catValue(y),catValue(z));
    const listOk=homologatedPriceLists(s.test.defaultPriceList,s.production.defaultPriceList);
    const priceIssues=(!listOk?["PRICE_LIST_UNVERIFIED"]:[]).concat([y,z].some(r=>r&&(new Set(r.pricing.tiers.map(t=>t.minimumQuantity)).size!==r.pricing.tiers.length||(r.pricing.tiers.length>0&&r.pricing.currency!=="PEN")))?["INVALID_PRICING"]:[],x&&new Set(x.prices.map(t=>t.minimumQuantity)).size!==x.prices.length?["SHEET_SCALE_DUPLICATE"]:[]);
    const quantities=[...new Set([...(x?.prices??[]),...(y?.pricing.tiers??[]),...(z?.pricing.tiers??[])].map(t=>t.minimumQuantity))].sort((a,b)=>a-b);
    for(const q of quantities)add(code,category,"PRICE",q+"u",x?tab?.priceScales.some(t=>t.minimumQuantity===q)?money(x.prices.find(t=>t.minimumQuantity===q)?.value):unrepresented:absent,money(y?.pricing.tiers.find(t=>t.minimumQuantity===q)?.unitPrice),money(z?.pricing.tiers.find(t=>t.minimumQuantity===q)?.unitPrice),priceIssues);
    add(code,category,"OFFER","unitPrice",x?tab?.offerColumnPresent?money(x.offer):unrepresented:absent,y?money(y.offer?.unitPrice??null):absent,z?money(z.offer?.unitPrice??null):absent,["OFFER_VALIDITY_NOT_HOMOLOGATED"]);
    add(code,category,"INVENTORY","balances",x?val(x.inventory):absent,val(y?.inventory),val(z?.inventory),["INVENTORY_LOCATION_MAPPING_REQUIRED"]);
    add(code,category,"PRIORITY","priority",val(x?.priority),y?val(y.merchandising?.priority??null):absent,z?val(z.merchandising?.priority??null):absent);
    add(code,category,"BADGE","assignments",val(x?.badges),y?val(y.merchandising?.badges??[]):absent,z?val(z.merchandising?.badges??[]):absent,["BADGE_ENCODING_NOT_HOMOLOGATED"]);
  }
  for(const category of categories){
    const a=s.test.categories.filter(c=>norm(c.name)===category),b=s.production.categories.filter(c=>norm(c.name)===category);
    add("@CATEGORY:"+category,category,"CATEGORY","definition",val(category),a.length===1?val(norm(a[0].name)):absent,b.length===1?val(norm(b[0].name)):absent,a.length>1||b.length>1?["CATEGORY_IDENTITY_CONFLICT"]:[]);
  }
  return out;
}
export async function readCommercialSnapshot():Promise<TriangleSnapshot>{
  const response=await fetch("/wooly-core-sync/commercial",{method:"GET",credentials:"same-origin",cache:"no-store",headers:{"X-Wooly-Sync":"1",Accept:"application/json"},signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw new Error("COMMERCIAL_READ_HTTP_"+response.status);
  return triangleSchema.parse(await response.json());
}
export function commercialReport(snapshot:TriangleSnapshot,selected:readonly string[]){
  const keys=new Set(selected);
  return {contract:RECONCILIATION_CONTRACT,mode:"READ_ONLY",policy:"DENY_ONLY",writeAuthorized:false,applicable:false,writesExecuted:0,masterWorkbook:MASTER_WORKBOOK,sources:{sheet:{capturedAt:snapshot.sheet.capturedAt,integrity:snapshot.sheet.integrity,reference:snapshot.sheet.source.reference},test:{brandId:snapshot.test.brandId,capturedAt:snapshot.test.capturedAt},production:{brandId:snapshot.production.brandId,capturedAt:snapshot.production.capturedAt}},items:compareCommercial(snapshot).filter(r=>keys.has(r.key))} as const;
}

// Validate the exact CORE source contract before returning any source data.
export function validateCommercialSheetSource(sheet: Record<string, unknown>, brandId: string, sha256: (serialized: string) => string): void {
  const { capturedAt, integrity, ...payload } = sheet;
  const digest = (value: unknown) => sha256(JSON.stringify(value));
  const proof = z.object({
    algorithm: z.literal("SHA-256"),
    scope: z.literal("JSON.stringify(payload sin capturedAt ni integrity)"),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  }).safeParse(integrity);
  const source = z.object({
    contract: z.literal("wooly-commercial-source.v1"), mode: z.literal("READ_ONLY"),
    writeAuthorized: z.literal(false), applyAvailable: z.literal(false),
    brand: z.object({ id: z.literal(brandId), slug: z.literal("wooly") }),
    source: z.object({
      kind: z.literal("GOOGLE_SHEETS_ORIGINAL"), environment: z.literal("test"),
      reference: z.literal(digest(MASTER_WORKBOOK)),
    }),
  }).safeParse(payload);
  if (!source.success) throw new Error("CORE_SHEET_CONTRACT_INVALID");
  if (!proof.success || !z.string().datetime().safeParse(capturedAt).success ||
      digest(payload) !== proof.data.fingerprint) {
    throw new Error("CORE_SHEET_INTEGRITY_INVALID");
  }
}

/** 02D: deterministic, non-executable price recovery projection. */
const recoveryExcluded = new Set(["LFR164-1","TRV001"]);
export function projectRecovery(input:TriangleSnapshot) {
  const s=triangleSchema.parse(input);
  if(!homologatedPriceLists(s.test.defaultPriceList,s.production.defaultPriceList)) throw new Error("PRICE_LIST_UNVERIFIED");
  const source=s.sheet.tabs.flatMap(t=>t.rows);
  const rows=compareCommercial(s);
  const exclusions:{code:string;field:string;reasons:string[]}[]=[];
  const items:{code:string;category:string;productId:string;minimumQuantity:number;unitPriceMinor:number;currency:"PEN";source:{gid:number;rowNumber:number;sheetPrice:number;testPrice:number};destination:{updatedAt:string;status:string;existingTiers:{minimumQuantity:number;unitPrice:number}[];scaleMustBeAbsent:true};executable:false}[]=[];
  for(const r of rows) {
    if(r.domain==="PRODUCT"&&r.field==="identity") {
      exclusions.push({code:r.code,field:r.field,reasons:r.reasons});continue;
    }
    if(r.domain!=="PRICE"||r.status==="MATCH")continue;
    const reasons=[...r.reasons];
    const a=source.filter(x=>x.code===r.code),b=s.test.products.filter(x=>x.code===r.code),c=s.production.products.filter(x=>x.code===r.code);
    if(r.status!=="MISSING_IN_PRODUCTION")reasons.push(r.status);
    if(r.sheet.state!=="PRESENT"||r.test.state!=="PRESENT"||r.production.state!=="ABSENT"||typeof r.sheet.value!=="number"||r.sheet.value<=0||r.sheet.value!==r.test.value||!validMoney(r.sheet.value))reasons.push("SOURCE_PRICE_NOT_CONFIRMED");
    if(protectedCodes.has(r.code))reasons.push("PROTECTED_PRODUCT");
    if(recoveryExcluded.has(r.code))reasons.push("EXPLICIT_QUARANTINE");
    if(a.length!==1||b.length!==1||c.length!==1)reasons.push("IDENTITY_NOT_UNIQUE");
    const x=a[0],y=b[0],z=c[0];
    if(x?.identityConflict||x?.duplicateCode||x?.issues.length)reasons.push("SOURCE_IDENTITY_CONFLICT");
    if(!x||!y?.category||!z?.category||norm(x.category)!==norm(y.category.name)||norm(x.category)!==norm(z.category.name))reasons.push("CATEGORY_MISMATCH");
    if(y?.status==="ARCHIVED"||z?.status==="ARCHIVED")reasons.push("ARCHIVED_PRODUCT");
    for(const field of ["barcode","sunatCode"] as const) {
      const values=[x?.[field],y?.[field],z?.[field]].filter(v=>v!=null&&v!=="").map(v=>String(v).trim());
      if(new Set(values).size>1)reasons.push(field.toUpperCase()+"_MISMATCH");
    }
    if(!z?.id||!z.updatedAt||s.production.products.filter(p=>p.id===z.id).length!==1)reasons.push("DESTINATION_ID_UNVERIFIED");
    const q=/^\d+u$/.test(r.field)?Number(r.field.slice(0,-1)):NaN;
    if(!Number.isSafeInteger(q)||q<=0||z?.pricing.tiers.some(t=>t.minimumQuantity===q))reasons.push("DESTINATION_SCALE_UNVERIFIED");
    if(reasons.length){exclusions.push({code:r.code,field:r.field,reasons:[...new Set(reasons)]});continue;}
    if(!x||!y||!z?.id||!z.updatedAt||typeof r.sheet.value!=="number")throw new Error("RECOVERY_INVARIANT");
    items.push({code:r.code,category:r.category,productId:z.id,minimumQuantity:q,unitPriceMinor:cents(r.sheet.value),currency:"PEN",source:{gid:x.gid,rowNumber:x.rowNumber,sheetPrice:r.sheet.value,testPrice:Number(r.test.value)},destination:{updatedAt:z.updatedAt,status:z.status,existingTiers:[...z.pricing.tiers].sort((a,b)=>a.minimumQuantity-b.minimumQuantity),scaleMustBeAbsent:true},executable:false});
  }
  items.sort((a,b)=>a.code<b.code?-1:a.code>b.code?1:a.minimumQuantity-b.minimumQuantity);
  const keys=items.map(i=>JSON.stringify([i.productId,i.minimumQuantity]));
  if(new Set(keys).size!==keys.length)throw new Error("DUPLICATE_RECOVERY_OPERATION");
  const products=new Set(items.map(i=>i.code));
  const priced=new Set(s.production.products.filter(p=>p.pricing.tiers.length).map(p=>p.code));
  const tiers=s.production.products.reduce((n,p)=>n+p.pricing.tiers.length,0);
  return {contract:"wooly-price-recovery.preview.v1",mode:"READ_ONLY",policy:"DENY_ONLY",applicable:false,writeAuthorized:false,writesExecuted:0,destination:{environment:"production",brandId:s.production.brandId,priceList:priceListMapping.production,currency:"PEN"},summary:{products:products.size,scales:items.length,unitScales:items.filter(i=>i.minimumQuantity===1).length,wholesaleScales:items.filter(i=>i.minimumQuantity>1).length,excludedComparisons:exclusions.length},simulation:{totalProducts:s.production.products.length,currentPricedProducts:priced.size,projectedPricedProducts:new Set([...priced,...products]).size,currentTiers:tiers,projectedTiers:tiers+items.length},items,exclusions};
}
export type RecoveryProjection=ReturnType<typeof projectRecovery>;
type Digest=(text:string)=>Promise<string>;
export const browserSha256:Digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text)))).map(b=>b.toString(16).padStart(2,"0")).join("");
export async function buildRecoveryPreview(input:TriangleSnapshot,digest:Digest=browserSha256){
  const s=triangleSchema.parse(input);
  const projection=projectRecovery(s);
  // Snapshot timestamps are excluded from the content identity; any projected source data change invalidates it.
  const sources={sheet:s.sheet.integrity.fingerprint,test:await digest(JSON.stringify({brandId:s.test.brandId,defaultPriceList:s.test.defaultPriceList,products:s.test.products,categories:s.test.categories,badgeDefinitions:s.test.badgeDefinitions})),production:await digest(JSON.stringify({brandId:s.production.brandId,defaultPriceList:s.production.defaultPriceList,products:s.production.products,categories:s.production.categories,badgeDefinitions:s.production.badgeDefinitions}))};
  const payload={...projection,sources};
  return {...payload,integrity:{algorithm:"SHA-256",fingerprint:await digest(JSON.stringify(payload))}};
}
export type RecoveryPreview=Awaited<ReturnType<typeof buildRecoveryPreview>>;
export async function revalidateRecoveryPreview(previous:RecoveryPreview,fresh:TriangleSnapshot,digest:Digest=browserSha256){
  const current=await buildRecoveryPreview(fresh,digest);
  return current.integrity.fingerprint===previous.integrity.fingerprint;
}

/** DIRECT-01B: canonical CORE working copies, no Google Sheets dependency. */
const versionToken=z.string().regex(/^[a-f0-9]{64}$/);
const canonicalPricing=z.object({baseVersionToken:versionToken,priceListId:z.string().uuid(),priceListCode:z.string(),currency:z.string(),value:z.object({tiers:z.array(tier),offer:z.object({unitPrice:z.number(),startsAt:z.string().nullable(),endsAt:z.string().nullable()}).nullable()}).nullable()}).strict();
const canonicalSection=<T extends z.ZodTypeAny>(value:T)=>z.object({baseVersionToken:versionToken,value}).strict();
const canonicalProduct=z.object({productId:z.string().uuid(),sku:z.string().nullable(),pricing:canonicalPricing,content:canonicalSection(z.object({name:z.string(),description:z.string().nullable()}).strict()),inventoryPolicy:canonicalSection(z.object({tracked:z.boolean(),availabilityOverride:z.string().nullable()}).strict().nullable()),inventoryBalances:z.array(z.object({locationId:z.string().uuid(),locationCode:z.string(),baseVersionToken:versionToken,value:z.object({onHand:z.number(),reserved:z.number()}).strict().nullable()}).strict()),merchandising:canonicalSection(z.object({priority:z.number(),manualBadgeCodes:z.array(z.string())}).strict().nullable())}).strict();
export const canonicalBulkV2Schema=z.object({contractVersion:z.literal("catalog-bulk-edit.v2"),brandId:z.string().uuid(),exportedAt:z.string().datetime(),products:z.array(canonicalProduct)}).strict();
const directEnv=z.object({catalog:extendedEnv,bulk:canonicalBulkV2Schema});
export const directSnapshotSchema=z.object({success:z.literal(true),contract:z.literal("wooly-commercial-direct.v1"),test:directEnv,production:directEnv}).superRefine((s,ctx)=>{
  for(const side of ["test","production"] as const){
    const {catalog,bulk}=s[side];
    const fail=(message:string)=>ctx.addIssue({code:"custom",message});
    if(catalog.brandId!==brandIds[side]||bulk.brandId!==brandIds[side])fail("BRAND_MISMATCH");
    if(catalog.defaultPriceList?.code!==priceListMapping[side]||catalog.defaultPriceList.currency!=="PEN")fail("PRICE_LIST_UNVERIFIED");
    if(new Set(bulk.products.map(p=>p.productId)).size!==bulk.products.length||new Set(catalog.products.map(p=>p.id)).size!==catalog.products.length||catalog.products.some(p=>!p.id)||catalog.products.length!==bulk.products.length)fail("PRODUCT_IDENTITY_UNVERIFIED");
    const listIds=new Set(bulk.products.map(p=>p.pricing.priceListId));
    if(listIds.size!==1||bulk.products.some(p=>p.pricing.priceListCode!==priceListMapping[side]||p.pricing.currency!=="PEN"))fail("CANONICAL_PRICE_LIST_UNVERIFIED");
    for(const p of catalog.products){
      const b=bulk.products.find(x=>x.productId===p.id);
      const a=p.pricing.tiers.map(t=>[t.minimumQuantity,t.unitPrice]).sort((x,y)=>x[0]-y[0]);
      const t=(b?.pricing.value?.tiers??[]).map(x=>[x.minimumQuantity,x.unitPrice]).sort((x,y)=>x[0]-y[0]);
      if(!b||JSON.stringify(a)!==JSON.stringify(t)||p.name!==b.content.value.name||p.description!==b.content.value.description)fail("CATALOG_CANONICAL_MISMATCH");
    }
  }
});
export type DirectSnapshot=z.infer<typeof directSnapshotSchema>;
export type DirectPriceRow={key:string;code:string;productId:string;category:string;quantity:number;test:number|null;production:number|null;status:"MATCH"|"ADD"|"PROTECTED"|"BLOCKED"|"PRODUCTION_ONLY";reason:string};
export function compareDirectPrices(input:DirectSnapshot):DirectPriceRow[]{
  const s=directSnapshotSchema.parse(input),out:DirectPriceRow[]=[];
  const a=s.test.catalog.products,b=s.production.catalog.products;
  const codes=[...new Set([...a,...b].map(p=>p.code).filter(validCode))].sort();
  for(const code of codes){
    const source=a.filter(p=>p.code===code),dest=b.filter(p=>p.code===code);
    const t=source[0],p=dest[0];
    const pt=s.production.bulk.products.find(x=>x.productId===p?.id);
    const collision=(rows:typeof a)=>rows.filter(x=>x.code&&identity(x.code)===identity(code)).length!==1;
    const invalidTiers=(rows:typeof a[number]["pricing"]["tiers"])=>new Set(rows.map(x=>x.minimumQuantity)).size!==rows.length||rows.some(x=>!validMoney(x.unitPrice));
    const invalidIdentity=source.length!==1||dest.length!==1||collision(a)||collision(b)||!t?.category||!p?.category||t.category.code!==p.category.code||t.status==="ARCHIVED"||p.status==="ARCHIVED"||!pt||t.name.trim()!==p.name.trim()||(["barcode","sunatCode"] as const).some(k=>t[k]&&p[k]&&t[k]!==p[k])||invalidTiers(t.pricing.tiers)||invalidTiers(p.pricing.tiers);
    const protectedProduct=protectedCodes.has(code)||recoveryExcluded.has(code)||!!pt?.pricing.value;
    for(const quantity of [...new Set([...(t?.pricing.tiers??[]),...(p?.pricing.tiers??[])].map(x=>x.minimumQuantity))].sort((x,y)=>x-y)){
      const tv=t?.pricing.tiers.find(x=>x.minimumQuantity===quantity)?.unitPrice??null;
      const pv=p?.pricing.tiers.find(x=>x.minimumQuantity===quantity)?.unitPrice??null;
      const status=invalidIdentity?"BLOCKED":tv!==null&&pv!==null&&tv===pv?"MATCH":protectedProduct?"PROTECTED":tv===null?"PRODUCTION_ONLY":tv<=0||!t.pricing.tiers.some(x=>x.minimumQuantity===1&&x.unitPrice>0)?"BLOCKED":"ADD";
      out.push({key:JSON.stringify([code,quantity]),code,productId:p?.id??"",category:p?.category?.code??t?.category?.code??"",quantity,test:tv,production:pv,status,reason:invalidIdentity?"IDENTITY_OR_PRICING_UNVERIFIED":status==="PROTECTED"?"PRODUCTION_STATE_PRESERVED":status==="BLOCKED"?"SOURCE_PRICE_INVALID":""});
    }
  }
  return out;
}
/** Only populate a completely absent pricing unit. Preserve all other canonical units and tokens. */
export function buildDirectPriceDataset(snapshot:DirectSnapshot,selection:readonly string[]){
  const s=directSnapshotSchema.parse(snapshot),keys=new Set(selection);
  if(!keys.size||keys.size!==selection.length)throw Error("DIRECT_SELECTION_INVALID");
  const rows=compareDirectPrices(s).filter(r=>keys.has(r.key));
  if(rows.length!==keys.size||rows.some(r=>r.status!=="ADD"||r.test===null))throw Error("DIRECT_SELECTION_BLOCKED");
  const ids=[...new Set(rows.map(r=>r.productId))].sort();
  const products=ids.map(id=>{
    const current=s.production.bulk.products.find(p=>p.productId===id);
    const selected=rows.filter(r=>r.productId===id);
    if(!current||current.pricing.value!==null||!selected.some(r=>r.quantity===1))throw Error("DIRECT_UNIT_PRICE_REQUIRED");
    return {...current,pricing:{...current.pricing,value:{tiers:selected.map(r=>({minimumQuantity:r.quantity,unitPrice:r.test!})).sort((a,b)=>a.minimumQuantity-b.minimumQuantity),offer:null}}};
  });
  return {dataset:{...s.production.bulk,products},rows,summary:{products:ids.length,scales:rows.length}};
}
export async function readDirectSnapshot():Promise<DirectSnapshot>{
  const response=await fetch("/wooly-core-sync/direct",{method:"GET",credentials:"same-origin",cache:"no-store",headers:{"X-Wooly-Sync":"1",Accept:"application/json"},signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw Error("DIRECT_READ_HTTP_"+response.status);
  return directSnapshotSchema.parse(await response.json());
}


/** SYNC-02A: field-level merchandising selection; canonical manual codes, never computed badges. */
const merchandisingValue=canonicalProduct.shape.merchandising.shape.value;
export const directMerchandisingRowSchema=z.object({
  key:z.string(),code:z.string(),productId:z.string(),category:z.string(),
  field:z.enum(["PRIORITY","BADGE"]),test:z.union([z.number(),z.array(z.string()),z.null()]),
  production:z.union([z.number(),z.array(z.string()),z.null()]),
  status:z.enum(["MATCH","UPDATE","BLOCKED"]),reason:z.string(),
});
export type DirectMerchandisingRow=z.infer<typeof directMerchandisingRowSchema>;
type MerchandisingValue=z.infer<typeof merchandisingValue>;
const sameValue=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const badgeList=(v:string[])=>[...v].sort();
function homologatedBadges(s:DirectSnapshot,codes:string[]){
  return new Set(codes).size===codes.length&&codes.every(code=>{
    const t=s.test.catalog.badgeDefinitions.filter(d=>d.code===code);
    const p=s.production.catalog.badgeDefinitions.filter(d=>d.code===code);
    return t.length===1&&p.length===1&&t[0].status==="ACTIVE"&&p[0].status==="ACTIVE"&&
      t[0].label===p[0].label&&!!t[0].kind&&t[0].kind===p[0].kind;
  });
}
export function compareDirectMerchandising(input:DirectSnapshot):DirectMerchandisingRow[]{
  const s=directSnapshotSchema.parse(input),rows:DirectMerchandisingRow[]=[];
  const a=s.test.catalog.products,b=s.production.catalog.products;
  const codes=[...new Set([...a,...b].map(p=>p.code).filter(validCode))].sort();
  for(const code of codes){
    const ts=a.filter(p=>p.code===code),ps=b.filter(p=>p.code===code),t=ts[0],p=ps[0];
    const tb=s.test.bulk.products.find(x=>x.productId===t?.id),pb=s.production.bulk.products.find(x=>x.productId===p?.id);
    const tv=tb?.merchandising.value??null,pv=pb?.merchandising.value??null;
    const invalid=ts.length!==1||ps.length!==1||a.filter(x=>x.code&&identity(x.code)===identity(code)).length!==1||
      b.filter(x=>x.code&&identity(x.code)===identity(code)).length!==1||!tb||!pb||!t?.category||!p?.category||
      t.category.code!==p.category.code||t.status==="ARCHIVED"||p.status==="ARCHIVED"||t.name.trim()!==p.name.trim()||
      (["barcode","sunatCode"] as const).some(k=>t[k]&&p[k]&&t[k]!==p[k])||recoveryExcluded.has(code);
    const validPriority=(v:MerchandisingValue)=>v===null||(Number.isSafeInteger(v.priority)&&v.priority>=0&&v.priority<=2147483647);
    const coherent=(catalog:typeof t,canonical:MerchandisingValue)=>canonical===null?catalog?.merchandising===null:catalog?.merchandising?.priority===canonical.priority;
    for(const field of ["PRIORITY","BADGE"] as const){
      const test=tv===null?null:field==="PRIORITY"?tv.priority:badgeList(tv.manualBadgeCodes);
      const production=pv===null?null:field==="PRIORITY"?pv.priority:badgeList(pv.manualBadgeCodes);
      const reason=invalid?"IDENTITY_UNVERIFIED":!validPriority(tv)||!validPriority(pv)||!coherent(t,tv)||!coherent(p,pv)?"MERCHANDISING_UNVERIFIED":sameValue(test,production)?"":tv===null?"SOURCE_ABSENT_NO_DELETE":field==="BADGE"&&!homologatedBadges(s,tv.manualBadgeCodes)?"BADGE_DEFINITION_UNVERIFIED":"";
      rows.push({key:JSON.stringify([code,field]),code,productId:p?.id??"",category:p?.category?.code??t?.category?.code??"",field,test,production,status:reason?"BLOCKED":sameValue(test,production)?"MATCH":"UPDATE",reason});
    }
  }
  return rows;
}
/** Destination tokens and untouched sections are retained. A new merchandising unit requires both fields. */
export function buildDirectMerchandisingDataset(input:DirectSnapshot,selection:readonly string[]){
  const s=directSnapshotSchema.parse(input),keys=new Set(selection);
  if(!keys.size||keys.size!==selection.length)throw Error("DIRECT_SELECTION_INVALID");
  const rows=compareDirectMerchandising(s).filter(r=>keys.has(r.key));
  if(rows.length!==keys.size||rows.some(r=>r.status!=="UPDATE"))throw Error("DIRECT_SELECTION_BLOCKED");
  const ids=[...new Set(rows.map(r=>r.productId))].sort();
  const products=ids.map(id=>{
    const current=s.production.bulk.products.find(p=>p.productId===id)!;
    const chosen=rows.filter(r=>r.productId===id),priority=chosen.find(r=>r.field==="PRIORITY"),badges=chosen.find(r=>r.field==="BADGE");
    const old=current.merchandising.value;
    if(!old&&(!priority||!badges))throw Error("MERCHANDISING_NEW_UNIT_REQUIRES_BOTH_FIELDS");
    const value={priority:priority?priority.test as number:old!.priority,manualBadgeCodes:badges?badges.test as string[]:old!.manualBadgeCodes};
    return {...current,merchandising:{...current.merchandising,value}};
  });
  return {dataset:{...s.production.bulk,products},rows,summary:{products:ids.length,fields:rows.length}};
}
export function verifyDirectMerchandisingProduct(actual:DirectSnapshot["production"]["bulk"]["products"][number],expected:DirectSnapshot["production"]["bulk"]["products"][number]){
  const a=actual.merchandising.value,e=expected.merchandising.value;
  return !!a&&!!e&&a.priority===e.priority&&sameValue(badgeList(a.manualBadgeCodes),badgeList(e.manualBadgeCodes))&&
    actual.productId===expected.productId&&actual.sku===expected.sku&&sameValue(actual.pricing,expected.pricing)&&
    sameValue(actual.content,expected.content)&&sameValue(actual.inventoryPolicy,expected.inventoryPolicy)&&sameValue(actual.inventoryBalances,expected.inventoryBalances);
}


/** SYNC-02B: one field-level commercial ledger and one canonical Bulk V2 plan. */
export const directCommercialFieldSchema=z.enum(["PRODUCT_CREATE","PRICE","PRIORITY","BADGE","NAME","DESCRIPTION","TRACKED","AVAILABILITY","OFFER","INVENTORY_BALANCE","BARCODE","SUNAT","CATEGORY","IDENTITY"]);
export type DirectCommercialField=z.infer<typeof directCommercialFieldSchema>;
const commercialCell=z.union([z.string(),z.number(),z.boolean(),z.array(z.string()),z.null()]);
export const directCommercialRowSchema=z.object({key:z.string(),code:z.string(),productId:z.string(),category:z.string(),field:directCommercialFieldSchema,detail:z.string(),test:commercialCell,production:commercialCell,status:z.enum(["MATCH","ADD","UPDATE","PROTECTED","BLOCKED","PRODUCTION_ONLY"]),reason:z.string()});
export type DirectCommercialRow=z.infer<typeof directCommercialRowSchema>;
type DirectCanonicalProduct=DirectSnapshot["production"]["bulk"]["products"][number];
type WritableSection="pricing"|"merchandising"|"content"|"inventory-policy"|"inventory-balance";
type DirectCommercialUnit={productId:string;section:WritableSection;key?:string};
export const commercialSection=(field:DirectCommercialField):WritableSection|undefined=>{
  switch(field){
    case "PRICE":return "pricing";
    case "PRIORITY":case "BADGE":return "merchandising";
    case "NAME":case "DESCRIPTION":return "content";
    case "TRACKED":case "AVAILABILITY":return "inventory-policy";
    case "INVENTORY_BALANCE":return "inventory-balance";
    default:return undefined;
  }
};
export const isDirectCommercialEligible=(r:DirectCommercialRow)=>(r.field==="PRODUCT_CREATE"||!!commercialSection(r.field))&&(r.status==="ADD"||r.status==="UPDATE");
const normalizedCodes=(v:string[])=>new Set(v).size===v.length&&v.every(code=>!!code&&code===code.trim().toLowerCase());
const jsonCell=(v:unknown):string|null=>v==null?null:JSON.stringify(v);
// SYNC-03A: a structural alta uses CORE's atomic POST /products with tiers.
type DirectCreateBody={code:string;name:string;slug:string;description?:string;barcode:string|null;sunatCode:string|null;brandId:string;categoryId:string;status:"DRAFT";tiers:{minimumQuantity:number;unitPrice:number}[]};
type DirectCreateItem={key:string;sourceId:string;categoryCode:string;body:DirectCreateBody};
const validPositivePrice=(n:number)=>n>0&&n<=9999999999.99&&validMoney(n);
const validIdentifier=(v:string)=>v.trim()===v&&v.length>0&&!/[\x00-\x1f\x7f-\x9f]/.test(v);
const exactTiers=(tiers:DirectCreateBody["tiers"])=>[...tiers].sort((a,b)=>a.minimumQuantity-b.minimumQuantity);
function inspectDirectCreates(s:DirectSnapshot){
  const source=s.test.catalog.products,target=s.production.catalog.products;
  const rows:DirectCommercialRow[]=[],creates:DirectCreateItem[]=[];
  for(const code of [...new Set(source.map(p=>p.code).filter(validCode))].sort()){
    if(target.some(p=>p.code===code))continue;
    const candidates=source.filter(p=>p.code&&identity(p.code)===identity(code)),p=candidates[0];
    const key=JSON.stringify([code,"PRODUCT_CREATE"]),category=p?.category?.code??"";
    const sourceCats=s.test.catalog.categories.filter(c=>c.code===category&&c.status==="ACTIVE");
    const targetCats=s.production.catalog.categories.filter(c=>c.code===category&&c.status==="ACTIVE");
    const tiers=exactTiers(p?.pricing.tiers??[]);
    const barcode=p?.barcode??null;
    const collision=target.some(x=>x.code&&identity(x.code)===identity(code))||
      (!!barcode&&(target.some(x=>x.barcode===barcode)||source.filter(x=>x.barcode===barcode).length!==1))||
      (!!p?.slug&&(target.some(x=>x.slug===p.slug)||source.filter(x=>x.slug===p.slug).length!==1));
    const priceOk=tiers.some(x=>x.minimumQuantity===1)&&new Set(tiers.map(x=>x.minimumQuantity)).size===tiers.length&&tiers.every(x=>validPositivePrice(x.unitPrice));
    const reason=candidates.length!==1||!p?.id||!validIdentifier(code)||collision||protectedCodes.has(code)||recoveryExcluded.has(code)||p.status==="ARCHIVED"?"PRODUCT_IDENTITY_UNVERIFIED":
      !p.name.trim()||p.name.trim()!==p.name||!p.slug||!validIdentifier(p.slug)?"PRODUCT_CONTENT_UNVERIFIED":
      sourceCats.length!==1||targetCats.length!==1||!targetCats[0].id?"CATEGORY_NOT_HOMOLOGATED":
      !priceOk?"UNIT_PRICE_OR_TIERS_INVALID":"";
    const body:DirectCreateBody|undefined=reason?undefined:{
      code,name:p.name,slug:p.slug!,...(p.description?.trim()?{description:p.description.trim()}:{}),
      barcode:barcode&&validIdentifier(barcode)?barcode:null,
      sunatCode:p.sunatCode&&/^\d{8}$/.test(p.sunatCode)?p.sunatCode:null,
      brandId:s.production.bulk.brandId,categoryId:targetCats[0].id!,status:"DRAFT",tiers
    };
    rows.push({key,code,productId:p?.id??"",category,field:"PRODUCT_CREATE",detail:"Alta DRAFT + precios",test:body?JSON.stringify({nombre:body.name,descripcion:body.description??null,slug:body.slug,categoria:category,barcode:body.barcode,sunat:body.sunatCode,precios:tiers,status:body.status}):p?.name??null,production:null,status:body?"ADD":"BLOCKED",reason});
    if(body)creates.push({key,sourceId:p.id!,categoryCode:category,body});
  }
  return {rows,creates};
}
export function buildDirectCreationPlan(input:DirectSnapshot,selection:readonly string[]){
  const s=directSnapshotSchema.parse(input),keys=new Set(selection);
  if(!keys.size||keys.size!==selection.length||keys.size>100)throw Error("DIRECT_CREATION_SELECTION_INVALID");
  const all=inspectDirectCreates(s),creates=all.creates.filter(p=>keys.has(p.key)),rows=all.rows.filter(p=>keys.has(p.key));
  if(creates.length!==keys.size||rows.length!==keys.size)throw Error("DIRECT_CREATION_SELECTION_BLOCKED");
  return {creates,rows,summary:{products:creates.length,fields:rows.length,units:creates.length,scales:creates.reduce((n,p)=>n+p.body.tiers.length,0)}};
}
export function verifyDirectCreatedProduct(s:DirectSnapshot,item:DirectCreateItem){
  const b=item.body,rows=s.production.catalog.products.filter(p=>p.code&&identity(p.code)===identity(b.code));
  if(rows.length!==1)return false;
  const p=rows[0],category=s.production.catalog.categories.find(c=>c.id===b.categoryId);
  const canonical=s.production.bulk.products.find(x=>x.productId===p.id);
  return !!canonical&&p.id!==item.sourceId&&p.code===b.code&&p.name===b.name&&p.slug===b.slug&&p.status==="DRAFT"&&p.category?.code===item.categoryCode&&category?.code===item.categoryCode&&p.barcode===b.barcode&&p.sunatCode===b.sunatCode&&p.description===(b.description??null)&&
    sameValue(exactTiers(p.pricing.tiers),b.tiers)&&sameValue(exactTiers(canonical.pricing.value?.tiers??[]),b.tiers)&&canonical.pricing.value?.offer===null;
}
// Keep the historical recovery contract untouched. The normal commercial flow
// may update a verified price unit, preserving destination-only tiers and offers.
function compareOperationalPrices(s:DirectSnapshot):DirectCommercialRow[]{
  return compareDirectPrices(s).map(({quantity,...r})=>{
    const row:DirectCommercialRow={...r,field:"PRICE",detail:"Cantidad "+quantity};
    if(r.status!=="PROTECTED"||protectedCodes.has(r.code)||recoveryExcluded.has(r.code)||r.test===null||!validPositivePrice(r.test))return row;
    const old=s.production.bulk.products.find(p=>p.productId===r.productId)?.pricing.value;
    if(!old?.tiers.some(t=>t.minimumQuantity===1&&validPositivePrice(t.unitPrice)))return row;
    // Bulk V2 recreates an offer as ACTIVE. Do not rewrite any offer-bearing unit.
    if(old.offer)return {...row,reason:"PRODUCTION_OFFER_STATE_PROTECTED"};
    return {...row,status:r.production===null?"ADD":"UPDATE",reason:""};
  });
}
// STOCK: exact brand-specific location mapping, never inferred from a display name.
const stockMapping={test:{id:"9b7083f3-9001-48ec-b908-357e0b8360d2",code:"WOOLY-PRINCIPAL"},production:{id:"a8e8b4a1-10dd-4e7c-a2c4-fee1abff4bc7",code:"WOOLY-GENERAL"}} as const;
function homologatedStock(s:DirectSnapshot){
  const find=(side:"test"|"production")=>{
    const all=s[side].catalog.inventoryLocations??[], expected=stockMapping[side];
    const matches=all.filter(l=>l.id===expected.id&&l.code===expected.code&&l.status==="ACTIVE"&&l.countsForPublicCatalog);
    if(matches.length!==1||all.filter(l=>l.id===expected.id).length!==1||all.filter(l=>l.code===expected.code).length!==1)return undefined;
    return matches[0];
  };
  const test=find("test"),production=find("production");
  return test&&production?{test,production}:undefined;
}
const validStock=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
type DirectBalance=DirectCanonicalProduct["inventoryBalances"][number];
function coherentBalance(catalog:DirectSnapshot["test"]["catalog"]["products"][number]|undefined,canonical:DirectBalance){
  const matches=(catalog?.inventory.balances??[]).filter(b=>b.locationCode===canonical.locationCode);
  return canonical.value===null?matches.length===0:matches.length===1&&matches[0].onHand===canonical.value.onHand&&matches[0].reserved===canonical.value.reserved;
}
export function compareDirectCommercial(input:DirectSnapshot):DirectCommercialRow[]{
  const s=directSnapshotSchema.parse(input),a=s.test.catalog.products,b=s.production.catalog.products;
  const stockLocations=homologatedStock(s);
  const creations=inspectDirectCreates(s).rows;
  const newCodes=new Set(creations.map(r=>r.code));
  const rows:DirectCommercialRow[]=[...creations,...compareOperationalPrices(s).filter(r=>!newCodes.has(r.code))];
  for(const r of compareDirectMerchandising(s)){
    if(newCodes.has(r.code))continue;
    const source=a.find(p=>p.code===r.code);
    const tv=s.test.bulk.products.find(p=>p.productId===source?.id)?.merchandising.value;
    const pv=s.production.bulk.products.find(p=>p.productId===r.productId)?.merchandising.value;
    const badCodes=!!pv&&!normalizedCodes(pv.manualBadgeCodes)||!!tv&&r.field==="BADGE"&&!normalizedCodes(tv.manualBadgeCodes);
    rows.push({...r,detail:"",...(badCodes&&r.status==="UPDATE"?{status:"BLOCKED" as const,reason:"BADGE_CODE_NORMALIZATION_UNVERIFIED"}:{})});
  }
  const codes=[...new Set([...a,...b].map(p=>p.code).filter(validCode))].sort();
  for(const code of codes){
    if(newCodes.has(code))continue;
    const ts=a.filter(p=>p.code===code),ps=b.filter(p=>p.code===code),t=ts[0],p=ps[0];
    const tb=s.test.bulk.products.find(x=>x.productId===t?.id),pb=s.production.bulk.products.find(x=>x.productId===p?.id);
    const invalid=ts.length!==1||ps.length!==1||a.filter(x=>x.code&&identity(x.code)===identity(code)).length!==1||b.filter(x=>x.code&&identity(x.code)===identity(code)).length!==1||!tb||!pb||!t?.category||!p?.category||t.category.code!==p.category.code||t.status==="ARCHIVED"||p.status==="ARCHIVED"||recoveryExcluded.has(code)||(["barcode","sunatCode"] as const).some(k=>t[k]&&p[k]&&t[k]!==p[k]);
    const strongerIdentity=!!t?.barcode&&t.barcode===p?.barcode;
    const nameAligned=t?.name.trim()===p?.name.trim();
    const identityReason=invalid||(!nameAligned&&!strongerIdentity)?"IDENTITY_UNVERIFIED":"";
    const add=(field:DirectCommercialField,test:DirectCommercialRow["test"],production:DirectCommercialRow["production"],reason:string,detail="")=>{
      const equal=sameValue(test,production);
      rows.push({key:JSON.stringify([code,field,detail]),code,productId:p?.id??"",category:p?.category?.code??t?.category?.code??"",field,detail,test,production,status:equal?"MATCH":reason?"BLOCKED":"UPDATE",reason:equal?"":reason});
    };
    if(!tb||!pb||invalid){
      add("IDENTITY",t?jsonCell({name:t.name,category:t.category?.code??null}):null,p?jsonCell({name:p.name,category:p.category?.code??null}):null,"IDENTITY_UNVERIFIED");
    }
    const name=tb?.content.value.name??null,description=tb?.content.value.description??null;
    const contentReason=identityReason||(!name||name.trim()!==name)||(!pb?.content.value.name||pb.content.value.name.trim()!==pb.content.value.name)?"IDENTITY_OR_CONTENT_UNVERIFIED":"";
    add("NAME",name,pb?.content.value.name??null,contentReason);
    add("DESCRIPTION",description,pb?.content.value.description??null,contentReason||((description!==null&&description.trim()!==description)?"CONTENT_NORMALIZATION_UNVERIFIED":""));
    const tp=tb?.inventoryPolicy.value??null,pp=pb?.inventoryPolicy.value??null;
    const policyValid=(v:typeof tp)=>!v||((v.availabilityOverride===null||["PREORDER","COMING_SOON","OUT_OF_STOCK"].includes(v.availabilityOverride))&&(v.tracked||v.availabilityOverride===null));
    const policyReason=identityReason||(!tp?"SOURCE_ABSENT_NO_DELETE":!policyValid(tp)||!policyValid(pp)?"INVENTORY_POLICY_UNVERIFIED":"");
    add("TRACKED",tp?.tracked??null,pp?.tracked??null,policyReason);
    add("AVAILABILITY",tp?.availabilityOverride??null,pp?.availabilityOverride??null,policyReason);
    add("OFFER",jsonCell(tb?.pricing.value?.offer),jsonCell(pb?.pricing.value?.offer),"OFFER_WRITE_REQUIRES_PHYSICAL_PRICE_AND_OFFER_GUARD");
    add("BARCODE",t?.barcode??null,p?.barcode??null,"IDENTIFICATION_OUTSIDE_BULK_V2");
    add("SUNAT",t?.sunatCode??null,p?.sunatCode??null,"IDENTIFICATION_OUTSIDE_BULK_V2");
    add("CATEGORY",t?.category?.code??null,p?.category?.code??null,"CATEGORY_OUTSIDE_BULK_V2","Asignación");
    const locations=[...new Set([...(tb?.inventoryBalances??[]),...(pb?.inventoryBalances??[])].map(x=>x.locationCode))].sort();
    if(stockLocations){
      const from=tb?.inventoryBalances.filter(x=>x.locationId===stockLocations.test.id&&x.locationCode===stockLocations.test.code)??[];
      const to=pb?.inventoryBalances.filter(x=>x.locationId===stockLocations.production.id&&x.locationCode===stockLocations.production.code)??[];
      const source=from.length===1?from[0]:undefined,dest=to.length===1?to[0]:undefined;
      const onHand=source?.value?.onHand??null,oldHand=dest?.value?.onHand??null,reserved=dest?.value?.reserved??0;
      const reason=identityReason||(!source||!dest||!coherentBalance(t,source)||!coherentBalance(p,dest)?"STOCK_LOCATION_OR_BALANCE_UNVERIFIED":
        onHand===null?"SOURCE_ABSENT_NO_DELETE":
        !validStock(onHand)||!validStock(reserved)||!!dest.value&&!validStock(dest.value.onHand)?"STOCK_VALUE_INVALID":
        onHand<reserved?"STOCK_BELOW_PRODUCTION_RESERVATIONS":"");
      add("INVENTORY_BALANCE",onHand,oldHand,reason,"STOCK");
    }
    // Other locations and reservations remain outside this operation.
    for(const loc of locations){
      if(stockLocations&&(loc===stockLocations.test.code||loc===stockLocations.production.code))continue;
      add("INVENTORY_BALANCE",jsonCell(tb?.inventoryBalances.find(x=>x.locationCode===loc)?.value),jsonCell(pb?.inventoryBalances.find(x=>x.locationCode===loc)?.value),"STOCK_LOCATION_NOT_HOMOLOGATED",loc);
    }
  }
  for(const code of [...new Set([...s.test.catalog.categories,...s.production.catalog.categories].map(c=>c.code))].sort()){
    const t=s.test.catalog.categories.find(c=>c.code===code),p=s.production.catalog.categories.find(c=>c.code===code);
    const definition=(v:typeof t)=>v?{code:v.code,name:v.name,slug:v.slug,status:v.status}:null;
    const test=jsonCell(definition(t)),production=jsonCell(definition(p)),equal=sameValue(test,production);
    rows.push({key:JSON.stringify(["CATEGORY_DEFINITION",code]),code,productId:"",category:code,field:"CATEGORY",detail:"Definición",test,production,status:equal?"MATCH":"BLOCKED",reason:equal?"":"CATEGORY_DEFINITION_OUTSIDE_BULK_V2"});
  }
  return rows;
}
export function buildDirectCommercialDataset(input:DirectSnapshot,selection:readonly string[]){
  const s=directSnapshotSchema.parse(input),keys=new Set(selection);
  if(!keys.size||keys.size!==selection.length)throw Error("DIRECT_SELECTION_INVALID");
  const rows=compareDirectCommercial(s).filter(r=>keys.has(r.key));
  if(rows.length!==keys.size||rows.some(r=>!isDirectCommercialEligible(r)||r.field==="PRODUCT_CREATE"))throw Error("DIRECT_SELECTION_BLOCKED");
  const prices=rows.filter(r=>r.field==="PRICE"),merch=rows.filter(r=>commercialSection(r.field)==="merchandising");
  const priceProducts=[...new Set(prices.map(r=>r.productId))].map(id=>{
    const old=s.production.bulk.products.find(p=>p.productId===id)!;
    const tiers=new Map((old.pricing.value?.tiers??[]).map(t=>[t.minimumQuantity,t.unitPrice]));
    for(const r of prices.filter(r=>r.productId===id)){
      const quantity=Number(r.detail.replace("Cantidad ",""));
      if(!Number.isSafeInteger(quantity)||quantity<1||typeof r.test!=="number"||!validPositivePrice(r.test))throw Error("DIRECT_PRICE_INVALID");
      tiers.set(quantity,r.test);
    }
    const offer=old.pricing.value?.offer??null;
    if(offer||!tiers.has(1)||!validPositivePrice(tiers.get(1)!))throw Error("DIRECT_UNIT_PRICE_REQUIRED_OR_OFFER_CONFLICT");
    return {...old,pricing:{...old.pricing,value:{tiers:exactTiers([...tiers].map(([minimumQuantity,unitPrice])=>({minimumQuantity,unitPrice}))),offer}}};
  });
  const merchProducts=merch.length?buildDirectMerchandisingDataset(s,merch.map(r=>r.key)).dataset.products:[];
  const ids=[...new Set(rows.map(r=>r.productId))].sort();
  const products=ids.map(id=>{
    const old=s.production.bulk.products.find(p=>p.productId===id)!;
    const chosen=rows.filter(r=>r.productId===id);
    const pricing=priceProducts.find(p=>p.productId===id)?.pricing??old.pricing;
    const merchandising=merchProducts.find(p=>p.productId===id)?.merchandising??old.merchandising;
    const name=chosen.find(r=>r.field==="NAME"),description=chosen.find(r=>r.field==="DESCRIPTION");
    const content={...old.content,value:{name:name?name.test as string:old.content.value.name,description:description?description.test as string|null:old.content.value.description}};
    const tracked=chosen.find(r=>r.field==="TRACKED"),availability=chosen.find(r=>r.field==="AVAILABILITY");
    let inventoryPolicy=old.inventoryPolicy;
    if(tracked||availability){
      if(!old.inventoryPolicy.value&&!tracked)throw Error("INVENTORY_NEW_UNIT_REQUIRES_TRACKED");
      const value={tracked:tracked?tracked.test as boolean:old.inventoryPolicy.value!.tracked,availabilityOverride:availability?availability.test as string|null:old.inventoryPolicy.value?.availabilityOverride??null};
      if(!value.tracked&&value.availabilityOverride!==null)throw Error("INVENTORY_POLICY_SELECTION_INCOMPATIBLE");
      inventoryPolicy={...old.inventoryPolicy,value};
    }
    const stock=chosen.filter(r=>r.field==="INVENTORY_BALANCE");
    const stockLocations=homologatedStock(s);
    if(stock.length>1||(stock.length&&(!stockLocations||stock[0].detail!=="STOCK")))throw Error("STOCK_LOCATION_NOT_HOMOLOGATED");
    const inventoryBalances=old.inventoryBalances.map(balance=>{
      if(!stock.length||!stockLocations||balance.locationId!==stockLocations.production.id)return balance;
      const row=stock[0];
      if(balance.locationCode!==stockLocations.production.code||typeof row.test!=="number"||!validStock(row.test))throw Error("STOCK_VALUE_INVALID");
      const reserved=balance.value?.reserved??0;
      if(!validStock(reserved)||row.test<reserved)throw Error("STOCK_BELOW_PRODUCTION_RESERVATIONS");
      return {...balance,value:{onHand:row.test,reserved}};
    });
    if(stock.length&&!inventoryBalances.some(b=>b.locationId===stockLocations?.production.id))throw Error("STOCK_LOCATION_NOT_HOMOLOGATED");
    return {...old,pricing,merchandising,content,inventoryPolicy,inventoryBalances};
  });
  const units:DirectCommercialUnit[]=ids.flatMap(id=>{
    const chosen=rows.filter(r=>r.productId===id);
    const ordinary:DirectCommercialUnit[]=[...new Set(chosen.filter(r=>r.field!=="INVENTORY_BALANCE").map(r=>commercialSection(r.field)!))].sort().map(section=>({productId:id,section}));
    const stock:DirectCommercialUnit[]=chosen.filter(r=>r.field==="INVENTORY_BALANCE").map(()=>({productId:id,section:"inventory-balance",key:homologatedStock(s)!.production.id}));
    return [...ordinary,...stock];
  });
  return {dataset:{...s.production.bulk,products},rows,units,summary:{products:ids.length,fields:rows.length,units:units.length,scales:prices.length}};
}
export function verifyDirectCommercialProduct(actual:DirectCanonicalProduct,expected:DirectCanonicalProduct,sections:readonly WritableSection[],balanceKeys:readonly string[]=[]){
  const sortTiers=(v:DirectCanonicalProduct["pricing"]["value"])=>v?{...v,tiers:[...v.tiers].sort((a,b)=>a.minimumQuantity-b.minimumQuantity)}:null;
  const sortBalances=(v:DirectCanonicalProduct["inventoryBalances"])=>[...v].sort((a,b)=>a.locationId.localeCompare(b.locationId)).map(b=>balanceKeys.includes(b.locationId)?{...b,baseVersionToken:"SELECTED"}:b);
  const sortMerch=(v:DirectCanonicalProduct["merchandising"]["value"])=>v?{...v,manualBadgeCodes:badgeList(v.manualBadgeCodes)}:null;
  return actual.productId===expected.productId&&actual.sku===expected.sku&&
    actual.pricing.priceListId===expected.pricing.priceListId&&actual.pricing.priceListCode===expected.pricing.priceListCode&&actual.pricing.currency===expected.pricing.currency&&
    sameValue(sortTiers(actual.pricing.value),sortTiers(expected.pricing.value))&&
    (sections.includes("pricing")||actual.pricing.baseVersionToken===expected.pricing.baseVersionToken)&&
    sameValue(sortMerch(actual.merchandising.value),sortMerch(expected.merchandising.value))&&
    (sections.includes("merchandising")||actual.merchandising.baseVersionToken===expected.merchandising.baseVersionToken)&&
    sameValue(actual.content.value,expected.content.value)&&(sections.includes("content")||actual.content.baseVersionToken===expected.content.baseVersionToken)&&
    sameValue(actual.inventoryPolicy.value,expected.inventoryPolicy.value)&&(sections.includes("inventory-policy")||actual.inventoryPolicy.baseVersionToken===expected.inventoryPolicy.baseVersionToken)&&
    sameValue(sortBalances(actual.inventoryBalances),sortBalances(expected.inventoryBalances));
}
