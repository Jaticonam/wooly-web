import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import CreateProductPanel from "./CreateProductPanel";
import type {
  CreatedCanonicalProduct,
  ProductCreationProvider,
} from "../../integrations/jungCore/JungCoreProductCreation";

const options = {
  id: "brand-1",
  name: "Wooly",
  categories: [{ id: "category-1", name: "Flores" }],
  priceLists: [{ id: "list-1", name: "Público", currency: "PEN" }],
};
const product: CreatedCanonicalProduct = {
  id: "core-id",
  code: "CT-554",
  sku: null,
  name: "Ramo nuevo",
  status: "DRAFT",
  categoryId: "category-1",
  brandId: "brand-1",
};
function provider() {
  return {
    loadOptions: vi.fn().mockResolvedValue(options),
    create: vi.fn().mockResolvedValue(product),
  };
}
async function fill() {
  fireEvent.click(screen.getByRole("button", { name: "+ Crear producto" }));
  await waitFor(() => expect(screen.getByLabelText("Categoría")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Código"), { target: { value: "CT-554" } });
  fireEvent.change(screen.getByLabelText("Nombre"), {
    target: { value: "Ramo nuevo" },
  });
  fireEvent.change(screen.getByLabelText("Descripción"), {
    target: { value: "Descripción nueva" },
  });
  fireEvent.change(screen.getByLabelText("Categoría"), {
    target: { value: "category-1" },
  });
}
afterEach(cleanup);
describe("CreateProductPanel", () => {
  it("opens the existing admin modal, submits canonical fields and displays returned SKU", async () => {
    const core = provider();
    render(<CreateProductPanel provider={core} />);
    await fill();
    expect(
      screen.getByRole("dialog", { name: "Crear producto" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Crear producto" })).toHaveClass("admin-modal__dialog--drawer-wide");
    expect(screen.getByRole("button", {name:/Identificación adicional/})).toHaveAttribute("aria-expanded","false");
    expect(screen.getByLabelText("Código de barras")).not.toBeVisible();
    fireEvent.change(screen.getByLabelText("1 unidad"), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear producto" }));
    await screen.findByText("Producto creado correctamente");
    expect(core.create).toHaveBeenCalledWith({
      code: "CT-554", barcode: "", sunatCode: "",
      name: "Ramo nuevo",
      description: "Descripción nueva",
      brandId: "brand-1",
      categoryId: "category-1",
      tiers: [{ minimumQuantity: 1, unitPrice: 10 }],
    });
    expect(screen.getByText("CT-554")).toBeInTheDocument();
    expect(screen.getByText("Estado: DRAFT")).toBeInTheDocument();
  });
  it("blocks submission while options load and supports retry after load failure", async () => {
    const core = provider();
    core.loadOptions.mockRejectedValueOnce(new Error("CORE no disponible"));
    render(<CreateProductPanel provider={core} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Crear producto" }));
    expect(screen.getByText(/Cargando categorías/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Crear producto" }),
    ).toBeDisabled();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar carga" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Categoría")).toBeEnabled(),
    );
    expect(core.loadOptions).toHaveBeenCalledTimes(2);
  });
  it("blocks duplicate submit and closing while creation is pending", async () => {
    let resolve!: (value: CreatedCanonicalProduct) => void;
    const core = provider();
    core.create.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    render(<CreateProductPanel provider={core} />);
    await fill();
    const submit = screen.getByRole("button", { name: "Crear producto" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(
      screen.getByRole("button", { name: "Creando producto..." }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(core.create).toHaveBeenCalledTimes(1);
    resolve(product);
    await screen.findByText("CT-554");
  });
  it("shows persistence error and retains input for correction", async () => {
    const core = provider();
    core.create.mockRejectedValue(new Error("Categoría inválida"));
    render(<CreateProductPanel provider={core} />);
    await fill();
    fireEvent.click(screen.getByRole("button", { name: "Crear producto" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Categoría inválida",
    );
    expect(screen.getByLabelText("Nombre")).toHaveValue("Ramo nuevo");
    expect(
      screen.getByRole("button", { name: "Crear producto" }),
    ).toBeEnabled();
  });
  it("can create a draft without prices when there is no configured default price list", async () => {
    const core = provider();
    core.loadOptions.mockResolvedValue({ ...options, priceLists: [] });
    render(<CreateProductPanel provider={core as ProductCreationProvider} />);
    await fill();
    expect(screen.queryByLabelText("1 unidad")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Crear producto" }));
    await screen.findByText("CT-554");
    expect(core.create.mock.calls[0][0]).not.toHaveProperty("tiers");
  });
  it("agrupa la escala unitaria, conserva las cinco mayoristas y permite cancelar sin escribir", async () => {
    const core = provider();
    render(<CreateProductPanel provider={core} />);
    await fill();
    expect(screen.getByLabelText("1 unidad").closest(".wooly-create-prices__unit")).not.toBeNull();
    expect(screen.getByLabelText("3 unidades").closest(".wooly-create-prices__volume")).not.toBeNull();
    expect(screen.getByLabelText("6 unidades").closest(".wooly-create-prices__volume")).not.toBeNull();
    expect(screen.queryByText(/Oferta: no se registra durante el alta/)).not.toBeInTheDocument();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
      expect(screen.getByRole("dialog")).toBeVisible();
      expect(screen.getByLabelText("Nombre")).toHaveValue("Ramo nuevo");
      confirm.mockReturnValue(true);
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(core.create).not.toHaveBeenCalled();
    } finally { confirm.mockRestore(); }
  });
  it("bloquea reintento de un alta cuyo resultado es ambiguo", async () => {
    const core = provider();
    core.create.mockRejectedValue(new Error("TIMEOUT"));
    render(<CreateProductPanel provider={core} />);
    await fill();
    fireEvent.click(screen.getByRole("button", { name: "Crear producto" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("TIMEOUT");
    expect(screen.getByRole("button", { name: "Crear producto" })).toBeDisabled();
    expect(screen.getByText(/Resultado no confirmado/)).toBeVisible();
    expect(core.create).toHaveBeenCalledOnce();
  });
  it("rechaza respuesta de otra identidad sin habilitar segundo POST", async () => {
    const core = provider();
    core.create.mockResolvedValue({ ...product, brandId: "other" });
    render(<CreateProductPanel provider={core} />);
    await fill();
    fireEvent.click(screen.getByRole("button", { name: "Crear producto" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("CORE no confirmó la identidad esperada");
    expect(screen.getByRole("button", { name: "Crear producto" })).toBeDisabled();
    expect(screen.queryByText("Producto creado correctamente")).not.toBeInTheDocument();
  });
  it("deshabilita alta al perder autorización sin descartar datos del formulario", async () => {
    const core = provider();
    const { rerender } = render(<CreateProductPanel provider={core} access={{ allowed: true, reason: "" }} />);
    await fill();
    rerender(<CreateProductPanel provider={core} access={{ allowed: false, reason: "Sesión restringida" }} />);
    expect(screen.getByRole("button", { name: "Crear producto" })).toBeDisabled();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Ramo nuevo");
    expect(screen.getByText("Sesión restringida")).toBeVisible();
    expect(core.create).not.toHaveBeenCalled();
  });
  it("valida límites y conserva la escritura comercial del código", async () => {
    const core = provider();
    render(<CreateProductPanel provider={core} />);
    await fill();
    const submit = screen.getByRole("button", { name: "Crear producto" });
    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "X".repeat(65) } });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "CT-554" } });
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "A" } });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: " Ramo   nuevo " } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await screen.findByText("Producto creado correctamente");
    expect(core.create).toHaveBeenCalledWith(expect.objectContaining({ code: "CT-554", name: "Ramo nuevo" }));
  });
  it("requires a base tier before sending quantity prices", async () => {
    const core = provider();
    render(<CreateProductPanel provider={core} />);
    await fill();
    fireEvent.change(screen.getByLabelText("3 unidades"), {
      target: { value: "8" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear producto" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "incluir el precio por 1 unidad",
    );
    expect(core.create).not.toHaveBeenCalled();
  });
});


it("envía 6u solo cuando el importe se registra expresamente", async () => {
  const core = provider();
  render(<CreateProductPanel provider={core} />);
  await fill();
  fireEvent.change(screen.getByLabelText("1 unidad"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("6 unidades"), { target: { value: "8.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Crear producto" }));
  await screen.findByText("Producto creado correctamente");
  expect(core.create).toHaveBeenCalledWith(expect.objectContaining({ tiers: [{minimumQuantity:1,unitPrice:10},{minimumQuantity:6,unitPrice:8.5}] }));
});

it("muestra identidad existente y bloquea el alta sin realizar POST", async () => {
  const core = {...provider(), checkIdentity: vi.fn().mockResolvedValue({
    query:{brandId:options.id,code:"CT-554"}, pending:null,
    matches:[{id:"existing",code:"CT-554",barcode:null,name:"Producto existente",status:"DRAFT",matchedBy:["code"]}],
  })};
  const open = vi.fn().mockReturnValue(true);
  render(<CreateProductPanel provider={core} onOpenExisting={open} />);
  await fill();
  expect(screen.queryByRole("button",{name:"Verificar código y barras"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Crear producto"}));
  await screen.findByText("Producto existente");
  expect(screen.getByRole("button",{name:"Crear producto"})).toBeDisabled();
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
  try {
    fireEvent.click(screen.getByRole("button",{name:"Abrir producto existente"}));
    expect(open).toHaveBeenCalledWith("existing");
    expect(core.create).not.toHaveBeenCalled();
  } finally { confirm.mockRestore(); }
});
it("restaura un alta pendiente al reabrir y no permite reenvío sin coincidencia", async () => {
  const pending = {brandId:options.id,code:"CT-554",attemptId:"attempt",startedAt:"2026-12-17T00:00:00Z"};
  const core={...provider(),recoverPending:vi.fn().mockResolvedValue({query:pending,pending,matches:[]}),acknowledgePending:vi.fn()};
  render(<CreateProductPanel provider={core} />);
  fireEvent.click(screen.getByRole("button",{name:"+ Crear producto"}));
  await screen.findByText(/Intento pendiente: CT-554/);
  expect(screen.getByRole("button",{name:"Crear producto"})).toBeDisabled();
  expect(screen.queryByRole("button",{name:"Reconocer identidad existente"})).not.toBeInTheDocument();
  expect(core.create).not.toHaveBeenCalled();
  expect(core.acknowledgePending).not.toHaveBeenCalled();
});

it("reconoce solo una coincidencia exacta y no declara creada la identidad pendiente", async () => {
  const pending={brandId:options.id,code:"CT-554",barcode:"001",attemptId:"attempt",startedAt:"2026-12-17T00:00:00Z"};
  const core={...provider(),recoverPending:vi.fn().mockResolvedValue({query:pending,pending,matches:[{id:"existing",code:"CT-554",barcode:"001",name:"Existente",status:"DRAFT",matchedBy:["code","barcode"]}]}),acknowledgePending:vi.fn().mockResolvedValue(undefined)};
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
  try {
    render(<CreateProductPanel provider={core} />);
    fireEvent.click(screen.getByRole("button",{name:"+ Crear producto"}));
    fireEvent.click(await screen.findByRole("button",{name:"Reconocer identidad existente"}));
    await screen.findByText("Identidad existente reconocida. El intento anterior no se declara exitoso.");
    expect(core.acknowledgePending).toHaveBeenCalledWith(options.id,"attempt");
    expect(core.create).not.toHaveBeenCalled();
    expect(screen.queryByText("Producto creado correctamente")).not.toBeInTheDocument();
  } finally { confirm.mockRestore(); }
});

it("mantiene identificación opcional al plegarla y abre el perfil tras confirmar el alta", async () => {
  const core=provider();
  const onCreated=vi.fn().mockResolvedValue(true);
  render(<CreateProductPanel provider={core} onCreated={onCreated} />);
  await fill();
  const toggle=screen.getByRole("button",{name:/Identificación adicional/});
  fireEvent.click(toggle);
  fireEvent.change(screen.getByLabelText("Código de barras"),{target:{value:"000123"}});
  fireEvent.click(toggle);
  expect(screen.getByLabelText("Código de barras")).not.toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Crear producto"}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(core.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({barcode:"000123"}));
  expect(onCreated).toHaveBeenCalledExactlyOnceWith(product);
});
it("reintenta únicamente lectura del perfil cuando el alta ya fue confirmada", async () => {
  const core=provider();
  const onCreated=vi.fn().mockRejectedValueOnce(new Error("READ_FAILED")).mockResolvedValueOnce(true);
  render(<CreateProductPanel provider={core} onCreated={onCreated} />);
  await fill();
  fireEvent.click(screen.getByRole("button",{name:"Crear producto"}));
  const retry=await screen.findByRole("button",{name:"Reintentar consulta"});
  expect(screen.getByText("Producto creado correctamente")).toBeVisible();
  fireEvent.click(retry);
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(core.create).toHaveBeenCalledOnce();
  expect(onCreated).toHaveBeenCalledTimes(2);
});
it("no escribe si la prevalidación automática falla", async () => {
  const core={...provider(),checkIdentity:vi.fn().mockRejectedValue(new Error("READ_FAILED"))};
  render(<CreateProductPanel provider={core} />);
  await fill();
  fireEvent.click(screen.getByRole("button",{name:"Crear producto"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo verificar la identidad");
  expect(screen.getByRole("button",{name:"Crear producto"})).toBeEnabled();
  expect(core.create).not.toHaveBeenCalled();
});
