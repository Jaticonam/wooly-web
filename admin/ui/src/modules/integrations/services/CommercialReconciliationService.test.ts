import { describe,it,expect } from "vitest";
import { comparePrices,reviewReport,snapshotSchema,type PriceSnapshot } from "./CommercialReconciliationService";
const priceList={code:"DEFAULT",currency:"PEN"};
const row=(code:string,prices:[number,number][])=>({code,name:code,status:"DRAFT",category:{code:"FLOWERS"},pricing:{currency:prices.length?"PEN":null,tiers:prices.map(([minimumQuantity,unitPrice])=>({minimumQuantity,unitPrice}))}});
const fixture=(test:ReturnType<typeof row>[],production:ReturnType<typeof row>[]):PriceSnapshot=>({success:true,contract:"wooly-commercial-prices.read.v1",readOnly:true,writeAuthorized:false,brand:"WOOLY",test:{brandId:"9c9db775-ad35-4f39-959c-d9c5ce9a123a",capturedAt:"2026-12-10T00:00:00Z",defaultPriceList:priceList,products:test},production:{brandId:"0bf6aa4e-0c5b-4010-8f7c-f8f0df477c5f",capturedAt:"2026-12-10T00:00:00Z",defaultPriceList:priceList,products:production}});
describe("commercial price reconciliation",()=>{
  it("compares dynamic quantities and zero without conflating absence",()=>{expect(comparePrices(fixture([row("A",[[1,0],[25,2]])],[row("A",[[1,0]])])).map(r=>r.status)).toEqual(["MATCH","MISSING_IN_PRODUCTION"]);});
  it("detects different amounts",()=>expect(comparePrices(fixture([row("A",[[1,5]])],[row("A",[[1,6]])]))[0].status).toBe("DIFFERENT_VALUE"));
  it("protects CT-554",()=>expect(comparePrices(fixture([row("CT-554",[[1,5]])],[row("CT-554",[[1,6]])]))[0].status).toBe("PROTECTED_CONFLICT"));
  it("blocks duplicate codes",()=>expect(comparePrices(fixture([row("A",[]),row("A",[])],[row("A",[])]))[0].status).toBe("BLOCKED"));
  it("blocks duplicate tiers",()=>expect(comparePrices(fixture([row("A",[[1,2],[1,3]])],[row("A",[])]))[0].status).toBe("BLOCKED"));
  it("preserves production only",()=>expect(comparePrices(fixture([],[row("A",[[1,2]])]))[0].status).toBe("PRODUCTION_ONLY"));
  it("blocks missing destination product",()=>expect(comparePrices(fixture([row("A",[[1,2]])],[]))[0].status).toBe("BLOCKED"));
  it("rejects wrong brand",()=>{const s=fixture([],[]);s.test.brandId=s.production.brandId;expect(snapshotSchema.safeParse(s).success).toBe(false);});
  it("blocks different price lists",()=>{const s=fixture([row("A",[[1,2]])],[row("A",[])]);s.production.defaultPriceList={code:"OTHER",currency:"PEN"};expect(comparePrices(s)[0].status).toBe("BLOCKED");});
  it("produces non executable review and excludes unknown keys",()=>{const s=fixture([row("A",[[1,2]])],[row("A",[])]);const r=reviewReport(s,[comparePrices(s)[0].key,"unknown"]);expect(r).toMatchObject({writeAuthorized:false,applicable:false,writesExecuted:0,masterSheetStatus:"NOT_EVALUATED"});expect(r.items).toHaveLength(1);expect(r.items[0].executable).toBe(false);});
});

import { compareCommercial, triangleSchema, commercialReport, projectRecovery, buildRecoveryPreview, revalidateRecoveryPreview, type TriangleSnapshot } from "./CommercialReconciliationService";
function triangular():TriangleSnapshot{
  const cats=["flores","peluches","papeles","cajas","cintas","globos","accesorios","llaveros","hotwheels"] as const;
  const base=fixture([row("A",[[1,5]])],[row("A",[])]);
  const enrich=(e:PriceSnapshot["test"])=>({...e,categories:[{code:"FLOWERS",name:"Flores",slug:"flores",status:"ACTIVE"}],badgeDefinitions:[],products:e.products.map(p=>({...p,description:null,barcode:null,sunatCode:null,category:{code:"FLOWERS",name:"Flores"},offer:null,merchandising:null,inventory:{tracked:null,availabilityOverride:null,balances:[]}}))});
  return {success:true,contract:"wooly-commercial-triangle.read.v1",readOnly:true,writeAuthorized:false,brand:"WOOLY",test:{...enrich(base.test),defaultPriceList:{code:"WOOLY-PEN-TEST",currency:"PEN"}},production:{...enrich(base.production),defaultPriceList:{code:"WOOLY-DEFAULT",currency:"PEN"}},sheet:{contract:"wooly-commercial-source.v1",mode:"READ_ONLY",writeAuthorized:false,applyAvailable:false,brand:{id:"9c9db775-ad35-4f39-959c-d9c5ce9a123a",slug:"wooly"},source:{kind:"GOOGLE_SHEETS_ORIGINAL",environment:"test",reference:"a".repeat(64)},capturedAt:base.test.capturedAt,integrity:{algorithm:"SHA-256",scope:"fixture",fingerprint:"b".repeat(64)},tabs:cats.map((category,gid)=>({gid,title:category,category,priceScales:[{minimumQuantity:1,header:"1u"}],commercialColumns:{description:true,barcode:true,sunatCode:true},offerColumnPresent:true,inventoryColumns:["Stock Zela"],rows:gid===0?[{gid,rowNumber:2,category,code:"A",rawCode:"A",name:"A",description:null,barcode:null,sunatCode:null,prices:[{minimumQuantity:1,value:5}],offer:null,inventory:[],priority:null,badges:null,duplicateCode:false,identityConflict:false,issues:[]}]:[]}))}};
}
describe("triangular commercial reconciliation",()=>{
  it("compares original sheet and both environments",()=>{const r=compareCommercial(triangular()).find(r=>r.domain==="PRICE");expect(r).toMatchObject({sheet:{state:"PRESENT",value:5},test:{state:"PRESENT",value:5},production:{state:"ABSENT"},status:"MISSING_IN_PRODUCTION",executable:false});});
  it("exposes seven domains",()=>expect(new Set(compareCommercial(triangular()).map(r=>r.domain)).size).toBe(7));
  it("blocks duplicate source identities",()=>{const s=triangular();s.sheet.tabs[0].rows.push({...s.sheet.tabs[0].rows[0],rowNumber:3});expect(compareCommercial(s).find(r=>r.code==="A")?.reasons).toContain("IDENTITY_CONFLICT");});
  it("rejects incomplete source",()=>{const s=triangular();s.sheet.tabs.pop();expect(triangleSchema.safeParse(s).success).toBe(false);});
  it("blocks inventory without mapping",()=>expect(compareCommercial(triangular()).find(r=>r.domain==="INVENTORY")?.status).toBe("BLOCKED"));
  it("never creates executable reports",()=>{const s=triangular();const r=commercialReport(s,compareCommercial(s).map(r=>r.key));expect(r.writeAuthorized).toBe(false);expect(r.items.every(i=>!i.executable)).toBe(true);});
});

