import { render,screen } from "@testing-library/react";
import { describe,it,expect } from "vitest";
import CommercialPriceSyncPanel from "./CommercialPriceSyncPanel";
describe("SYNC-02B unified commercial center",()=>{
  it("renders one consultation and one application control, blocked until CORE validates the selection",()=>{
    render(<CommercialPriceSyncPanel/>);
    expect(screen.getAllByRole("button",{name:"Consultar TEST y PRODUCCIÓN"})).toHaveLength(1);
    expect(screen.getAllByRole("button",{name:"Aplicar cambios a PRODUCCIÓN"})).toHaveLength(1);
    expect(screen.getByRole("button",{name:"Aplicar cambios a PRODUCCIÓN"})).toBeDisabled();
    expect(screen.queryByRole("button",{name:"Validar selección en CORE"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Consultar prioridad y badges"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Consultar las tres fuentes"})).not.toBeInTheDocument();
  });
});
