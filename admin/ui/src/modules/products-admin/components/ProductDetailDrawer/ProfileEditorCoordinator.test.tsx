import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useState } from "react";
import { ProfileEditorProvider, useProfileCoordinator, useProfileEditor } from "./ProfileEditorCoordinator";

function Editor({ name }: { name: string }) {
  const [dirty, setDirty] = useState(false);
  const control = useProfileEditor(dirty);
  return <div>
    <button onClick={() => setDirty(!dirty)}>{name} cambiar</button>
    <button disabled={control.locked} onClick={() => control.acquire()}>{name} guardar</button>
    <button onClick={control.release}>{name} terminar</button>
  </div>;
}
function Status() {
  const c = useProfileCoordinator();
  return <p>{c?.dirtyCount} pendientes · {c?.active ? "ocupado" : "libre"}</p>;
}
describe("ProfileEditorCoordinator", () => {
  it("cuenta cambios y serializa escrituras hasta liberar el propietario", () => {
    render(<ProfileEditorProvider><Editor name="A" /><Editor name="B" /><Status /></ProfileEditorProvider>);
    fireEvent.click(screen.getByText("A cambiar"));
    fireEvent.click(screen.getByText("B cambiar"));
    expect(screen.getByText("2 pendientes · libre")).toBeVisible();
    fireEvent.click(screen.getByText("A guardar"));
    expect(screen.getByText("2 pendientes · ocupado")).toBeVisible();
    expect(screen.getByText("B guardar")).toBeDisabled();
    fireEvent.click(screen.getByText("B terminar"));
    expect(screen.getByText("B guardar")).toBeDisabled();
    fireEvent.click(screen.getByText("A terminar"));
    expect(screen.getByText("B guardar")).toBeEnabled();
    fireEvent.click(screen.getByText("A cambiar"));
    expect(screen.getByText("1 pendientes · libre")).toBeVisible();
  });
  it("conserva compatibilidad de editores sin proveedor", () => {
    render(<Editor name="A" />);
    fireEvent.click(screen.getByText("A guardar"));
    expect(screen.getByText("A guardar")).toBeEnabled();
  });
});
