import { render,screen } from "@testing-library/react";
import { describe,it,expect } from "vitest";
import CommercialPriceSyncPanel from "./CommercialPriceSyncPanel";
describe("READ_ONLY price panel",()=>{it("renders with application disabled and explicit source limitation",()=>{render(<CommercialPriceSyncPanel/>);expect(screen.getByRole("button",{name:"Aplicar precios a PRODUCCIÓN"})).toBeDisabled();expect(screen.getByText(/Catálogo Maestro original/)).toBeInTheDocument();});});