import { createHash } from "node:crypto";
import { validateCommercialSheetSource } from "./CommercialReconciliationService";

describe("CORE original commercial source integrity", () => {
  const id = "1lcXoyQqN5bxsogVs8LYtvPJ2eQwf1MereI8ocPBOxX0";
  const brandId = "9c9db775-ad35-4f39-959c-d9c5ce9a123a";
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  function signed(reference = hash(JSON.stringify(id)), brand = brandId) {
    const payload = {
      contract: "wooly-commercial-source.v1", mode: "READ_ONLY",
      writeAuthorized: false, applyAvailable: false,
      brand: { id: brand, slug: "wooly" },
      source: { kind: "GOOGLE_SHEETS_ORIGINAL", reference, environment: "test" },
      tabs: [], summary: { rows: 0 },
    };
    return { ...payload, capturedAt: "2026-12-10T00:00:00Z", integrity: {
      algorithm: "SHA-256", scope: "JSON.stringify(payload sin capturedAt ni integrity)",
      fingerprint: hash(JSON.stringify(payload)),
    }};
  }
  it("accepts CORE JSON-serialized original workbook reference", () => {
    expect(() => validateCommercialSheetSource(signed(), brandId, hash)).not.toThrow();
  });
  it("rejects legacy raw-string hash even with valid payload signature", () => {
    expect(() => validateCommercialSheetSource(signed(hash(id)), brandId, hash)).toThrow("CORE_SHEET_CONTRACT_INVALID");
  });
  it("rejects another brand even with valid payload signature", () => {
    expect(() => validateCommercialSheetSource(signed(undefined, "other"), brandId, hash)).toThrow("CORE_SHEET_CONTRACT_INVALID");
  });
  it("rejects tampered payload", () => {
    const sheet = signed();
    sheet.summary.rows = 1;
    expect(() => validateCommercialSheetSource(sheet, brandId, hash)).toThrow("CORE_SHEET_INTEGRITY_INVALID");
  });
});

describe("WOOLY explicit read-only price-list homologation", () => {
  const prices = (s:TriangleSnapshot) => compareCommercial(s).filter(r=>r.domain==="PRICE");
  it("accepts the exact authorized pair and preserves non-executable output",()=>{
    const s=triangular();
    expect(prices(s)[0]).toMatchObject({status:"MISSING_IN_PRODUCTION",executable:false});
    expect(prices(s)[0].reasons).not.toContain("PRICE_LIST_UNVERIFIED");
    expect(commercialReport(s,prices(s).map(r=>r.key))).toMatchObject({applicable:false,writeAuthorized:false,writesExecuted:0});
  });
  it("rejects unknown TEST list even with PEN",()=>{
    const s=triangular();s.test.defaultPriceList={code:"OTHER",currency:"PEN"};
    expect(prices(s)[0]).toMatchObject({status:"BLOCKED",reasons:["PRICE_LIST_UNVERIFIED"]});
  });
  it("rejects unknown production list even with PEN",()=>{
    const s=triangular();s.production.defaultPriceList={code:"OTHER",currency:"PEN"};
    expect(prices(s)[0].reasons).toContain("PRICE_LIST_UNVERIFIED");
  });
  it("rejects identical but unauthorized codes",()=>{
    const s=triangular();s.production.defaultPriceList=s.test.defaultPriceList;
    expect(prices(s)[0].reasons).toContain("PRICE_LIST_UNVERIFIED");
  });
  it("rejects reversed mapping",()=>{
    const s=triangular();[s.test.defaultPriceList,s.production.defaultPriceList]=[s.production.defaultPriceList,s.test.defaultPriceList];
    expect(prices(s)[0].reasons).toContain("PRICE_LIST_UNVERIFIED");
  });
  it("rejects missing list",()=>{
    const s=triangular();s.production.defaultPriceList=null;
    expect(prices(s)[0].reasons).toContain("PRICE_LIST_UNVERIFIED");
  });
  it("rejects different currency",()=>{
    const s=triangular();s.production.defaultPriceList={code:"WOOLY-DEFAULT",currency:"USD"};
    expect(prices(s)[0].reasons).toContain("PRICE_LIST_UNVERIFIED");
  });
  it("preserves protected product conflicts after homologation",()=>{
    const s=triangular();s.sheet.tabs[0].rows[0].code="CT-554";
    s.test.products[0].code="CT-554";s.production.products[0].code="CT-554";
    expect(prices(s)[0]).toMatchObject({status:"PROTECTED_CONFLICT",executable:false});
  });
  it("preserves duplicate identity quarantine after homologation",()=>{
    const s=triangular();s.sheet.tabs[0].rows.push({...s.sheet.tabs[0].rows[0],rowNumber:3});
    expect(prices(s)).toHaveLength(0);
    expect(compareCommercial(s).find(r=>r.code==="A")?.reasons).toContain("IDENTITY_CONFLICT");
  });
});

