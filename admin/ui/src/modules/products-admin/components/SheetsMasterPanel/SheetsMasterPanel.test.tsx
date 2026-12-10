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
  it("shows suspended and pending rows separately while preserving explicit apply of valid rows", async () => {
    const mixed = {
      ...preview,
      summary: { created: 0, updated: 1, unchanged: 0, errors: 0, pending: 1, suspended: 2 },
      rows: [
        { gid: 5, rowNumber: 2, code: "DUP", status: "SUSPENDIDO", message: "Código repetido" },
        { gid: 6, rowNumber: 4, code: "DUP", status: "SUSPENDIDO", message: "Código repetido" },
        { gid: 5, rowNumber: 3, code: "PENDING", status: "PENDIENTE", message: "Falta precio" },
        { gid: 5, rowNumber: 5, code: "VALID", status: "ACTUALIZADO", changes: [
          { field: "Precio 1u", from: "10.00", to: "12.00" },
          { field: "Stock Zela", from: "5", to: "0" },
        ] },
      ],
    };
    vi.mocked(requestCommercialSheets).mockResolvedValueOnce(mixed)
      .mockResolvedValueOnce({ ...mixed, mode: "WOOLY_INCREMENTAL_SYNC", metadataAcknowledged: false, summary: { ...mixed.summary, deleted: 0 } });
    const reload = vi.fn();
    render(<SheetsMasterPanel onSynced={reload} />);
    fireEvent.change(screen.getByLabelText("Workbook operativo"), { target: { value: "spreadsheet-fixture" } });
    fireEvent.click(screen.getByText("Revisar cambios"));
    const apply = await screen.findByText("Confirmar importación");
    expect(screen.getByRole("status")).toHaveTextContent("Suspendidos: 2");
    expect(screen.getByText("Excepciones comerciales (3 filas)")).toBeInTheDocument();
    expect(screen.getAllByText(/Código repetido/)).toHaveLength(2);
    expect(screen.getByText(/Falta precio/)).toBeInTheDocument();
    expect(screen.getByText("Precio 1u")).toBeInTheDocument();
    expect(screen.getByText("12.00")).toBeInTheDocument();
    expect(screen.getByText("Stock Zela")).toBeInTheDocument();
    expect(screen.getByText("0", { selector: "td" })).toBeInTheDocument();
    expect(apply).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(apply);
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(screen.getByRole("status")).toHaveTextContent("Suspendidos: 2");
    expect(screen.getByText("Cambios aplicados")).toBeInTheDocument();
    expect(requestCommercialSheets).toHaveBeenCalledTimes(2);
    expect(requestCommercialSheets).toHaveBeenLastCalledWith(
      expect.objectContaining({ brandId: "brand", workbook: "spreadsheet-fixture" }),
      { kind: "transfer-apply", changeSetId: "receipt" },
    );
  });
  it("blocks Apply when only suspended rows remain", async () => {
    vi.mocked(requestCommercialSheets).mockResolvedValueOnce({
      ...preview,
      summary: { created: 0, updated: 0, unchanged: 0, errors: 0, pending: 0, suspended: 1 },
      rows: [{ gid: 5, rowNumber: 2, code: "DUP", status: "SUSPENDIDO" }],
    });
    render(<SheetsMasterPanel onSynced={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Workbook operativo"), { target: { value: "spreadsheet-fixture" } });
    fireEvent.click(screen.getByText("Revisar cambios"));
    expect(await screen.findByText("Confirmar importación")).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Suspendidos: 1");
    expect(requestCommercialSheets).toHaveBeenCalledTimes(1);
  });
  it("uses zero suspended for a legacy response without suspended rows", async () => {
    vi.mocked(requestCommercialSheets).mockResolvedValueOnce(preview);
    render(<SheetsMasterPanel onSynced={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Workbook operativo"), { target: { value: "spreadsheet-fixture" } });
    fireEvent.click(screen.getByText("Revisar cambios"));
    await screen.findByText("Confirmar importación");
    expect(screen.getByRole("status")).toHaveTextContent("Suspendidos: 0");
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
