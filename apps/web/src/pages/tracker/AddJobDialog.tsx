import { useState, type SubmitEvent } from "react";
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  createApplicationSchema,
  INTERVIEW_TYPES,
  sourceFromUrl,
  STATUSES_WITH_INTERVIEWS,
  type ApplicationSource,
  type ApplicationStatus,
  type CreateApplicationInput,
  type FitAnswer,
  type InterviewType,
} from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { Field, statusDateLabel, toFieldErrors } from "../../components/Field";
import { ApiRequestError } from "../../lib/api";
import { useCreateApplication } from "../../lib/applications";
import { localDay, occurredAtForDay } from "../../lib/dates";
import { zonedDateTimeToIso } from "../../lib/datetime";
import { INTERVIEW_TYPE_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";
import { useMe } from "../../lib/me";
import { FormError } from "../FormError";
import { FitChoice } from "./FitChoice";

type FieldErrors = Partial<Record<string, string>>;

const emptyForm = () => ({
  company: "",
  roleTitle: "",
  jobUrl: "",
  source: "" as ApplicationSource | "",
  status: "saved" as ApplicationStatus,
  day: localDay(),
  nextFollowUpOn: "",
  closesOn: "",
  notes: "",
  // The user's own answers; Unknown means skipped and is not sent.
  optFit: "unknown" as FitAnswer,
  sponsorship: "unknown" as FitAnswer,
  // Optional first interview, offered for Screen and Interview only.
  interviewDay: "",
  interviewTime: "",
  interviewType: "other" as InterviewType,
});

const offersInterview = (status: ApplicationStatus) =>
  (STATUSES_WITH_INTERVIEWS as readonly ApplicationStatus[]).includes(status);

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
  // The fit questions show only while the Authorization module is shown
  // (and not while /me is loading, so they never flash in).
  const showFit = useMe().data?.profile?.authorizationEnabled === true;

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  // Source from the link: filled only while Source is empty or was filled from
  // the link, never over a choice made by hand.
  const [sourceByHand, setSourceByHand] = useState(false);
  const setJobUrl = (value: string) =>
    setForm((f) => ({ ...f, jobUrl: value, ...(!sourceByHand && { source: sourceFromUrl(value) ?? "" }) }));

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    // Next interview: only when offered for this status, and only if both a
    // date and a time were given. Half-filled is a mistake worth flagging.
    let nextInterview: CreateApplicationInput["nextInterview"];
    if (offersInterview(form.status) && (form.interviewDay || form.interviewTime)) {
      if (!form.interviewDay || !form.interviewTime) {
        setFieldErrors({
          ...(!form.interviewDay && { interviewDay: "Enter a date, or clear the time." }),
          ...(!form.interviewTime && { interviewTime: "Enter a time, or clear the date." }),
        });
        return;
      }
      nextInterview = {
        // The shared helper turns the local day and time into one instant.
        scheduledAt: zonedDateTimeToIso(form.interviewDay, form.interviewTime),
        type: form.interviewType,
      };
    }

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
      // Only what was chosen: an empty date or an Unknown answer is left out.
      ...(form.closesOn && { closesOn: form.closesOn }),
      ...(showFit && form.optFit !== "unknown" && { optFit: form.optFit }),
      ...(showFit && form.sponsorship !== "unknown" && { sponsorship: form.sponsorship }),
      ...(nextInterview && { nextInterview }),
    };

    // Same schema the API uses, so most mistakes show before a request.
    const check = createApplicationSchema.safeParse(input);
    if (!check.success) {
      setFieldErrors(toFieldErrors(check.error.issues));
      return;
    }

    try {
      await create.mutateAsync(input);
      onDone();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fields.length > 0) {
        setFieldErrors(toFieldErrors(error.fields));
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
          onChange={(e) => setJobUrl(e.target.value)}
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
      <Field label={statusDateLabel(form.status)} help="Today or earlier" error={fieldErrors.occurredAt}>
        <input
          type="date"
          required
          max={localDay()}
          value={form.day}
          onChange={(e) => set("day", e.target.value)}
        />
      </Field>
      <Field label="Follow up on" hint="Optional" error={fieldErrors.nextFollowUpOn}>
        <input
          type="date"
          value={form.nextFollowUpOn}
          onChange={(e) => set("nextFollowUpOn", e.target.value)}
        />
      </Field>
      <Field label="Closing date" hint="Optional" error={fieldErrors.closesOn}>
        <input type="date" value={form.closesOn} onChange={(e) => set("closesOn", e.target.value)} />
      </Field>
      <Field label="Source" hint="Optional" error={fieldErrors.source}>
        <select
          value={form.source}
          onChange={(e) => {
            setSourceByHand(e.target.value !== "");
            set("source", e.target.value as ApplicationSource | "");
          }}
        >
          <option value="">Not set</option>
          {APPLICATION_SOURCES.map((s) => (
            <option key={s} value={s}>
              {SOURCE_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>

      {offersInterview(form.status) && (
        // A scheduled date, unlike "Moved to … on" above: it can be in the future.
        <fieldset className="form-wide form-fieldset">
          <legend>
            Next interview <span className="field-optional">· Optional</span>
          </legend>
          <div className="form-grid form-grid-3">
            <Field label="Date" error={fieldErrors.interviewDay ?? fieldErrors.nextInterview}>
              <input type="date" value={form.interviewDay} onChange={(e) => set("interviewDay", e.target.value)} />
            </Field>
            <Field label="Time" error={fieldErrors.interviewTime}>
              <input type="time" value={form.interviewTime} onChange={(e) => set("interviewTime", e.target.value)} />
            </Field>
            <Field label="Type">
              <select
                value={form.interviewType}
                onChange={(e) => set("interviewType", e.target.value as InterviewType)}
              >
                {INTERVIEW_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {INTERVIEW_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </fieldset>
      )}
      {showFit && (
        <fieldset className="form-wide form-fieldset fit-fieldset">
          <legend>Work authorization fit</legend>
          <div className="form-grid">
            <FitChoice legend="Open to OPT or STEM OPT?" value={form.optFit} onChange={(answer) => set("optFit", answer)} />
            <FitChoice legend="Visa sponsorship?" value={form.sponsorship} onChange={(answer) => set("sponsorship", answer)} />
          </div>
        </fieldset>
      )}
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
