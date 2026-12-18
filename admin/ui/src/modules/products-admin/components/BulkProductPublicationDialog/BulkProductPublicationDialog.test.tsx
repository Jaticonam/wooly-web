import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "@/modules/admin-auth/services/AdminAuthClient";
import BulkProductPublicationDialog from "./BulkProductPublicationDialog";

afterEach(() => { vi.restoreAllMocks(); });

it("counts only authorized attempts and refreshes only confirmed IDs", async () => {
  const products = ["a", "b", "c"].map(id => ({
    id, code: id, title: id, status: "borrador" as const,
    category: "flores", img: "", description: "", price_1: 10,
  }));
  vi.spyOn(api, "loadAdminProductPublicationReadiness").mockImplementation(async (_, productId) => ({
    success: true as const,
    data: {
      productId, ready: productId !== "c", reasons: [], warnings: [],
      blockers: productId === "c" ? ["PRICING_INVALID"] : [], requiredConfirmations: [],
    },
  }));
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const publish = vi.spyOn(api, "publishAdminProduct").mockImplementation(async (_, id) => {
    if (id === "b") await pending;
    return { success: true as const, message: "OK", data: { id: "a", status: "PUBLISHED" } };
  });
  const refresh = vi.fn().mockResolvedValue(undefined);
  render(<BulkProductPublicationDialog open brandId="test" products={products}
    onClose={vi.fn()} onPublished={refresh} />);
  const button = await screen.findByRole("button", { name: "Publicar 2 autorizados" });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1"));
  expect(screen.getByRole("progressbar")).toHaveAttribute("max", "2");
  expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
  finish();
  expect(await screen.findByText("Proceso finalizado con observaciones")).toBeInTheDocument();
  expect(publish.mock.calls.map(call => call[1])).toEqual(["a", "b"]);
  expect(refresh).toHaveBeenCalledWith(["a"]);
});