describe("02D price recovery preview",()=>{
  const digest=async (value:string)=>createHash("sha256").update(value).digest("hex");
  function recoveryFixture(){
    const s=triangular();
    s.production.products[0].id="123e4567-e89b-42d3-a456-426614174000";
    s.production.products[0].updatedAt="2026-12-10T00:00:00Z";
    return s;
  }
  it("binds recovery to production identity and simulates without writing",async()=>{
    const p=await buildRecoveryPreview(recoveryFixture(),digest);
    expect(p.summary).toMatchObject({products:1,scales:1,unitScales:1,wholesaleScales:0});
    expect(p.items[0]).toMatchObject({productId:"123e4567-e89b-42d3-a456-426614174000",unitPriceMinor:500,executable:false});
    expect(p.simulation).toMatchObject({currentPricedProducts:0,projectedPricedProducts:1,currentTiers:0,projectedTiers:1});
    expect(p).toMatchObject({applicable:false,writeAuthorized:false,writesExecuted:0});
  });
  it("excludes unverified destination identity",()=>expect(projectRecovery(triangular()).items).toHaveLength(0));
  it("excludes destination barcode mismatch",()=>{
    const s=recoveryFixture();s.sheet.tabs[0].rows[0].barcode="A";s.production.products[0].barcode="B";
    expect(projectRecovery(s).exclusions.some(e=>e.reasons.includes("BARCODE_MISMATCH"))).toBe(true);
    expect(projectRecovery(s).items).toHaveLength(0);
  });
  it("never overwrites an existing scale",()=>{
    const s=recoveryFixture();s.production.products[0].pricing={currency:"PEN",tiers:[{minimumQuantity:1,unitPrice:6}]};
    expect(projectRecovery(s).items).toHaveLength(0);
  });
  it("invalidates changed source content",async()=>{
    const s=recoveryFixture();const p=await buildRecoveryPreview(s,digest);
    expect(await revalidateRecoveryPreview(p,s,digest)).toBe(true);
    s.production.products[0].updatedAt="2026-12-10T01:00:00Z";
    expect(await revalidateRecoveryPreview(p,s,digest)).toBe(false);
  });
  it("excludes the explicitly quarantined codes",()=>{
    const s=recoveryFixture();s.sheet.tabs[0].rows[0].code="TRV001";s.test.products[0].code="TRV001";s.production.products[0].code="TRV001";
    expect(projectRecovery(s).items).toHaveLength(0);
  });
});

import { directSnapshotSchema, compareDirectPrices, buildDirectPriceDataset, type DirectSnapshot } from "./CommercialReconciliationService";
function directFixture():DirectSnapshot {
  const legacy=triangular();
  const testId="123e4567-e89b-42d3-a456-426614174001";
  const prodId="123e4567-e89b-42d3-a456-426614174002";
  const token="a".repeat(64);
  legacy.test.products[0].id=testId;
  legacy.production.products[0].id=prodId;
  legacy.test.products[0].pricing.tiers.push({minimumQuantity:3,unitPrice:4});
  const side=(catalog:TriangleSnapshot["test"],productId:string,priceListId:string)=>({catalog,bulk:{contractVersion:"catalog-bulk-edit.v2" as const,brandId:catalog.brandId,exportedAt:catalog.capturedAt,products:[{productId,sku:null,pricing:{baseVersionToken:token,priceListId,priceListCode:catalog.defaultPriceList!.code,currency:"PEN",value:catalog.products[0].pricing.tiers.length?{tiers:catalog.products[0].pricing.tiers,offer:null}:null},content:{baseVersionToken:token,value:{name:"A",description:null}},inventoryPolicy:{baseVersionToken:token,value:null},inventoryBalances:[],merchandising:{baseVersionToken:token,value:null}}]}});
  return {success:true,contract:"wooly-commercial-direct.v1",test:side(legacy.test,testId,"123e4567-e89b-42d3-a456-426614174003"),production:side(legacy.production,prodId,"123e4567-e89b-42d3-a456-426614174004")};
}
describe("DIRECT-01B canonical direct prices",()=>{
  it("uses destination UUID, list, and opaque token, not source identifiers",()=>{
    const s=directFixture(),rows=compareDirectPrices(s);
    expect(rows.map(r=>r.status)).toEqual(["ADD","ADD"]);
    const plan=buildDirectPriceDataset(s,rows.map(r=>r.key));
    expect(plan.summary).toEqual({products:1,scales:2});
    const p=plan.dataset.products[0],old=s.production.bulk.products[0];
    expect(p).toEqual({...old,pricing:{...old.pricing,value:{tiers:[{minimumQuantity:1,unitPrice:5},{minimumQuantity:3,unitPrice:4}],offer:null}}});
    expect(plan.dataset.brandId).toBe(s.production.bulk.brandId);
    expect(s.production.bulk.products[0].pricing.value).toBeNull();
  });
  it("rejects a wholesale-only selection and duplicate or unknown keys",()=>{
    const s=directFixture(),rows=compareDirectPrices(s);
    expect(()=>buildDirectPriceDataset(s,[rows[1].key])).toThrow("DIRECT_UNIT_PRICE_REQUIRED");
    expect(()=>buildDirectPriceDataset(s,[rows[0].key,rows[0].key])).toThrow("DIRECT_SELECTION_INVALID");
    expect(()=>buildDirectPriceDataset(s,["unknown"])).toThrow("DIRECT_SELECTION_BLOCKED");
  });
  it("protects all existing pricing even if another quantity is missing",()=>{
    const s=directFixture(),tiers=[{minimumQuantity:1,unitPrice:8}];
    s.production.catalog.products[0].pricing={currency:"PEN",tiers};
    s.production.bulk.products[0].pricing.value={tiers,offer:null};
    expect(compareDirectPrices(s).map(r=>r.status)).toEqual(["PROTECTED","PROTECTED"]);
    expect(()=>buildDirectPriceDataset(s,compareDirectPrices(s).map(r=>r.key))).toThrow("DIRECT_SELECTION_BLOCKED");
  });
  it("protects an offer-only unit",()=>{
    const s=directFixture();
    s.production.bulk.products[0].pricing.value={tiers:[],offer:{unitPrice:3,startsAt:null,endsAt:null}};
    expect(compareDirectPrices(s).every(r=>r.status==="PROTECTED")).toBe(true);
  });
  it("preserves historical protected and quarantined codes",()=>{
    for(const code of ["CT-554","CT-533","CT-554-03","LFR164-1","TRV001"]){
      const s=directFixture();s.test.catalog.products[0].code=code;s.production.catalog.products[0].code=code;
      expect(compareDirectPrices(s).every(r=>r.status==="PROTECTED")).toBe(true);
    }
  });
  it("blocks identity mismatch and rejects changed canonical data",()=>{
    const s=directFixture();s.production.catalog.products[0].category={code:"OTHER",name:"Other"};
    expect(compareDirectPrices(s).every(r=>r.status==="BLOCKED")).toBe(true);
    s.test.bulk.products[0].pricing.value!.tiers=[{minimumQuantity:1,unitPrice:99}];
    expect(directSnapshotSchema.safeParse(s).success).toBe(false);
  });
  it("rejects wrong brand, list or missing canonical tokens",()=>{
    const s=directFixture();s.production.bulk.products[0].pricing.baseVersionToken="";
    expect(directSnapshotSchema.safeParse(s).success).toBe(false);
    const t=directFixture();t.production.bulk.brandId=t.test.bulk.brandId;
    expect(directSnapshotSchema.safeParse(t).success).toBe(false);
    const p=directFixture();p.production.bulk.products[0].pricing.priceListCode="OTHER";
    expect(directSnapshotSchema.safeParse(p).success).toBe(false);
  });
});

