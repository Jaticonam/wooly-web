import { describe, expect, it } from "vitest";
import type { Product } from "@wooly/contracts/types/product";
import type { CreatedCanonicalProduct } from "../integrations/jungCore/JungCoreProductCreation";
import { resolveCreatedProfile } from "./ProductCreationHandoff";
const created: CreatedCanonicalProduct = {id:"new",brandId:"b",categoryId:"c",code:"0001",name:"Ramo",sku:null,status:"DRAFT",barcode:"0002",sunatCode:null};
const product: Product = {id:"new",code:"0001",title:"Ramo",category:"flores",description:"Real",price_1:5,price_6:4,stock:null,img:"",status:"borrador",barcode:"0002",sunatCode:null};
describe("ProductCreationHandoff",()=>{
  it("abre únicamente el objeto real del snapshot nuevo, por id e identidad",()=>{
    expect(resolveCreatedProfile([{...product,id:"other"},product],created,"b")).toBe(product);
    expect(resolveCreatedProfile([product],created,"other")).toBeNull();
    expect(resolveCreatedProfile([{...product,id:"other"}],created,"b")).toBeNull();
    expect(resolveCreatedProfile([product,product],created,"b")).toBeNull();
  });
  it("falla cerrado ante discrepancia de identidad, código o estado",()=>{
    for (const item of [{...product,code:"1"},{...product,title:"Otro"},{...product,barcode:"2"},{...product,sunatCode:"X"},{...product,status:"publicado"},{...product,status:"archivado"}])
      expect(resolveCreatedProfile([item],created,"b")).toBeNull();
    expect(resolveCreatedProfile([],created,"b")).toBeNull();
  });
});
