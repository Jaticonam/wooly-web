import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useProfileEditor } from "./ProfileEditorCoordinator";
import { Save, RotateCcw, Tag, SlidersHorizontal, LoaderCircle } from "lucide-react";
import {
  loadAdminProductDetail,
  loadBrandAdminConfiguration,
  updateAdminProductMerchandising,
} from "@/modules/admin-auth/services/AdminAuthClient";

type Props = {
  brandId: string;
  productId: string;
  onSaved: () => Promise<void>;
};

const merchandisingSchema = z.object({
  priority: z.number().int().nonnegative(),
  badges: z.array(z.object({
    code: z.string().min(1),
  })),
}).nullable();

const envelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.string(),
    merchandising: merchandisingSchema,
  }),
});

type Merchandising = {
  priority: number;
  manualBadgeCodes: string[];
};

type Badge = {
  code: string;
  label: string;
};

function decode(value: unknown, productId: string) {
  const result = envelopeSchema.parse(value);

  if (result.data.id !== productId) {
    throw new Error("Producto incorrecto.");
  }

  const item = result.data.merchandising;

  return item === null ? null : {
    priority: item.priority,
    manualBadgeCodes: item.badges
      .map(badge => badge.code)
      .sort(),
  };
}

const same = (
  left: Merchandising | null,
  right: Merchandising | null,
) => JSON.stringify(left) === JSON.stringify(right);