import { vi, afterEach } from "vitest";
import { Readable } from "node:stream";
import { TextDecoder as NodeTextDecoder } from "node:util";
// Exercise the real middleware, not Vite's Node-only server bootstrap in JSDOM.
vi.mock("vite",()=>({createServer:vi.fn(),loadEnv:vi.fn(()=>({}))}));
vi.mock("../../../../../../scripts/vite/woolyViteShared",()=>({REPO_ROOT:process.cwd()}));
import { coreSyncReadMiddleware } from "../../../../../../scripts/vite/woolyAdminDevMount";
type LocalHandler=ReturnType<typeof coreSyncReadMiddleware>;
const localRequest=(handler:LocalHandler,route:string,method:"GET"|"POST",body?:unknown,origin="http://localhost:8000")=>new Promise<{status:number;body:any}>((resolve,reject)=>{
  const req=Object.assign(Readable.from(body===undefined?[]:[JSON.stringify(body)]),{
    url:route,method,socket:{remoteAddress:"127.0.0.1"},headers:{host:"localhost:8000",origin,"x-wooly-sync":"1","content-type":"application/json",cookie:"jung_admin_session=synthetic-test; wooly_core_prod_session=synthetic-prod"},
  }) as unknown as Parameters<LocalHandler>[0];
  const response={statusCode:200,setHeader:vi.fn(),end(raw:string){resolve({status:response.statusCode,body:JSON.parse(raw)});}};
  const res=response as unknown as Parameters<LocalHandler>[1];
  handler(req,res,()=>reject(Error("DIRECT_ROUTE_NOT_HANDLED")));
});
describe("DIRECT-01B.1 isolated middleware transport",()=>{
  afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
  it.each(["PRICE","MERCHANDISING","COMMERCIAL"] as const)("requires a validated %s plan, preserves sessions and verifies the exact selected unit without accessing Sheets",async(domain)=>{
    // The middleware runs in Node, whereas this suite uses JSDOM.
    vi.stubGlobal("TextDecoder",NodeTextDecoder);
    if(typeof AbortSignal.timeout!=="function")vi.stubGlobal("AbortSignal",{timeout:()=>new AbortController().signal});
    vi.stubEnv("WOOLY_CORE_PROD_WRITE_KEY","synthetic-write-key");
    const state=domain==="PRICE"?directFixture():domain==="MERCHANDISING"?merchandisingFixture():unifiedFixture(),prod=state.production;
    const expectedUnits=domain==="COMMERCIAL"?3:1;
    const initialPricing=JSON.stringify(prod.bulk.products[0].pricing);
    const changeSetId="123e4567-e89b-42d3-a456-426614174008",applicationId="123e4567-e89b-42d3-a456-426614174009";
    let prepared:ReturnType<typeof buildDirectPriceDataset>["dataset"]|undefined;
    let applyCalls=0;
    const fetcher=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=new URL(String(input)),side=url.hostname==="127.0.0.1"?state.test:prod;
      const headers=new Headers(init?.headers),reply=(data:unknown)=>new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json"}});
      if(url.pathname==="/admin-auth/me"){
        expect(headers.get("cookie")).toBe("jung_admin_session="+(side===state.test?"synthetic-test":"synthetic-prod"));
        return reply({authenticated:true,accesses:[{role:"ADMIN",brand:{id:side.catalog.brandId,slug:"wooly"}}]});
      }
      if(url.pathname.endsWith("/admin-configuration"))return reply({success:true,data:side.catalog});
      if(url.pathname.endsWith("/products"))return reply({success:true,data:side.catalog.products});
      if(url.pathname.endsWith("/export"))return reply(side.bulk);
      if(url.pathname.endsWith("/preview")){
        expect(side).toBe(prod);expect(headers.get("x-jung-core-write-key")).toBe("synthetic-write-key");
        expect(headers.has("cookie")).toBe(false);
        prepared=JSON.parse(String(init?.body));
        return reply({changeSet:{id:changeSetId,brandId:prod.bulk.brandId,contractVersion:"catalog-bulk-edit.v2",fingerprint:"b".repeat(64),status:"UPDATE"},preview:{status:"UPDATE",products:[{productId:prod.bulk.products[0].productId,status:"UPDATE",units:domain==="COMMERCIAL"?["pricing","merchandising","content"].map(section=>({section,status:"UPDATE"})):[{section:domain==="PRICE"?"pricing":"merchandising",status:"UPDATE"},{section:"content",status:"UNCHANGED"}]}]}});
      }
      if(url.pathname.endsWith("/apply")){
        applyCalls++;expect(prepared).toBeDefined();expect(headers.get("x-jung-core-write-key")).toBe("synthetic-write-key");
        expect(url.pathname).toBe("/catalog-bulk/change-sets/"+changeSetId+"/apply");
        prod.bulk.products[0]=prepared!.products[0];
        if(domain!=="MERCHANDISING")prod.catalog.products[0].pricing={currency:"PEN",tiers:prepared!.products[0].pricing.value!.tiers};
        else expect(JSON.stringify(prepared!.products[0].pricing)).toBe(initialPricing);
        if(domain!=="PRICE")prod.catalog.products[0].merchandising={priority:prepared!.products[0].merchandising.value!.priority,badges:[]};
        if(domain==="COMMERCIAL")prod.catalog.products[0].description=prepared!.products[0].content.value.description;
        return reply({applicationId,changeSetId,appliedAt:"2026-12-11T00:00:00.000Z",appliedUnits:expectedUnits,replayed:false});
      }
      throw Error("UNEXPECTED_UPSTREAM_ROUTE");
    });
    vi.stubGlobal("fetch",fetcher);
    const handler=coreSyncReadMiddleware("test");
    const unauthorized=await localRequest(handler,"/wooly-core-sync/direct/apply","POST",{planId:changeSetId,confirmed:true});
    expect(unauthorized).toMatchObject({status:409,body:{code:"DIRECT_PLAN_EXPIRED_OR_INVALID"}});expect(applyCalls).toBe(0);
    const read=await localRequest(handler,"/wooly-core-sync/direct","GET");
    expect(read.status,JSON.stringify(read.body)).toBe(200);
    const parsed=directSnapshotSchema.parse(read.body);
    const selection=(domain==="PRICE"?compareDirectPrices(parsed):domain==="MERCHANDISING"?compareDirectMerchandising(parsed):compareDirectCommercial(parsed).filter(isDirectCommercialEligible)).map(r=>r.key);
    const summary=domain==="PRICE"?{products:1,scales:2}:domain==="MERCHANDISING"?{products:1,fields:2}:{products:1,fields:5,units:3,scales:2};
    const preview=await localRequest(handler,"/wooly-core-sync/direct/preview","POST",domain==="PRICE"?{selection}:{selection,domain});
    expect(preview.status,JSON.stringify(preview.body)).toBe(200);expect(preview.body.summary).toEqual(summary);
    expect(applyCalls).toBe(0);
    const rejected=await localRequest(handler,"/wooly-core-sync/direct/apply","POST",{planId:preview.body.planId,confirmed:true},"https://untrusted.invalid");
    expect(rejected.status).toBe(403);expect(applyCalls).toBe(0);
    const applied=await localRequest(handler,"/wooly-core-sync/direct/apply","POST",{planId:preview.body.planId,confirmed:true});
    expect(applied.status,JSON.stringify(applied.body)).toBe(200);expect(applied.body).toMatchObject({verified:true,receipt:{applicationId,changeSetId,appliedUnits:expectedUnits},summary});
    const replay=await localRequest(handler,"/wooly-core-sync/direct/apply","POST",{planId:preview.body.planId,confirmed:true});
    expect(replay.status).toBe(409);expect(applyCalls).toBe(1);
    expect(fetcher.mock.calls.some(([url])=>String(url).includes("google-sheets"))).toBe(false);
  });
});


