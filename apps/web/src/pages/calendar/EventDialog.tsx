import { useId, useState, type FormEvent } from "react";
import { createCalendarEventSchema, type CalendarCategory, type CalendarDay, type CalendarEvent } from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { Field, toFieldErrors } from "../../components/Field";
import { ApiRequestError } from "../../lib/api";
import type { CalendarEventInput } from "../../lib/api";
import { FormError } from "../FormError";

// Add event / Edit event (mockup "Calendar · add event and colors"). The day
// is a calendar day and the time a wall-clock time: neither ever shifts.
export function EventDialog({
  open,
  event,
  day,
  categories,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  event: CalendarEvent | null; // null: Add event
  day: CalendarDay;
  categories: CalendarCategory[];
  onClose: () => void;
  onSave: (input: CalendarEventInput) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={event ? "Edit event" : "Add event"}>
      <EventForm key={event?.id ?? `new-${day}`} event={event} day={day} categories={categories} onClose={onClose} onSave={onSave} onDelete={onDelete} />
    </Dialog>
  );
}

function EventForm({
  event,
  day,
  categories,
  onClose,
  onSave,
  onDelete,
}: {
  event: CalendarEvent | null;
  day: CalendarDay;
  categories: CalendarCategory[];
  onClose: () => void;
  onSave: (input: CalendarEventInput) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [title, setTitle] = useState(event?.title ?? "");
  const [date, setDate] = useState(event?.date ?? day);
  const [hasTime, setHasTime] = useState(event ? event.time !== null : true);
  const [time, setTime] = useState(event?.time ?? "");
  const [categoryId, setCategoryId] = useState(event?.categoryId ?? "");
  const [note, setNote] = useState(event?.note ?? "");
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const switchLabel = useId();
  const own = categories.filter((c) => c.builtin === null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const input = {
      title,
      date,
      time: hasTime ? time : null,
      categoryId: categoryId || null,
      note,
    };
    const fieldErrors: Partial<Record<string, string>> = {};
    if (hasTime && !time) fieldErrors.time = "Enter a time, or turn off Has a time.";
    const parsed = createCalendarEventSchema.safeParse({ ...input, time: input.time || null });
    if (!parsed.success) Object.assign(fieldErrors, toFieldErrors(parsed.error.issues));
    if (!parsed.success || Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const data = parsed.data;
      await onSave({ title: data.title, date: data.date, time: data.time ?? null, categoryId: data.categoryId ?? null, note: data.note ?? null });
      onClose();
    } catch (err) {
      if (err instanceof ApiRequestError && err.fields.length) setErrors(toFieldErrors(err.fields));
      setFormError(err instanceof Error ? err.message : "Could not save the event.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not delete the event.");
      setBusy(false);
    }
  }

  return (
    <form className="form-grid cal-event-form" onSubmit={submit} noValidate>
      <Field label="Title" error={errors.title} wide>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </Field>
      <Field label="Date" error={errors.date}>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Time" error={errors.time}>
        <input type="time" value={hasTime ? time : ""} disabled={!hasTime} onChange={(e) => setTime(e.target.value)} />
      </Field>
      <div className="cal-switch-row form-wide">
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={hasTime}
          aria-labelledby={switchLabel}
          onClick={() => setHasTime((v) => !v)}
        >
          <span className="switch-thumb" aria-hidden="true" />
          <span className="switch-text" aria-hidden="true">
            {hasTime ? "On" : "Off"}
          </span>
        </button>
        <span id={switchLabel} className="cal-switch-label">
          Has a time
        </span>
        <span className="muted cal-switch-help">Turn off for an all-day event</span>
      </div>
      <Field label="Category" error={errors.categoryId} wide>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">No category</option>
          {own.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Note (optional)" error={errors.note} wide>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Where, who, what to bring" maxLength={1000} />
      </Field>
      <div className="form-wide">
        <FormError message={formError} />
      </div>
      <div className="form-actions cal-event-actions form-wide">
        {event &&
          (confirmDelete ? (
            <span className="cal-confirm">
              <span>Delete this event?</span>
              <button type="button" className="button-secondary" onClick={remove} disabled={busy}>
                Yes, delete
              </button>
              <button type="button" className="link-button" onClick={() => setConfirmDelete(false)}>
                Keep it
              </button>
            </span>
          ) : (
            <button type="button" className="link-button cal-delete" onClick={() => setConfirmDelete(true)}>
              Delete event
            </button>
          ))}
        <button type="button" className="button-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={busy}>
          Save event
        </button>
      </div>
    </form>
  );
}
