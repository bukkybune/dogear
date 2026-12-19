import { useEffect, useRef, useState, type SubmitEvent } from "react";
import {
  createInterviewSchema,
  INTERVIEW_DURATION_MAX,
  INTERVIEW_DURATION_MIN,
  INTERVIEW_TYPES,
  updateInterviewSchema,
  type ApplicationWithTimeline,
  type CreateInterviewInput,
  type Interview,
  type InterviewType,
  type UpdateInterviewInput,
} from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { Field, toFieldErrors } from "../../components/Field";
import { ApiRequestError } from "../../lib/api";
import { useCreateInterview, useDeleteInterview, useUpdateInterview } from "../../lib/applications";
import { isoToZonedParts, zonedDateTimeToIso } from "../../lib/datetime";
import { formatInterviewTime, splitInterviews } from "../../lib/interviews";
import { INTERVIEW_TYPE_LABELS } from "../../lib/labels";
import { safeHttpUrl } from "../../lib/links";
import { useNow } from "../../lib/use-now";
import { FormError } from "../FormError";

type FormState = { mode: "add" } | { mode: "edit"; interview: Interview } | null;

export function InterviewsSection({ application }: { application: ApplicationWithTimeline }) {
  const now = useNow();
  const { upcoming, past } = splitInterviews(application.interviews, now);
  const [form, setForm] = useState<FormState>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);

  const rowProps = {
    applicationId: application.id,
    now,
    onEdit: (interview: Interview) => setForm({ mode: "edit", interview }),
    // After a removal the row is gone; the nearest sensible place for focus.
    focusAfterRemove: () => addButtonRef.current?.focus(),
  };

  return (
    <section aria-labelledby="drawer-interviews">
      <div className="section-heading">
        <h3 id="drawer-interviews">Interviews</h3>
        <button ref={addButtonRef} type="button" className="link-button" onClick={() => setForm({ mode: "add" })}>
          + Add interview
        </button>
      </div>

      {upcoming.length === 0 && past.length === 0 && <p className="muted">No interviews yet.</p>}
      {upcoming.length === 0 && past.length > 0 && <p className="muted">Nothing upcoming.</p>}

      {upcoming.length > 0 && (
        <ul className="interview-list" aria-label="Upcoming interviews">
          {upcoming.map((i) => (
            <InterviewRow key={i.id} interview={i} {...rowProps} />
          ))}
        </ul>
      )}

      {past.length > 0 && (
        <>
          <h4 className="interview-past-heading">Past</h4>
          <ul className="interview-list interview-list-past" aria-label="Past interviews">
            {past.map((i) => (
              <InterviewRow key={i.id} interview={i} {...rowProps} />
            ))}
          </ul>
        </>
      )}

      <Dialog
        open={form !== null}
        onClose={() => setForm(null)}
        title={form?.mode === "edit" ? "Edit interview" : "Add an interview"}
      >
        {form && (
          <InterviewForm
            applicationId={application.id}
            interview={form.mode === "edit" ? form.interview : undefined}
            onDone={() => setForm(null)}
          />
        )}
      </Dialog>
    </section>
  );
}

function InterviewRow({
  interview,
  applicationId,
  now,
  onEdit,
  focusAfterRemove,
}: {
  interview: Interview;
  applicationId: string;
  now: Date;
  onEdit: (interview: Interview) => void;
  focusAfterRemove: () => void;
}) {
  const remove = useDeleteInterview(applicationId);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);

  // Focus "Yes" as soon as the confirmation appears.
  useEffect(() => {
    if (confirming) yesRef.current?.focus();
  }, [confirming]);

  function cancel() {
    setConfirming(false);
    // Back to the row's Remove button after React re-renders it.
    requestAnimationFrame(() => removeRef.current?.focus());
  }

  async function confirmRemove() {
    setError(null);
    try {
      await remove.mutateAsync(interview.id);
      focusAfterRemove();
    } catch (e) {
      setConfirming(false);
      setError(e instanceof Error ? e.message : "Could not remove the interview.");
      requestAnimationFrame(() => removeRef.current?.focus());
    }
  }

  const href = interview.linkOrLocation ? safeHttpUrl(interview.linkOrLocation) : null;

  return (
    <li className="interview-row">
      <div className="interview-head">
        <strong>{INTERVIEW_TYPE_LABELS[interview.type]}</strong>
        <time dateTime={interview.scheduledAt}>{formatInterviewTime(interview.scheduledAt, now)}</time>
        {interview.durationMinutes && <span className="muted">· {interview.durationMinutes} min</span>}
      </div>

      {interview.linkOrLocation &&
        (href ? (
          // Only absolute http(s) URLs become links (see safeHttpUrl).
          <a href={href} target="_blank" rel="noopener noreferrer" className="interview-link">
            {interview.linkOrLocation}
          </a>
        ) : (
          <p className="interview-location">{interview.linkOrLocation}</p>
        ))}
      {interview.notes && <p className="interview-notes">{interview.notes}</p>}

      {confirming ? (
        <div className="confirm-inline" role="group" aria-label="Confirm removal">
          <span>Remove this interview?</span>
          <button ref={yesRef} type="button" className="button-danger button-small" onClick={confirmRemove} disabled={remove.isPending}>
            {remove.isPending ? "Removing…" : "Yes"}
          </button>
          <button type="button" className="button-secondary button-small" onClick={cancel} disabled={remove.isPending}>
            No
          </button>
        </div>
      ) : (
        <div className="interview-actions">
          <button type="button" className="link-button" onClick={() => onEdit(interview)}>
            Edit
          </button>
          <button ref={removeRef} type="button" className="link-button" onClick={() => setConfirming(true)}>
            Remove
          </button>
        </div>
      )}
      {error && <FormError message={error} />}
    </li>
  );
}