import { compareDirectMerchandising,buildDirectMerchandisingDataset,verifyDirectMerchandisingProduct } from "./CommercialReconciliationService";
function merchandisingFixture(){
  const s=directFixture();
  for(const [side,priority,codes] of [[s.test,8,["NUEVO"]],[s.production,2,["DESTACADO"]]] as const){
    side.bulk.products[0].merchandising.value={priority,manualBadgeCodes:[...codes]};
    side.catalog.products[0].merchandising={priority,badges:[]};
    side.catalog.badgeDefinitions=[{code:"NUEVO",label:"Nuevo",status:"ACTIVE",kind:"MANUAL"},{code:"DESTACADO",label:"Destacado",status:"ACTIVE",kind:"MANUAL"}];
  }
  return s;
}
describe("SYNC-02A prioridad y badges",()=>{
  it("only updates selected priority and preserves the existing manual badges and all other units",()=>{
    const s=merchandisingFixture(),old=s.production.bulk.products[0];
    const rows=compareDirectMerchandising(s);
    expect(rows.map(r=>r.status)).toEqual(["UPDATE","UPDATE"]);
    const plan=buildDirectMerchandisingDataset(s,[rows[0].key]);
    expect(plan.summary).toEqual({products:1,fields:1});
    expect(plan.dataset.products[0]).toEqual({...old,merchandising:{...old.merchandising,value:{priority:8,manualBadgeCodes:["DESTACADO"]}}});
    expect(verifyDirectMerchandisingProduct(plan.dataset.products[0],plan.dataset.products[0])).toBe(true);
    expect(verifyDirectMerchandisingProduct({...plan.dataset.products[0],pricing:{...old.pricing,baseVersionToken:"b".repeat(64)}},plan.dataset.products[0])).toBe(false);
  });
  it("blocks unhomologated badges, but never copies calculated badges",()=>{
    const s=merchandisingFixture();s.production.catalog.badgeDefinitions=[];
    const rows=compareDirectMerchandising(s);
    expect(rows[0].status).toBe("UPDATE");expect(rows[1].reason).toBe("BADGE_DEFINITION_UNVERIFIED");
    expect(()=>buildDirectMerchandisingDataset(s,[rows[1].key])).toThrow("DIRECT_SELECTION_BLOCKED");
  });
  it("requires both fields to create a previously absent merchandising unit",()=>{
    const s=merchandisingFixture();s.production.catalog.products[0].merchandising=null;s.production.bulk.products[0].merchandising.value=null;
    const rows=compareDirectMerchandising(s);
    expect(()=>buildDirectMerchandisingDataset(s,[rows[0].key])).toThrow("MERCHANDISING_NEW_UNIT_REQUIRES_BOTH_FIELDS");
    expect(buildDirectMerchandisingDataset(s,rows.map(r=>r.key)).dataset.products[0].merchandising.value).toEqual({priority:8,manualBadgeCodes:["NUEVO"]});
  });
  it("blocks absent source deletion and identity mismatch",()=>{
    const s=merchandisingFixture();s.test.catalog.products[0].merchandising=null;s.test.bulk.products[0].merchandising.value=null;
    expect(compareDirectMerchandising(s).every(r=>r.status==="BLOCKED")).toBe(true);
    const t=merchandisingFixture();t.production.catalog.products[0].category={code:"OTHER",name:"Other"};
    expect(compareDirectMerchandising(t).every(r=>r.status==="BLOCKED")).toBe(true);
  });
});


