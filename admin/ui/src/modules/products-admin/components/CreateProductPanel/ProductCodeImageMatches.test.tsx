import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import ProductCodeImageMatches from "./ProductCodeImageMatches";
import { loadWoolyImageManifest, matchProductCodeImages } from "./WoolyProductCodeImages";
vi.mock("./WoolyProductCodeImages",()=>({loadWoolyImageManifest:vi.fn(),matchProductCodeImages:vi.fn()}));
afterEach(()=>vi.resetAllMocks());
it("oculta búsqueda vacía y muestra solo fotografías del código vigente",async()=>{
  vi.mocked(loadWoolyImageManifest).mockResolvedValue([]);
  vi.mocked(matchProductCodeImages).mockImplementation((_manifest,code)=>code==="CT-554" ? [{id:"photo",url:"https://example.com/photo.jpg",position:1,isPrimary:true}] as ReturnType<typeof matchProductCodeImages> : []);
  const {rerender}=render(<ProductCodeImageMatches code="" matchesOnly/>);
  expect(screen.queryByText("Fotografías del código")).not.toBeInTheDocument();
  rerender(<ProductCodeImageMatches code="CT-554" matchesOnly/>);
  expect(screen.queryByText("Fotografías del código")).not.toBeInTheDocument();
  expect(await screen.findByRole("img",{name:"Fotografía 1 del producto CT-554"})).toBeVisible();
  rerender(<ProductCodeImageMatches code="OTHER" matchesOnly/>);
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
  await waitFor(()=>expect(matchProductCodeImages).toHaveBeenCalledWith([],"OTHER"));
  expect(screen.queryByText("Fotografías del código")).not.toBeInTheDocument();
});