function InterviewForm({
  applicationId,
  interview,
  onDone,
}: {
  applicationId: string;
  interview?: Interview;
  onDone: () => void;
}) {
  const create = useCreateInterview(applicationId);
  const update = useUpdateInterview(applicationId);
  const initial = interview ? isoToZonedParts(interview.scheduledAt) : { day: "", time: "" };
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const [type, setType] = useState<InterviewType>(interview?.type ?? "other");
  const [duration, setDuration] = useState(interview?.durationMinutes?.toString() ?? "");
  const [linkOrLocation, setLinkOrLocation] = useState(interview?.linkOrLocation ?? "");
  const [notes, setNotes] = useState(interview?.notes ?? "");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const missing: Record<string, string> = {};
    if (!day) missing.day = "Enter a date.";
    if (!time) missing.time = "Enter a time.";
    if (Object.keys(missing).length > 0) return setFieldErrors(missing);

    const values = {
      // The shared helper turns the local day and time into one instant.
      scheduledAt: zonedDateTimeToIso(day, time),
      type,
      durationMinutes: duration === "" ? null : Number(duration),
      linkOrLocation: linkOrLocation.trim() || null,
      notes: notes.trim() || null,
    };

    try {
      if (!interview) {
        const input: CreateInterviewInput = values;
        const check = createInterviewSchema.safeParse(input);
        if (!check.success) return setFieldErrors(toFieldErrors(check.error.issues));
        await create.mutateAsync(input);
      } else {
        // Send only what changed.
        const input: UpdateInterviewInput = {};
        if (values.scheduledAt !== interview.scheduledAt) input.scheduledAt = values.scheduledAt;
        if (values.type !== interview.type) input.type = values.type;
        if (values.durationMinutes !== interview.durationMinutes) input.durationMinutes = values.durationMinutes;
        if (values.linkOrLocation !== interview.linkOrLocation) input.linkOrLocation = values.linkOrLocation;
        if (values.notes !== interview.notes) input.notes = values.notes;
        if (Object.keys(input).length === 0) return onDone();
        const check = updateInterviewSchema.safeParse(input);
        if (!check.success) return setFieldErrors(toFieldErrors(check.error.issues));
        await update.mutateAsync({ id: interview.id, input });
      }
      onDone();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fields.length > 0) {
        setFieldErrors(toFieldErrors(error.fields));
      } else {
        // e.g. 409: "An application can have at most 50 interviews."
        setFormError(error instanceof Error ? error.message : "Could not save the interview.");
      }
    }
  }

  // scheduledAt problems (e.g. more than 2 years ahead) show under the date.
  const dateError = fieldErrors.day ?? fieldErrors.scheduledAt;

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      <Field label="Date" error={dateError}>
        <input type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
      </Field>
      <Field label="Time" error={fieldErrors.time}>
        <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
      </Field>
      <Field label="Type" error={fieldErrors.type}>
        <select value={type} onChange={(e) => setType(e.target.value as InterviewType)}>
          {INTERVIEW_TYPES.map((t) => (
            <option key={t} value={t}>
              {INTERVIEW_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Length in minutes" hint="Optional" error={fieldErrors.durationMinutes}>
        <input
          type="number"
          inputMode="numeric"
          min={INTERVIEW_DURATION_MIN}
          max={INTERVIEW_DURATION_MAX}
          step={5}
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
        />
      </Field>
      <Field label="Link or location" hint="Optional" error={fieldErrors.linkOrLocation} wide>
        <input
          maxLength={2048}
          placeholder="https://zoom.us/j/… or an address"
          value={linkOrLocation}
          onChange={(e) => setLinkOrLocation(e.target.value)}
        />
      </Field>
      <Field label="Notes" hint="Optional" error={fieldErrors.notes} wide>
        <textarea rows={2} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <div className="form-wide">
        <FormError message={formError} />
      </div>
      <div className="form-actions form-wide">
        <button type="button" className="button-secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={pending}>
          {pending ? "Saving…" : interview ? "Save" : "Add interview"}
        </button>
      </div>
    </form>
  );
}