import { compareDirectCommercial,buildDirectCommercialDataset,isDirectCommercialEligible,verifyDirectCommercialProduct,buildDirectCreationPlan,verifyDirectCreatedProduct } from "./CommercialReconciliationService";
function unifiedFixture(){
  const s=merchandisingFixture();
  for(const side of [s.test,s.production]){
    side.catalog.badgeDefinitions=side.catalog.badgeDefinitions.map(d=>({...d,code:d.code.toLowerCase()}));
    side.bulk.products[0].merchandising.value!.manualBadgeCodes=side.bulk.products[0].merchandising.value!.manualBadgeCodes.map(c=>c.toLowerCase());
  }
  s.test.catalog.products[0].description="Nuevo contenido";
  s.test.bulk.products[0].content.value.description="Nuevo contenido";
  return s;
}
describe("SYNC-02B unified canonical plan",()=>{
  it("merges price, priority, badges and content into one product with exact expected units",()=>{
    const s=unifiedFixture(),rows=compareDirectCommercial(s).filter(isDirectCommercialEligible);
    const plan=buildDirectCommercialDataset(s,rows.map(r=>r.key));
    expect(plan.summary).toEqual({products:1,fields:5,units:3,scales:2});
    expect(plan.units.map(u=>u.section)).toEqual(["content","merchandising","pricing"]);
    expect(plan.dataset.products[0].content.value.description).toBe("Nuevo contenido");
    expect(plan.dataset.products[0].merchandising.value).toEqual({priority:8,manualBadgeCodes:["nuevo"]});
    expect(verifyDirectCommercialProduct(plan.dataset.products[0],plan.dataset.products[0],plan.units.map(u=>u.section))).toBe(true);
  });
  it("preserves existing prices while applying priority alone",()=>{
    const s=unifiedFixture(),p=s.production.bulk.products[0];
    p.pricing.value={tiers:[{minimumQuantity:1,unitPrice:8}],offer:null};
    s.production.catalog.products[0].pricing={currency:"PEN",tiers:p.pricing.value.tiers};
    const rows=compareDirectCommercial(s),key=rows.find(r=>r.field==="PRIORITY")!.key;
    const plan=buildDirectCommercialDataset(s,[key]);
    expect(plan.dataset.products[0].pricing).toEqual(p.pricing);
    expect(plan.dataset.products[0].merchandising.value?.manualBadgeCodes).toEqual(["destacado"]);
    expect(verifyDirectCommercialProduct({...plan.dataset.products[0],pricing:{...p.pricing,baseVersionToken:"b".repeat(64)}},plan.dataset.products[0],["merchandising"])).toBe(false);
  });
  it("shows unsupported differences without making them executable",()=>{
    const s=unifiedFixture();s.test.catalog.products[0].barcode="123";
    const rows=compareDirectCommercial(s),r=rows.find(r=>r.field==="BARCODE")!;
    expect(r.status).toBe("BLOCKED");expect(isDirectCommercialEligible(r)).toBe(false);
    expect(()=>buildDirectCommercialDataset(s,[r.key])).toThrow("DIRECT_SELECTION_BLOCKED");
  });
  it("updates an explicit inventory policy without touching stock balances",()=>{
    const s=unifiedFixture();
    s.test.bulk.products[0].inventoryPolicy.value={tracked:true,availabilityOverride:"PREORDER"};
    s.production.bulk.products[0].inventoryPolicy.value={tracked:true,availabilityOverride:null};
    const row=compareDirectCommercial(s).find(r=>r.field==="AVAILABILITY")!;
    const plan=buildDirectCommercialDataset(s,[row.key]);
    expect(plan.units[0].section).toBe("inventory-policy");
    expect(plan.dataset.products[0].inventoryPolicy.value).toEqual({tracked:true,availabilityOverride:"PREORDER"});
    expect(plan.dataset.products[0].inventoryBalances).toEqual(s.production.bulk.products[0].inventoryBalances);
  });
});


