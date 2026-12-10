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
