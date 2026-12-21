import type { ReactNode } from "react";
import type { ApplicationStatus } from "@dogear/shared";
import { STATUS_LABELS } from "../lib/labels";

// A labelled input. `hint` sits next to the label (e.g. "Optional"); `help`
// sits under the input, for longer guidance that would wrap the label.
// `warning` is a soft warning: shown instead of `help`, never blocks saving.
export function Field({
  label,
  hint,
  help,
  warning,
  error,
  wide,
  children,
}: {
  label: string;
  hint?: string;
  help?: string;
  warning?: string;
  error?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={`field${wide ? " form-wide" : ""}${error ? " field-invalid" : ""}`}>
      <span className="field-label">
        {label}
        {hint && <span className="field-optional"> · {hint}</span>}
      </span>
      {children}
      {error ? (
        <span className="field-error">{error}</span>
      ) : warning ? (
        <span className="field-warning">{warning}</span>
      ) : (
        help && <span className="field-help">{help}</span>
      )}
    </label>
  );
}

// Label for "when did this status happen" (the status event's occurredAt,
// today or earlier). "Saved on" and "Applied on" read clearly; for later
// stages "Interview on" sounds like a scheduled date, so say "Moved to …".
export function statusDateLabel(status: ApplicationStatus): string {
  if (status === "saved" || status === "applied") return `${STATUS_LABELS[status]} on`;
  return `Moved to ${STATUS_LABELS[status]} on`;
}

// Turn zod issues or API field errors into { fieldName: message }.
export function toFieldErrors(issues: { path: string | PropertyKey[]; message: string }[]) {
  return Object.fromEntries(
    issues.map((i) => [Array.isArray(i.path) ? String(i.path[0] ?? "") : i.path, i.message]),
  ) as Partial<Record<string, string>>;
}