describe("SYNC-03A altas y precios comerciales",()=>{
  it("admits a new DRAFT with positive prices, maps category to destination and never copies the TEST id",()=>{
    const s=directFixture(),p=s.test.catalog.products[0];
    const cat=p.category!.code;
    p.slug="producto-nuevo";
    s.test.catalog.categories=[{code:cat,name:"Categoria",slug:"cat",status:"ACTIVE"}];
    s.production.catalog.categories=[{id:"123e4567-e89b-42d3-a456-426614174006",code:cat,name:"Categoria",slug:"cat",status:"ACTIVE"}];
    s.production.catalog.products[0].code="OTHER";
    const row=compareDirectCommercial(s).find(r=>r.field==="PRODUCT_CREATE")!;
    expect(row.status).toBe("ADD");
    const plan=buildDirectCreationPlan(s,[row.key]),item=plan.creates[0];
    expect(item.body).toMatchObject({code:p.code,slug:p.slug,brandId:s.production.bulk.brandId,categoryId:s.production.catalog.categories[0].id,status:"DRAFT",tiers:p.pricing.tiers});
    expect(item.body).not.toHaveProperty("id");
    expect(()=>buildDirectCommercialDataset(s,[row.key])).toThrow();
    expect(verifyDirectCreatedProduct(s,item)).toBe(false);
    s.production.catalog.categories[0].status="INACTIVE";
    expect(()=>buildDirectCreationPlan(s,[row.key])).toThrow();
  });
  it("updates existing price tiers in commercial mode without weakening recovery and preserves unselected scales",()=>{
    const s=directFixture(),p=s.production.bulk.products[0];
    const tiers=[{minimumQuantity:1,unitPrice:8},{minimumQuantity:6,unitPrice:3}];
    p.pricing.value={tiers,offer:null};
    s.production.catalog.products[0].pricing={currency:"PEN",tiers};
    const rows=compareDirectCommercial(s).filter(r=>r.field==="PRICE");
    const row=rows.find(r=>r.detail==="Cantidad 1")!;
    expect(row.status).toBe("UPDATE");
    expect(compareDirectPrices(s).find(r=>r.quantity===1)?.status).toBe("PROTECTED");
    const plan=buildDirectCommercialDataset(s,[row.key]);
    expect(plan.dataset.products[0].pricing.value?.tiers).toEqual([{minimumQuantity:1,unitPrice:5},{minimumQuantity:6,unitPrice:3}]);
    p.pricing.value.offer={unitPrice:6,startsAt:null,endsAt:null};
    expect(compareDirectCommercial(s).find(r=>r.key===row.key)?.status).toBe("PROTECTED");
  });
});


describe("SYNC-03A transporte de altas",()=>{
  afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
  it("creates only after a current confirmation, includes tiers, verifies a new destination id, and denies replay",async()=>{
    vi.stubGlobal("TextDecoder",NodeTextDecoder);
    if(typeof AbortSignal.timeout!=="function")vi.stubGlobal("AbortSignal",{timeout:()=>new AbortController().signal});
    vi.stubEnv("WOOLY_CORE_PROD_WRITE_KEY","synthetic-write-key");
    const state=directFixture(),source=state.test.catalog.products[0],prod=state.production;
    const category=source.category!.code,catId="123e4567-e89b-42d3-a456-426614174006",newId="123e4567-e89b-42d3-a456-426614174007";
    source.slug="nuevo-producto";
    state.test.catalog.categories=[{code:category,name:"Categoria",slug:"cat",status:"ACTIVE"}];
    prod.catalog.categories=[{id:catId,code:category,name:"Categoria",slug:"cat",status:"ACTIVE"}];
    prod.catalog.products[0].code="EXISTING";
    let writes=0;
    vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=new URL(String(input)),side=url.hostname==="127.0.0.1"?state.test:prod;
      const reply=(data:unknown)=>new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json"}});
      if(url.pathname==="/admin-auth/me")return reply({authenticated:true,accesses:[{role:"ADMIN",brand:{id:side.catalog.brandId,slug:"wooly"}}]});
      if(url.pathname.endsWith("/admin-configuration"))return reply({success:true,data:side.catalog});
      if(url.pathname==="/products"&&init?.method==="POST"){
        expect(side).toBe(prod);
        expect(new Headers(init.headers).get("x-jung-core-write-key")).toBe("synthetic-write-key");
        const body=JSON.parse(String(init.body));
        expect(body).toMatchObject({brandId:prod.bulk.brandId,categoryId:catId,status:"DRAFT",code:source.code,tiers:source.pricing.tiers});
        expect(body).not.toHaveProperty("id");
        writes++;
        prod.catalog.products.push({...source,id:newId,status:"DRAFT",barcode:body.barcode,sunatCode:body.sunatCode,description:body.description??null,merchandising:null,offer:null});
        const old=prod.bulk.products[0];
        prod.bulk.products.push({...old,productId:newId,pricing:{...old.pricing,value:{tiers:body.tiers,offer:null}},content:{...old.content,value:{name:body.name,description:body.description??null}}});
        return reply({success:true});
      }
      if(url.pathname.endsWith("/products"))return reply({success:true,data:side.catalog.products});
      if(url.pathname.endsWith("/export"))return reply(side.bulk);
      throw Error("UNEXPECTED_UPSTREAM_ROUTE "+url.pathname);
    }));
    const handler=coreSyncReadMiddleware("test");
    const read=await localRequest(handler,"/wooly-core-sync/direct","GET");
    expect(read.status).toBe(200);
    const row=compareDirectCommercial(directSnapshotSchema.parse(read.body)).find(r=>r.field==="PRODUCT_CREATE")!;
    const preview=await localRequest(handler,"/wooly-core-sync/direct/preview","POST",{domain:"COMMERCIAL",selection:[row.key]});
    expect(preview.status,JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({kind:"CREATE",summary:{products:1,scales:2}});
    expect(writes).toBe(0);
    const denied=await localRequest(handler,"/wooly-core-sync/direct/apply","POST",{planId:preview.body.planId,confirmed:true},"https://untrusted.invalid");
    expect(denied.status).toBe(403);
    const applied=await localRequest(handler,"/wooly-core-sync/direct/apply","POST",{planId:preview.body.planId,confirmed:true});
    expect(applied.status,JSON.stringify(applied.body)).toBe(200);
    expect(applied.body).toMatchObject({kind:"CREATE",verified:true,created:[source.code]});
    expect(writes).toBe(1);
    const replay=await localRequest(handler,"/wooly-core-sync/direct/apply","POST",{planId:preview.body.planId,confirmed:true});
    expect(replay.status).toBe(409);
    expect(writes).toBe(1);
  });
});


