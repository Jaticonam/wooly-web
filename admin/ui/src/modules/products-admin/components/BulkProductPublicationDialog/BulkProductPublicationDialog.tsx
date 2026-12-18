import { PublicationProgress } from "../ProductPublicationDialog/PublicationProgress";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,

  PackageCheck,
  ShieldAlert,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  loadAdminProductPublicationReadiness,
  publishAdminProduct,
  type AdminPublicationReadiness,
} from "@/modules/admin-auth/services/AdminAuthClient";
import {
  publicationReasonLabel,
  publicationErrorMessage,
} from "../../domain/PublicationFeedback";
import type { Product } from "@wooly/contracts/types/product";

type Review = {
  product: Product;
  readiness?: AdminPublicationReadiness;
  error?: string;
  image: boolean;
  stock: boolean;
  result?: "published" | "error";
  resultMessage?: string;
};

interface Props {
  open: boolean;
  catalogAvailable?: boolean;
  brandId?: string;
  products: readonly Product[];
  selectedCount?: number;
  outsidePage?: number;
  onClose: () => void;
  onPublished: (ids: string[]) => Promise<void>;
}

export default function BulkProductPublicationDialog({
  open,
  catalogAvailable = true,
  brandId,
  products,
  selectedCount = products.length,
  outsidePage = 0,
  onClose,
  onPublished,
}: Props) {
  const [rows, setRows] = useState<Review[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState(0);
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [batchSize, setBatchSize] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [finished, setFinished] = useState(false);
  const [generalError, setGeneralError] = useState("");
  const publishingRef = useRef(false);

  useEffect(() => {
    if (!open) return;

    let active = true;
    setRows([]);
    setExpandedId(null);
    setLoading(true);
    setChecked(0);
    setBatchSize(0);
    setFinished(false);
    setGeneralError("");

    const load = async () => {
      const reviewed = await Promise.all(
        products.map(async (product): Promise<Review> => {
          if (!brandId) {
            return {
              product,
              image: false,
              stock: false,
              error: "Marca no configurada.",
            };
          }

          try {
            const response = await loadAdminProductPublicationReadiness(
              brandId,
              product.id
            );

            if (!response.success || response.data.productId !== product.id) {
              throw new Error(
                "CORE no confirmó los requisitos de publicación."
              );
            }

            return {
              product,
              readiness: response.data,
              image: false,
              stock: false,
            };
          } catch (error) {
            return {
              product,
              image: false,
              stock: false,
              error: publicationErrorMessage(error),
            };
          } finally {
            if (active) setChecked(count => count + 1);
          }
        })
      );

      if (active) {
        setRows(reviewed);
        setLoading(false);
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [open, brandId, products]);

  const needsImage = (row: Review) =>
    row.readiness?.requiredConfirmations.includes("useDefaultImage") ?? false;

  const needsStock = (row: Review) =>
    row.readiness?.requiredConfirmations.includes("publishWithoutStock") ?? false;

  const blocked = (row: Review) =>
    !!row.error || (row.readiness?.blockers.length ?? 0) > 0;

  const eligible = (row: Review) =>
    !blocked(row) &&
    !row.result &&
    !!row.readiness &&
    (!needsImage(row) || row.image) &&
    (!needsStock(row) || row.stock);

  const eligibleCount = rows.filter(eligible).length;
  const publishedCount = rows.filter(
    (row) => row.result === "published"
  ).length;
  const failedCount = rows.filter(row => row.result === "error").length;
  const completed = publishedCount + failedCount;
  const remaining = rows.length - batchSize;

  const updateCheck = (
    id: string,
    key: "image" | "stock",
    value: boolean
  ) => {
    if (publishingRef.current || finished) return;

    setRows((current) =>
      current.map((row) =>
        row.product.id === id ? { ...row, [key]: value } : row
      )
    );
  };

  const publish = async () => {
    if (
      publishingRef.current ||
      loading ||
      finished ||
      !catalogAvailable ||
      !brandId
    ) return;

    const approved = rows.filter(eligible);
    if (approved.length === 0) return;

    publishingRef.current = true;
    setBatchSize(approved.length);
    setPublishing(true);
    setGeneralError("");

    const publishedIds: string[] = [];
    const next = [...rows];

    try {
      for (const row of approved) {
        setActiveProduct(row.product);
        const index = next.findIndex(
          (item) => item.product.id === row.product.id
        );

        try {
          const response = await publishAdminProduct(
            brandId,
            row.product.id,
            {
              useDefaultImage: needsImage(row) && row.image,
              publishWithoutStock: needsStock(row) && row.stock,
            }
          );

          if (
            !response.success ||
            typeof response.data !== "object" ||
            response.data === null ||
            !("id" in response.data) ||
            response.data.id !== row.product.id ||
            !("status" in response.data) ||
            response.data.status !== "PUBLISHED"
          ) {
            throw new Error(
              "CORE no confirmó el estado publicado."
            );
          }

          publishedIds.push(row.product.id);
          next[index] = {
            ...row,
            result: "published",
            resultMessage: "Publicado por CORE",
          };
        } catch (error) {
          next[index] = {
            ...row,
            result: "error",
            resultMessage: publicationErrorMessage(error),
          };
        }

        setRows([...next]);
      }

      setActiveProduct(null);
      setFinished(true);

      if (publishedIds.length > 0) {
        try {
          await onPublished(publishedIds);
        } catch {
          setGeneralError(
            "CORE confirmó publicaciones, pero no se pudo actualizar el listado."
          );
        }
      }
    } finally {
      setPublishing(false);
      publishingRef.current = false;
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !publishingRef.current) onClose();
      }}
    >
      <DialogContent className="wooly-product-dialog wp-publish wp-bulk" data-busy={publishing}>
        <DialogHeader className="wp-head">
          <DialogTitle><PackageCheck aria-hidden="true" />Publicar seleccionados</DialogTitle>
          <DialogDescription>
            {products.length} de {selectedCount} seleccionados
            {selectedCount > products.length && ` · ${selectedCount - products.length} ya publicados excluidos`}
            {outsidePage > 0 && ` · ${outsidePage} fuera de esta página`}
          </DialogDescription>
        </DialogHeader>
        <div className="wp-batch-summary">
          {loading ? (
            <PublicationProgress label="Verificando productos en JUNG CORE…" completed={checked} total={products.length} />
          ) : <>
            {publishing && (activeProduct ? (
              <PublicationProgress label="Publicando en JUNG CORE…" completed={completed} total={batchSize}
                detail={activeProduct.code || activeProduct.title} />
            ) : <PublicationProgress label="Actualizando catálogo…" />)}
            {finished && !publishing && (
              <PublicationProgress tone={failedCount || remaining || generalError ? "warning" : "success"}
                label={failedCount || remaining || generalError ? "Proceso finalizado con observaciones" : "Publicación completada"}
                detail={failedCount ? "Verifica el catálogo antes de volver a publicar los productos sin confirmar." : undefined} />
            )}
            <section aria-label="Resumen de publicación" className="wp-counts">
              <div><b>{batchSize ? batchSize - completed : rows.length}</b>{batchSize ? "En espera" : "En revisión"}</div>
              <div><b>{batchSize ? publishedCount : eligibleCount}</b>{batchSize ? "Publicados" : "Autorizados"}</div>
              <div><b>{batchSize ? remaining : rows.length - eligibleCount}</b>Por revisar</div>
              {batchSize > 0 && <div><b>{failedCount}</b>Sin confirmar</div>}
            </section>
          </>}
        </div>
        <div className="wp-rows space-y-2" aria-label="Productos seleccionados">
          {rows.map((row) => {
            const isExpanded = expandedId === row.product.id;
            const isBlocked = blocked(row);
            const imageRequired = needsImage(row);
            const stockRequired = needsStock(row);
            const warningsCount = row.readiness?.warnings.length ?? 0;
            const blockersCount = row.readiness?.blockers.length ?? 0;
            const status = activeProduct?.id === row.product.id ? "Enviando" :
              row.result === "published"
                ? "Publicado"
                : row.result === "error"
                  ? "Sin confirmar"
                  : isBlocked
                    ? "Bloqueado"
                    : eligible(row)
                      ? "Listo"
                      : "Revisar";

            return (
              <section
                key={row.product.id}
                aria-label={`Revisión de ${row.product.title}`}
                className="overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? "Ocultar" : "Revisar"} ${row.product.title}`}
                  onClick={() =>
                    setExpandedId(
                      isExpanded ? null : row.product.id
                    )
                  }
                  className="flex w-full items-center gap-3 bg-slate-50 px-3 py-2.5 text-left transition-colors hover:bg-slate-100"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {row.product.title}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {row.product.code ?? "Sin código"}
                      {" · "}
                      {blockersCount > 0
                        ? `${blockersCount} bloqueos`
                        : row.error
                          ? "Error de validación"
                          : `${warningsCount} advertencias`}
                    </p>
                  </div>

                  <span
                    className={
                      "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium " +
                      (row.result === "published" || status === "Listo"
                        ? "bg-emerald-100 text-emerald-800"
                        : status === "Bloqueado" || status === "Sin confirmar"
                          ? "bg-red-100 text-red-800"
                          : "bg-amber-100 text-amber-800")
                    }
                  >
                    {status}
                  </span>

                  <span className="hidden text-xs font-medium text-slate-600 sm:inline">
                    {isExpanded ? "Cerrar" : "Revisar"}
                  </span>

                  {isExpanded ? (
                    <ChevronUp
                      className="h-4 w-4 shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                  )}
                </button>

                {isExpanded ? (
                  <div className="space-y-3 border-t border-slate-100 bg-white p-3">
                    {row.error ? (
                      <p
                        role="alert"
                        className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
                      >
                        {row.error}
                      </p>
                    ) : null}

                    {blockersCount > 0 ? (
                      <div className="rounded-lg border border-red-100 bg-red-50 p-3">
                        <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-red-900">
                          <ShieldAlert
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                          Impedimentos de publicación
                        </p>
                        <ul className="list-disc space-y-1 pl-5 text-sm text-red-800">
                          {row.readiness?.blockers.map((reason) => (
                            <li key={reason}>
                              {publicationReasonLabel(reason)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {warningsCount > 0 ? (
                      <div className="rounded-lg border border-amber-100 bg-amber-50 p-3">
                        <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-amber-900">
                          <AlertTriangle
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                          Advertencias de CORE
                        </p>
                        <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900">
                          {row.readiness?.warnings.map((reason) => (
                            <li key={reason}>
                              {publicationReasonLabel(reason)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {!isBlocked && imageRequired ? (
                      <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 shrink-0"
                          checked={row.image}
                          disabled={publishing || finished}
                          onChange={(event) =>
                            updateCheck(
                              row.product.id,
                              "image",
                              event.target.checked
                            )
                          }
                        />
                        Autorizar imagen predeterminada para este producto
                      </label>
                    ) : null}

                    {!isBlocked && stockRequired ? (
                      <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 shrink-0"
                          checked={row.stock}
                          disabled={publishing || finished}
                          onChange={(event) =>
                            updateCheck(
                              row.product.id,
                              "stock",
                              event.target.checked
                            )
                          }
                        />
                        Autorizar publicación sin stock verificado
                      </label>
                    ) : null}

                    {!row.error &&
                    blockersCount === 0 &&
                    warningsCount === 0 &&
                    !imageRequired &&
                    !stockRequired ? (
                      <p className="flex items-center gap-2 text-sm text-emerald-700">
                        <CheckCircle2
                          className="h-4 w-4"
                          aria-hidden="true"
                        />
                        Sin advertencias ni confirmaciones pendientes.
                      </p>
                    ) : null}

                    {row.result === "published" ? (
                      <p
                        role="status"
                        className="flex items-center gap-2 text-sm text-emerald-700"
                      >
                        <CheckCircle2
                          className="h-4 w-4"
                          aria-hidden="true"
                        />
                        Publicación confirmada por JUNG CORE.
                      </p>
                    ) : null}

                    {row.result === "error" && row.resultMessage ? (
                      <p
                        role="alert"
                        className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
                      >
                        {row.resultMessage}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </section>
            );
          })}

          {!catalogAvailable && !publishing && !finished ? (
            <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">La lectura del catálogo no está disponible. El alcance ya no está verificado. Cancela y vuelve a revisar la selección antes de publicar.</p>
          ) : null}
          {generalError ? (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
            >
              {generalError}
            </p>
          ) : null}
        </div>

        <DialogFooter className="wp-actions">
          <button
            type="button"
            className="wooly-button--neutral rounded-lg px-4 py-2 text-sm font-medium"
            disabled={publishing}
            onClick={onClose}
          >
            {finished ? "Cerrar" : "Cancelar"}
          </button>

          {!finished ? (
            <button
              type="button"
              className="wooly-button--primary rounded-lg px-4 py-2 text-sm font-semibold"
              disabled={!catalogAvailable || loading || publishing || eligibleCount === 0}
              onClick={() => void publish()}
            >
              {loading ? "Verificando…" : publishing
                ? "Publicando…"
                : `Publicar ${eligibleCount} autorizados`}
            </button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