export default function ProductMerchandisingEditor({
  brandId,
  productId,
  onSaved,
}: Props) {
  const [baseline, setBaseline] =
    useState<Merchandising | null | undefined>(undefined);

  const [priority, setPriority] = useState("0");
  const [codes, setCodes] = useState<string[]>([]);
  const [badges, setBadges] = useState<Badge[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const submitting = useRef(false);
  const priorityNumber = Number(priority);
  const priorityValid = /^\d+$/.test(priority.trim()) && Number.isInteger(priorityNumber) &&
    priorityNumber >= 0 && priorityNumber <= 2147483647;
  const next: Merchandising = { priority: priorityNumber, manualBadgeCodes: [...new Set(codes)].sort() };
  const dirty = baseline !== undefined && (baseline === null || !same(baseline, next));
  const hasEdits = baseline !== undefined && (baseline === null ? priority !== "0" || codes.length > 0 : dirty || !priorityValid);
  const coordination = useProfileEditor(hasEdits);
  const canSave = dirty && priorityValid && !busy && !coordination.locked;

  async function read() {
    return decode(
      await loadAdminProductDetail(brandId, productId),
      productId,
    );
  }

  useEffect(() => {
    let active = true;

    setBaseline(undefined);
    setError("");
    setMessage("");

    Promise.all([
      loadAdminProductDetail(brandId, productId),
      loadBrandAdminConfiguration(brandId),
    ]).then(([detail, config]) => {
      if (!config.success ||
          config.data.brandId !== brandId) {
        throw new Error("Configuracion de marca invalida.");
      }

      const current = decode(detail, productId);

      const options = config.data.badgeDefinitions
        .filter(badge => badge.status === "ACTIVE")
        .map(badge => ({
          code: badge.code.toLowerCase(),
          label: badge.label,
        }));

      if (active) {
        setBaseline(current);
        setPriority(String(current?.priority ?? 0));
        setCodes(current?.manualBadgeCodes ?? []);
        setBadges(options);
      }
    }).catch(err => {
      if (active) {
        setError(
          err instanceof Error
            ? err.message
            : "No se pudo cargar merchandising.",
        );
      }
    });

    return () => { active = false; };
  }, [brandId, productId]);

  async function save() {
    if (submitting.current || baseline === undefined) return;

    setError("");
    setMessage("");

    const number = Number(priority);

    if (
      !priorityValid
    ) {
      setError("La prioridad debe ser un entero no negativo.");
      return;
    }

    const next: Merchandising = {
      priority: number,
      manualBadgeCodes: [...new Set(codes)].sort(),
    };

    if (baseline !== null && same(baseline, next)) {
      setMessage("No hay cambios.");
      return;
    }

    if (!coordination.acquire()) return;
    submitting.current = true;
    setBusy(true);

    try {
      const current = await read();

      if (!same(current, baseline)) {
        throw new Error(
          "El registro cambio. Cierra y vuelve a abrir el editor.",
        );
      }

      const saved = decode(
        await updateAdminProductMerchandising(
          brandId,
          productId,
          next,
        ),
        productId,
      );

      if (!same(saved, next)) {
        throw new Error(
          "Respuesta de escritura no verificable. Recarga el producto.",
        );
      }

      setBaseline(saved);
      setMessage("Merchandising guardado.");

      try {
        await onSaved();
      } catch {
        setError("Guardado en CORE. Recarga el panel.");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar.",
      );
    } finally {
      coordination.release();
      submitting.current = false;
      setBusy(false);
    }
  }

  const available = [
    ...badges,
    ...(baseline?.manualBadgeCodes ?? []).filter(
      code => !badges.some(badge => badge.code === code),
    ).map(code => ({
      code,
      label: code + " (existente)",
    })),
  ];

  return (
    <section id="product-merchandising-editor" className="product-merch-editor create-product-panel" aria-label="Merchandising comercial" aria-busy={busy || (baseline === undefined && !error)}>
      <div className="product-merch-editor__heading">
        <h3><SlidersHorizontal size={16} aria-hidden="true" /> Configuración comercial</h3>
        <span className="product-merch-editor__env">CORE TEST</span>
      </div>
      {baseline === undefined && !error && <p role="status">Cargando configuración…</p>}
      {baseline === null && <p className="product-merch-editor__notice"><strong>Primer registro.</strong> Puedes empezar con prioridad 0 y sin etiquetas. Guardar no publica el producto.</p>}
      {error && <p role="alert">{error}</p>}
      {message && !hasEdits && <p role="status">{message}</p>}
      {baseline !== undefined && (
        <>
          <fieldset className="create-product-panel__section" disabled={busy}>
            <legend className="sr-only">Prioridad y etiquetas manuales</legend>
            <div className="product-merch-editor__priority">
              <label className="create-product-panel__field">
                Prioridad comercial
                <input type="number" inputMode="numeric" min="0" max="2147483647" step="1" value={priority}
                  aria-invalid={!priorityValid} onChange={event => setPriority(event.target.value)} />
              </label>
              <p className={!priorityValid ? "is-invalid" : undefined}>{!priorityValid ? "Introduce un entero de 0 a 2147483647." : baseline === null ? "Prioridad inicial · 0" : `Prioridad registrada: ${baseline.priority}`}</p>
            </div>
            <div className="product-merch-editor__heading">
              <strong>Etiquetas manuales</strong><span aria-live="polite">{codes.length} de {available.length} seleccionadas</span>
            </div>
            {available.length === 0 ? <p>Sin etiquetas disponibles.</p> : (
              <div className="product-merch-editor__badges" role="group" aria-label="Etiquetas comerciales editables">
                {available.map(badge => {
                  const active = badges.some(item => item.code === badge.code);
                  return (
                    <label key={badge.code} className={`product-merch-editor__badge${codes.includes(badge.code) ? " is-selected" : ""}`}>
                      <input type="checkbox" checked={codes.includes(badge.code)}
                        onChange={event => setCodes(previous => event.target.checked
                          ? [...new Set([...previous, badge.code])]
                          : previous.filter(code => code !== badge.code))} />
                      <span><Tag size={13} aria-hidden="true" />{badge.label}</span>
                      {!active && <small>Etiqueta histórica</small>}
                    </label>
                  );
                })}
              </div>
            )}
          </fieldset>
          <div className="create-product-panel__actions">
            <span className="create-product-panel__actionsNote">{busy ? "Guardando en CORE…" : hasEdits ? "Cambios sin guardar" : baseline === null ? "Pendiente de registro" : "Sin cambios"}</span>
            {hasEdits && <button type="button" className="wooly-button--neutral" disabled={busy}
              onClick={() => { setPriority(String(baseline?.priority ?? 0)); setCodes(baseline?.manualBadgeCodes ?? []); setError(""); setMessage(""); }}>
              <RotateCcw size={15} aria-hidden="true" /> Descartar cambios
            </button>}
            <button type="button" disabled={!canSave} onClick={() => void save()} className="wooly-button--primary">
              {busy ? <LoaderCircle className="motion-safe:animate-spin" size={15} aria-hidden="true" /> : <Save size={15} aria-hidden="true" />} {busy ? "Guardando..." : baseline === null ? "Registrar merchandising" : "Guardar merchandising"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
