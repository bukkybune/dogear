import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import type { ApplicationStatus } from "@dogear/shared";
import { STATUS_LABELS } from "../lib/labels";

// A labelled control. `hint` sits next to the label (e.g. "Optional") and is
// part of the name; `help` sits under the control for longer guidance;
// `warning` is a soft warning (shown instead of `help`, never blocks saving).
// Help, warnings and errors sit OUTSIDE the <label>, so they are not read as
// part of the control's name, and are tied to it with aria-describedby; an
// error also sets aria-invalid. A single input, select or textarea child is
// labelled directly; anything else becomes a named group.
type ControlProps = { id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean | "true" | "false" };

const isControl = (node: ReactNode): node is ReactElement<ControlProps> =>
  isValidElement(node) && typeof node.type === "string" && ["input", "select", "textarea"].includes(node.type);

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
  const autoId = useId();
  const labelId = `${autoId}-label`;
  const describedId = `${autoId}-described`;
  const message = error ?? warning ?? help;
  const className = `field${wide ? " form-wide" : ""}${error ? " field-invalid" : ""}`;
  const labelText = (
    <>
      {label}
      {hint && <span className="field-optional"> · {hint}</span>}
    </>
  );
  const describedBy = (own?: string) => [own, message ? describedId : undefined].filter(Boolean).join(" ") || undefined;
  const after = error ? (
    <span id={describedId} className="field-error">
      {error}
    </span>
  ) : warning ? (
    <span id={describedId} className="field-warning">
      {warning}
    </span>
  ) : (
    help && (
      <span id={describedId} className="field-help">
        {help}
      </span>
    )
  );

  if (isControl(children)) {
    const controlId = children.props.id ?? `${autoId}-control`;
    return (
      <div className={className}>
        <label className="field-label" htmlFor={controlId} id={labelId}>
          {labelText}
        </label>
        {cloneElement(children, {
          id: controlId,
          "aria-describedby": describedBy(children.props["aria-describedby"]),
          ...(error ? { "aria-invalid": true } : {}),
        })}
        {after}
      </div>
    );
  }
  return (
    <div className={className} role="group" aria-labelledby={labelId} aria-describedby={describedBy()} {...(error ? { "aria-invalid": true } : {})}>
      <span className="field-label" id={labelId}>
        {labelText}
      </span>
      {children}
      {after}
    </div>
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
