import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CloudUpload, Pencil, ShieldAlert } from "lucide-react";
import { PublicationProgress } from "./PublicationProgress";
import { publicationReasonLabel } from "../../domain/PublicationFeedback";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  AdminPublicationConfirmations,
  AdminPublicationReadiness,
} from "@/modules/admin-auth/services/AdminAuthClient";

interface ProductPublicationDialogProps {
  open: boolean;
  productName: string;
  productCode?: string | null;
  refreshing?: boolean;
  readiness: AdminPublicationReadiness;
  submitting: boolean;
  catalogAvailable?: boolean;
  error?: string;
  onClose: () => void;
  onCorrect?: () => void;
  onConfirm: (confirmations: AdminPublicationConfirmations) => void;
}



export default function ProductPublicationDialog({
  open,
  productName,
  productCode,
  refreshing,
  readiness,
  submitting,
  catalogAvailable = true,
  error,
  onClose,
  onCorrect,
  onConfirm,
}: ProductPublicationDialogProps) {
  const [useDefaultImage, setUseDefaultImage] = useState(false);
  const [publishWithoutStock, setPublishWithoutStock] = useState(false);

  useEffect(() => {
    if (open) {
      setUseDefaultImage(false);
      setPublishWithoutStock(false);
    }
  }, [open, readiness]);

  const needImage = readiness.requiredConfirmations.includes("useDefaultImage");
  const needStock = readiness.requiredConfirmations.includes("publishWithoutStock");
  const canConfirm =
    !submitting && !error && catalogAvailable &&
    readiness.blockers.length === 0 &&
    (!needImage || useDefaultImage) &&
    (!needStock || publishWithoutStock);

  const blocked = readiness.blockers.length > 0;
  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !submitting) onClose(); }}>
      <DialogContent className="wooly-product-dialog wp-publish" data-busy={submitting}>
        <DialogHeader className="wp-head">
          <DialogTitle><CloudUpload aria-hidden="true" />Revisar publicación</DialogTitle>
          <DialogDescription>{productCode && <b>{productCode}</b>}{productName}</DialogDescription>
        </DialogHeader>
        <div className="wp-body">
          {submitting ? (
            <PublicationProgress label={refreshing ? "Actualizando catálogo…" : "Publicando en JUNG CORE…"}
              detail={refreshing ? "Publicación confirmada por CORE." : "Esperando confirmación del producto."} />
          ) : <>
            {blocked ? (
              <section className="wp-note" data-tone="danger" aria-label="Problemas que impiden publicar">
                <ShieldAlert aria-hidden="true" />
                <div><strong>Debes corregir lo siguiente</strong>
                  {readiness.blockers.map(reason => <p key={reason}>{publicationReasonLabel(reason)}</p>)}
                </div>
              </section>
            ) : (
              <div className="wp-note" data-tone="success">
                <CheckCircle2 aria-hidden="true" />Requisitos obligatorios validados por JUNG CORE
              </div>
            )}
            {readiness.warnings.length > 0 && (
              <section className="wp-note" data-tone="warning" aria-label="Advertencias de publicación">
                <AlertTriangle aria-hidden="true" />
                <div><strong>Advertencias</strong>
                  {readiness.warnings.map(reason => <p key={reason}>{publicationReasonLabel(reason)}</p>)}
                </div>
              </section>
            )}
            {!blocked && needImage && <label className="wp-check">
              <input type="checkbox" disabled={!!error} checked={useDefaultImage}
                onChange={event => setUseDefaultImage(event.target.checked)} />
              Publicar con imagen predeterminada
            </label>}
            {!blocked && needStock && <label className="wp-check">
              <input type="checkbox" disabled={!!error} checked={publishWithoutStock}
                onChange={event => setPublishWithoutStock(event.target.checked)} />
              Publicar aunque no exista stock disponible o verificado
            </label>}
            {!catalogAvailable && <p role="status">La lectura del catálogo no está disponible. Cancela y actualiza desde CORE antes de publicar.</p>}
            {error && <div role="alert" className="wp-note" data-tone="danger">
              <ShieldAlert aria-hidden="true" /><div>{error}<p>Actualiza el listado antes de volver a publicar.</p></div>
            </div>}
          </>}
        </div>
        <DialogFooter className="wp-actions">
          {onCorrect && !submitting && (blocked || readiness.warnings.length > 0) &&
            <button type="button" className="wp-correct" onClick={onCorrect}><Pencil size={14} aria-hidden="true" />
              {readiness.blockers.includes("MERCHANDISING_MISSING") ? "Revisar configuración comercial" : "Corregir producto"}
            </button>}
          <button type="button" disabled={submitting} onClick={onClose}>Cancelar</button>
          <button type="button" className="wooly-button--primary" disabled={!canConfirm}
            onClick={() => onConfirm({ useDefaultImage, publishWithoutStock })}>
            {!submitting && <CloudUpload size={16} aria-hidden="true" />}
            {submitting ? refreshing ? "Actualizando…" : "Publicando…" : "Confirmar publicación"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PublicationCheck({ name, cancel }: { name: string; cancel: () => void }) {
  return <Dialog open onOpenChange={next => { if (!next) cancel(); }}>
    <DialogContent className="wooly-product-dialog wp-publish">
      <DialogHeader className="wp-head">
        <DialogTitle><CloudUpload aria-hidden="true" />Preparando publicación</DialogTitle>
        <DialogDescription>{name}</DialogDescription>
      </DialogHeader>
      <div className="wp-body">
        <PublicationProgress label="Verificando requisitos en JUNG CORE…" />
      </div>
      <DialogFooter className="wp-actions"><button type="button" onClick={cancel}>Cancelar</button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
