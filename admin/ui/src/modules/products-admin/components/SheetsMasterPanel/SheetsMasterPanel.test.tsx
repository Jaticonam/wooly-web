import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveCommercialSheetsTarget, requestCommercialSheets } from "@/modules/admin-auth/services/AdminAuthClient";
import SheetsMasterPanel from "./SheetsMasterPanel";
import { workbookId } from "../../integrations/WorkbookIdentity";
vi.mock("@/modules/admin-auth/services/AdminAuthClient", () => ({
  resolveCommercialSheetsTarget: vi.fn(), requestCommercialSheets: vi.fn(),
}));
const preview = {
  changeSetId: "receipt",
  fingerprint: "fingerprint",
  mode: "COMMERCIAL_TRANSFER",
  writesGoogleSheets: false,
  sourceMetadataIgnored: true,
  applyAvailable: true,
  destructive: false,
  deletions: [],
  summary: { created: 1, updated: 1, unchanged: 0, errors: 1, pending: 1 },
  rows: [{ gid: 5, rowNumber: 4, status: "ERROR", message: "Precio inválido" }],
};
describe("Sheets master explicit CORE sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    localStorage.clear();
    vi.mocked(resolveCommercialSheetsTarget).mockResolvedValue({ brandId: "brand", workbook: "spreadsheet-fixture", userId: "u", expiresAt: "2099-01-01T00:00:00Z", role: "ADMIN" });
  });
  it("previews, applies the reserved change set and refreshes admin results", async () => {
    vi.mocked(requestCommercialSheets)
      .mockResolvedValueOnce(preview)
      .mockResolvedValueOnce({ ...preview, mode: "WOOLY_INCREMENTAL_SYNC", metadataAcknowledged: false, summary: { ...preview.summary, deleted: 0 } });
    const reload = vi.fn();
    render(<SheetsMasterPanel onSynced={reload} />);
    fireEvent.change(screen.getByLabelText("Workbook operativo"), {
      target: { value: "spreadsheet-fixture" },
    });
    fireEvent.click(screen.getByText("Revisar cambios"));
    await screen.findByText("Confirmar importación");
    expect(requestCommercialSheets).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: "brand", workbook: "spreadsheet-fixture" }),
      { kind: "transfer-preview" },
    );
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Confirmar importación"));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(requestCommercialSheets).toHaveBeenLastCalledWith(
      expect.objectContaining({ brandId: "brand", workbook: "spreadsheet-fixture" }),
      { kind: "transfer-apply", changeSetId: "receipt" },
    );
    expect(screen.getByRole("status")).toHaveTextContent("Creados: 1");
    expect(screen.getByText(/Precio inválido/)).toBeInTheDocument();
  });
  it("shows destructive absence deletions in Preview before Apply", async () => {
    vi.mocked(requestCommercialSheets).mockResolvedValueOnce({
      ...preview,
      mode: "WOOLY_FULL_SNAPSHOT",
      destructive: true,
      summary: { ...preview.summary, created: 0, updated: 0, deleted: 10 },
      deletions: [
        { productId: "missing", code: "OLD-CODE", name: "Absent product" },
      ],
    });
    render(<SheetsMasterPanel onSynced={() => {}} />);
    fireEvent.change(screen.getByLabelText("Workbook operativo"), {
      target: { value: "spreadsheet-fixture" },
    });
    fireEvent.click(screen.getByText("Revisar cambios"));
    await screen.findByText(/Snapshot completo destructivo/);
    expect(screen.getByText("Confirmar importación")).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Eliminaciones: 10",
    );
    expect(screen.getByText("OLD-CODE — Absent product")).toBeInTheDocument();
    expect(requestCommercialSheets).toHaveBeenCalledTimes(1);
  });
  it("uses the configured official workbook ahead of an older browser selection", () => {
    vi.stubEnv(
      "VITE_JUNG_CORE_SHEETS_WORKBOOK_ID",
      "official-workbook-fixture",
    );
    localStorage.setItem("jung-core-master-workbook", "stale-workbook-fixture");
    render(<SheetsMasterPanel onSynced={() => {}} />);
    expect(screen.getByLabelText("Workbook operativo")).toHaveValue(
      "official-workbook-fixture",
    );
    expect(screen.getByText("Abrir WOOLY - Catalogo Maestro")).toHaveAttribute(
      "href",
      "https://docs.google.com/spreadsheets/d/official-workbook-fixture/edit",
    );
  });
  it("parses the existing workbook URL and rejects malformed identifiers", () => {
    expect(
      workbookId(
        "https://docs.google.com/spreadsheets/d/spreadsheet-fixture/edit#gid=5",
      ),
    ).toBe("spreadsheet-fixture");
    expect(() => workbookId("bad")).toThrow("workbook");
  });
});
