import { useEffect, useRef, useState, type RefObject, type SubmitEvent } from "react";
import {
  currentStatusEntry,
  updateEventSchema,
  type ApplicationWithTimeline,
  type StatusEvent,
  type UpdateEventInput,
} from "@dogear/shared";
import { Field, toFieldErrors } from "../../components/Field";
import { ApiRequestError } from "../../lib/api";
import { useDeleteEvent, useUpdateEvent } from "../../lib/applications";
import { formatInstant, localDay } from "../../lib/dates";
import { CLOSE_REASON_LABELS, STATUS_LABELS } from "../../lib/labels";
import { instantForEditedDay } from "../../lib/status-save";
import { useReportUnsaved } from "../../lib/unsaved";
import { FormError } from "../FormError";

const VIA_LABELS = { manual: null, extension: "Saved with the extension", email: "From email" } as const;

// The drawer's timeline, newest first. Each entry's date and note can be
// edited, and entries can be removed (except the only one: the API keeps at
// least one, since the status comes from them). The API recomputes the
// current status after either change.
export function Timeline({ application }: { application: ApplicationWithTimeline }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const events = [...application.timeline].reverse(); // API order is oldest first
  const canRemove = events.length > 1;
  // The entry that sets the current status: the most recently recorded one.
  // It is not always the top (latest-dated) entry, so it gets a tag.
  const currentId = currentStatusEntry(application.timeline)?.id;

  return (
    <section aria-labelledby="drawer-timeline">
      {/* tabIndex -1: focus lands here after an entry is removed. */}
      <h3 id="drawer-timeline" ref={headingRef} tabIndex={-1}>
        Timeline
      </h3>
      <ol className="timeline">
        {events.map((event) => (
          <TimelineEntry
            key={event.id}
            event={event}
            applicationId={application.id}
            canRemove={canRemove}
            isCurrent={event.id === currentId}
            focusAfterRemove={() => headingRef.current?.focus()}
          />
        ))}
      </ol>
    </section>
  );
}

function TimelineEntry({
  event,
  applicationId,
  canRemove,
  isCurrent,
  focusAfterRemove,
}: {
  event: StatusEvent;
  applicationId: string;
  canRemove: boolean;
  isCurrent: boolean;
  focusAfterRemove: () => void;
}) {
  const remove = useDeleteEvent(applicationId);
  const [mode, setMode] = useState<"view" | "edit" | "confirm">("view");
  const [error, setError] = useState<string | null>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (mode === "confirm") yesRef.current?.focus();
  }, [mode]);

  // After the row re-renders in view mode, put focus on one of its buttons.
  const backTo = (ref: RefObject<HTMLButtonElement | null>) => {
    setMode("view");
    requestAnimationFrame(() => ref.current?.focus());
  };

  async function confirmRemove() {
    setError(null);
    try {
      await remove.mutateAsync(event.id);
      focusAfterRemove();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove this entry.");
      backTo(removeRef);
    }
  }

  return (
    <li>
      <div className="timeline-head">
        <strong>{STATUS_LABELS[event.status]}</strong>
        {isCurrent && <span className="tag tag-current">Current</span>}
        {event.closedReason && <span className="tag tag-closed">{CLOSE_REASON_LABELS[event.closedReason]}</span>}
        <time dateTime={event.occurredAt} className="muted">
          {formatInstant(event.occurredAt)}
        </time>
      </div>

      {mode === "edit" ? (
        <EditEntryForm
          event={event}
          applicationId={applicationId}
          onDone={() => backTo(editRef)}
        />
      ) : (
        <>
          {event.note && <p className="timeline-note">{event.note}</p>}
          {VIA_LABELS[event.via] && <p className="muted field-hint">{VIA_LABELS[event.via]}</p>}
        </>
      )}

      {mode === "confirm" && (
        <div className="confirm-inline" role="group" aria-label="Confirm removal">
          <span>Remove this entry?</span>
          <button ref={yesRef} type="button" className="button-danger button-small" onClick={confirmRemove} disabled={remove.isPending}>
            {remove.isPending ? "Removing…" : "Yes"}
          </button>
          <button type="button" className="button-secondary button-small" onClick={() => backTo(removeRef)} disabled={remove.isPending}>
            No
          </button>
        </div>
      )}

      {mode === "view" && (
        <div className="interview-actions">
          <button ref={editRef} type="button" className="link-button" onClick={() => setMode("edit")}>
            Edit
          </button>
          {canRemove && (
            <button ref={removeRef} type="button" className="link-button" onClick={() => setMode("confirm")}>
              Remove
            </button>
          )}
        </div>
      )}
      {error && <FormError message={error} />}
    </li>
  );
}

function EditEntryForm({
  event,
  applicationId,
  onDone,
}: {
  event: StatusEvent;
  applicationId: string;
  onDone: () => void;
}) {
  const update = useUpdateEvent(applicationId);
  const originalDay = localDay(new Date(event.occurredAt));
  const [day, setDay] = useState(originalDay);
  const [note, setNote] = useState(event.note ?? "");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  useReportUnsaved(day !== originalDay || (note.trim() || null) !== event.note);

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    // Only what changed; nothing changed means nothing is sent.
    const input: UpdateEventInput = {};
    if (day !== originalDay) input.occurredAt = instantForEditedDay(day);
    const nextNote = note.trim() || null;
    if (nextNote !== event.note) input.note = nextNote;
    if (Object.keys(input).length === 0) return onDone();

    const check = updateEventSchema.safeParse(input);
    if (!check.success) return setFieldErrors(toFieldErrors(check.error.issues));

    try {
      await update.mutateAsync({ eventId: event.id, input });
      onDone();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fields.length > 0) setFieldErrors(toFieldErrors(error.fields));
      else setFormError(error instanceof Error ? error.message : "Could not save this entry.");
    }
  }

  return (
    <form className="form-grid timeline-edit" onSubmit={handleSubmit} noValidate>
      <Field label="Date" help="Today or earlier" error={fieldErrors.occurredAt}>
        <input type="date" required max={localDay()} value={day} onChange={(e) => setDay(e.target.value)} />
      </Field>
      <Field label="Note" hint="Optional" error={fieldErrors.note} wide>
        <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="form-wide">
        <FormError message={formError} />
      </div>
      <div className="form-actions form-wide">
        <button type="button" className="button-secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={update.isPending}>
          {update.isPending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
