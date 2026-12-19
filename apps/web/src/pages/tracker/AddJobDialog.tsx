import { useState, type ReactNode, type SubmitEvent } from "react";
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  createApplicationSchema,
  type ApplicationSource,
  type ApplicationStatus,
  type CreateApplicationInput,
} from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { ApiRequestError } from "../../lib/api";
import { useCreateApplication } from "../../lib/applications";
import { localDay, occurredAtForDay } from "../../lib/dates";
import { SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";
import { FormError } from "../FormError";

type FieldErrors = Partial<Record<string, string>>;

const emptyForm = () => ({
  company: "",
  roleTitle: "",
  jobUrl: "",
  source: "" as ApplicationSource | "",
  status: "saved" as ApplicationStatus,
  day: localDay(),
  nextFollowUpOn: "",
  notes: "",
});

export function AddJobDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Add a job">
      {/* Mounted only while open, so the form starts fresh every time. */}
      <AddJobForm onDone={onClose} />
    </Dialog>
  );
}

function AddJobForm({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState(emptyForm);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const create = useCreateApplication();

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    // Empty optional inputs are sent as null, not "".
    const input: CreateApplicationInput = {
      company: form.company,
      roleTitle: form.roleTitle,
      jobUrl: form.jobUrl.trim() || null,
      source: form.source || null,
      status: form.status,
      occurredAt: occurredAtForDay(form.day),
      nextFollowUpOn: form.nextFollowUpOn || null,
      notes: form.notes.trim() || null,
    };

    // Same schema the API uses, so most mistakes show before a request.
    const check = createApplicationSchema.safeParse(input);
    if (!check.success) {
      setFieldErrors(
        Object.fromEntries(check.error.issues.map((i) => [String(i.path[0] ?? ""), i.message])),
      );
      return;
    }

    try {
      await create.mutateAsync(input);
      onDone();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fields.length > 0) {
        setFieldErrors(Object.fromEntries(error.fields.map((f) => [f.path, f.message])));
      } else {
        setFormError(error instanceof Error ? error.message : "Could not add the job.");
      }
    }
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      <Field label="Company" error={fieldErrors.company}>
        <input
          required
          maxLength={200}
          value={form.company}
          onChange={(e) => set("company", e.target.value)}
        />
      </Field>
      <Field label="Role" error={fieldErrors.roleTitle}>
        <input
          required
          maxLength={200}
          value={form.roleTitle}
          onChange={(e) => set("roleTitle", e.target.value)}
        />
      </Field>
      <Field label="Job link" hint="Optional" error={fieldErrors.jobUrl} wide>
        <input
          type="url"
          inputMode="url"
          placeholder="https://"
          value={form.jobUrl}
          onChange={(e) => set("jobUrl", e.target.value)}
        />
      </Field>
      <Field label="Status" error={fieldErrors.status}>
        <select value={form.status} onChange={(e) => set("status", e.target.value as ApplicationStatus)}>
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>
      {/* When the job reached this status (the first status event), not a
          scheduled date: it cannot be in the future. Upcoming interviews
          get their own date later (the interviews table). */}
      <Field label={statusDateLabel(form.status)} hint="Today or earlier" error={fieldErrors.occurredAt}>
        <input
          type="date"
          required
          max={localDay()}
          value={form.day}
          onChange={(e) => set("day", e.target.value)}
        />
      </Field>
      <Field label="Source" hint="Optional" error={fieldErrors.source}>
        <select value={form.source} onChange={(e) => set("source", e.target.value as ApplicationSource | "")}>
          <option value="">Not set</option>
          {APPLICATION_SOURCES.map((s) => (
            <option key={s} value={s}>
              {SOURCE_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Follow up on" hint="Optional" error={fieldErrors.nextFollowUpOn}>
        <input
          type="date"
          value={form.nextFollowUpOn}
          onChange={(e) => set("nextFollowUpOn", e.target.value)}
        />
      </Field>
      <Field label="Notes" hint="Optional" error={fieldErrors.notes} wide>
        <textarea rows={3} maxLength={5000} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>

      <div className="form-wide">
        <FormError message={formError} />
      </div>

      <div className="form-actions form-wide">
        <button type="button" className="button-secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={create.isPending}>
          {create.isPending ? "Adding…" : "Add job"}
        </button>
      </div>
    </form>
  );
}

// "Saved on" and "Applied on" read clearly. For later stages, "Interview on"
// sounds like the interview's date, so say "Moved to Interview on".
function statusDateLabel(status: ApplicationStatus): string {
  if (status === "saved" || status === "applied") return `${STATUS_LABELS[status]} on`;
  return `Moved to ${STATUS_LABELS[status]} on`;
}

// A labelled input with an optional hint and an error shown under it.
function Field({
  label,
  hint,
  error,
  wide,
  children,
}: {
  label: string;
  hint?: string;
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
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}
