import { describe, expect, it } from "vitest";
import { clearCreationAttempt, readCreationAttempt, reserveCreationAttempt } from "./ProductCreationJournal";
function storage(): Storage {
  const values=new Map<string,string>();
  return {getItem:(key)=>values.get(key)??null,setItem:(key,value)=>{values.set(key,value);},removeItem:key=>{values.delete(key);},clear:()=>values.clear(),key:index=>[...values.keys()][index]??null,get length(){return values.size;}};
}
describe("ProductCreationJournal",()=>{
  it("reserva sin alterar ceros y bloquea otro intento hasta conciliar",()=>{
    const store=storage(), query={brandId:"b",code:"001Ab",barcode:"0001"};
    const pending=reserveCreationAttempt(store,query);
    expect(readCreationAttempt(store,"b")).toEqual(pending);
    expect(pending.code).toBe("001Ab");
    expect(pending.barcode).toBe("0001");
    expect(()=>reserveCreationAttempt(store,{...query,code:"other"})).toThrow("pendiente");
    expect(()=>clearCreationAttempt(store,"b","different")).toThrow("cambió");
    clearCreationAttempt(store,"b",pending.attemptId);
    expect(readCreationAttempt(store,"b")).toBeNull();
  });
  it("falla cerrado ante registro dañado",()=>{
    const store=storage();
    store.setItem("wooly:product-creation:pending:v1:b","broken");
    expect(()=>reserveCreationAttempt(store,{brandId:"b",code:"A"})).toThrow();
  });
});
