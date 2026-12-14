import { render,screen } from "@testing-library/react";
import { describe,it,expect } from "vitest";
import CommercialPriceSyncPanel from "./CommercialPriceSyncPanel";
describe("READ_ONLY price panel",()=>{it("renders with application disabled and explicit source limitation",()=>{render(<CommercialPriceSyncPanel/>);expect(screen.getByRole("button",{name:"Aplicar precios a PRODUCCIÓN"})).toBeDisabled();expect(screen.getByText(/Catálogo Maestro original/)).toBeInTheDocument();});});

describe("02D recovery controls",()=>{it("requires a snapshot before generating a lot",()=>{render(<CommercialPriceSyncPanel/>);expect(screen.getByRole("button",{name:"Generar lote de recuperación"})).toBeDisabled();expect(screen.getByRole("button",{name:"Aplicar precios a PRODUCCIÓN"})).toBeDisabled();});});


describe("DIRECT-01B controls",()=>{it("starts with direct consultation enabled and application blocked until CORE validates a plan",()=>{render(<CommercialPriceSyncPanel/>);expect(screen.getByRole("button",{name:"Consultar TEST y PRODUCCIÓN"})).toBeEnabled();expect(screen.getByRole("button",{name:"Aplicar lote directo a PRODUCCIÓN"})).toBeDisabled();expect(screen.queryByRole("button",{name:"Validar lote en CORE"})).not.toBeInTheDocument();});});


describe("SYNC-02A merchandising controls",()=>{it("starts with separate consultation and production application disabled",()=>{render(<CommercialPriceSyncPanel/>);expect(screen.getByRole("button",{name:"Consultar prioridad y badges"})).toBeEnabled();expect(screen.getByRole("button",{name:"Aplicar prioridad y badges a PRODUCCIÓN"})).toBeDisabled();expect(screen.queryByRole("button",{name:"Validar prioridad y badges en CORE"})).not.toBeInTheDocument();});});
