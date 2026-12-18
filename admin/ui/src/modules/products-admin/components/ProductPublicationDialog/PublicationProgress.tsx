import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import "./PublicationDialog.css";

type ProgressProps = {
  label: string;
  detail?: string;
  completed?: number;
  total?: number;
  tone?: "working" | "success" | "warning";
};

export function PublicationProgress({ label, detail, completed, total, tone = "working" }: ProgressProps) {
  const Icon = tone === "working" ? Loader2 : tone === "success" ? CheckCircle2 : AlertTriangle;
  return (
    <div className="wp-progress" data-tone={tone} role="status" aria-atomic="true">
      <div>
        <Icon size={17} aria-hidden="true" />
        <strong>{label}</strong>
        {total !== undefined && <b>{completed} de {total}</b>}
      </div>
      {detail && <p>{detail}</p>}
      {tone === "working" && <progress aria-label={label} value={completed} max={total} />}
    </div>
  );
}