// SYNC-03B uses only verified STOCK, never TEST reservations or TEST UUIDs.
function stockFixture(){
  const s=unifiedFixture();
  const testId="9b7083f3-9001-48ec-b908-357e0b8360d2",prodId="a8e8b4a1-10dd-4e7c-a2c4-fee1abff4bc7",other="123e4567-e89b-42d3-a456-426614174012";
  const token="c".repeat(64);
  s.test.catalog.inventoryLocations=[{id:testId,code:"WOOLY-PRINCIPAL",name:"Principal",status:"ACTIVE",countsForPublicCatalog:true}];
  s.production.catalog.inventoryLocations=[{id:prodId,code:"WOOLY-GENERAL",name:"General",status:"ACTIVE",countsForPublicCatalog:true},{id:other,code:"OTHER",name:"Otro",status:"ACTIVE",countsForPublicCatalog:true}];
  s.test.bulk.products[0].inventoryBalances=[{locationId:testId,locationCode:"WOOLY-PRINCIPAL",baseVersionToken:token,value:{onHand:200,reserved:6}}];
  s.production.bulk.products[0].inventoryBalances=[{locationId:prodId,locationCode:"WOOLY-GENERAL",baseVersionToken:token,value:{onHand:80,reserved:12}},{locationId:other,locationCode:"OTHER",baseVersionToken:token,value:{onHand:40,reserved:3}}];
  s.test.catalog.products[0].inventory.balances=[{locationCode:"WOOLY-PRINCIPAL",locationName:"Principal",onHand:200,reserved:6,available:194}];
  s.production.catalog.products[0].inventory.balances=[{locationCode:"WOOLY-GENERAL",locationName:"General",onHand:80,reserved:12,available:68},{locationCode:"OTHER",locationName:"Otro",onHand:40,reserved:3,available:37}];
  return {s,testId,prodId,other,token};
}
describe("SYNC-03B STOCK",()=>{
  it("copies only onHand and preserves destination reservations, IDs, and other location tokens",()=>{
    const {s,prodId,token}=stockFixture();
    const row=compareDirectCommercial(s).find(r=>r.field==="INVENTORY_BALANCE"&&r.detail==="STOCK")!;
    expect(row).toMatchObject({status:"UPDATE",test:200,production:80});
    const plan=buildDirectCommercialDataset(s,[row.key]),old=s.production.bulk.products[0],target=plan.dataset.products[0];
    expect(plan.units).toEqual([{productId:old.productId,section:"inventory-balance",key:prodId}]);
    expect(target.inventoryBalances[0]).toEqual({...old.inventoryBalances[0],value:{onHand:200,reserved:12}});
    expect(target.inventoryBalances[1]).toEqual(old.inventoryBalances[1]);
    expect(target.pricing).toEqual(old.pricing);
    const actual={...target,inventoryBalances:target.inventoryBalances.map(b=>b.locationId===prodId?{...b,baseVersionToken:"d".repeat(64)}:b)};
    expect(verifyDirectCommercialProduct(actual,target,["inventory-balance"],[prodId])).toBe(true);
    expect(verifyDirectCommercialProduct({...actual,inventoryBalances:actual.inventoryBalances.map(b=>b.locationId===prodId?{...b,value:{onHand:200,reserved:6}}:b)},target,["inventory-balance"],[prodId])).toBe(false);
    expect(verifyDirectCommercialProduct({...actual,inventoryBalances:actual.inventoryBalances.map(b=>b.locationId===prodId?b:{...b,baseVersionToken:"e".repeat(64)})},target,["inventory-balance"],[prodId])).toBe(false);
    expect(target.inventoryBalances[0].baseVersionToken).toBe(token);
  });
  it("creates the missing STOCK balance, keeping a new destination reservation count at zero",()=>{
    const {s,prodId}=stockFixture();
    s.production.bulk.products[0].inventoryBalances[0].value=null;
    s.production.catalog.products[0].inventory.balances=s.production.catalog.products[0].inventory.balances.filter(b=>b.locationCode!=="WOOLY-GENERAL");
    const row=compareDirectCommercial(s).find(r=>r.field==="INVENTORY_BALANCE"&&r.detail==="STOCK")!;
    expect(row).toMatchObject({status:"UPDATE",production:null});
    const target=buildDirectCommercialDataset(s,[row.key]).dataset.products[0];
    expect(target.inventoryBalances.find(b=>b.locationId===prodId)?.value).toEqual({onHand:200,reserved:0});
  });
  it("blocks source stock below production reservations and never imports absent stock",()=>{
    const {s}=stockFixture();
    s.test.bulk.products[0].inventoryBalances[0].value={onHand:5,reserved:0};
    s.test.catalog.products[0].inventory.balances[0]={locationCode:"WOOLY-PRINCIPAL",locationName:"Principal",onHand:5,reserved:0,available:5};
    let row=compareDirectCommercial(s).find(r=>r.field==="INVENTORY_BALANCE"&&r.detail==="STOCK")!;
    expect(row.reason).toBe("STOCK_BELOW_PRODUCTION_RESERVATIONS");
    expect(()=>buildDirectCommercialDataset(s,[row.key])).toThrow("DIRECT_SELECTION_BLOCKED");
    s.test.bulk.products[0].inventoryBalances[0].value=null;s.test.catalog.products[0].inventory.balances=[];
    row=compareDirectCommercial(s).find(r=>r.field==="INVENTORY_BALANCE"&&r.detail==="STOCK")!;
    expect(row.reason).toBe("SOURCE_ABSENT_NO_DELETE");
  });
  it("blocks ambiguous, inactive, unverified locations and mismatched balances",()=>{
    const {s}=stockFixture();
    s.production.catalog.inventoryLocations![0].status="INACTIVE";
    expect(compareDirectCommercial(s).some(r=>r.field==="INVENTORY_BALANCE"&&isDirectCommercialEligible(r))).toBe(false);
    s.production.catalog.inventoryLocations![0].status="ACTIVE";
    s.production.catalog.inventoryLocations!.push({...s.production.catalog.inventoryLocations![0],id:"123e4567-e89b-42d3-a456-426614174013",code:"WOOLY-GENERAL"});
    expect(compareDirectCommercial(s).some(r=>r.field==="INVENTORY_BALANCE"&&isDirectCommercialEligible(r))).toBe(false);
    s.production.catalog.inventoryLocations!.pop();
    s.test.catalog.products[0].inventory.balances[0].onHand=199;
    expect(compareDirectCommercial(s).find(r=>r.field==="INVENTORY_BALANCE"&&r.detail==="STOCK")?.reason).toBe("STOCK_LOCATION_OR_BALANCE_UNVERIFIED");
  });
});
