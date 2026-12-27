import { useId, useState, type SubmitEvent } from "react";
import {
  createTouchSchema,
  followUpAfterTouch,
  TOUCH_KINDS,
  TOUCH_NOTE_MAX,
  type CreateTouchInput,
  type OutreachPerson,
  type TouchKind,
} from "@dogear/shared";
import { Dialog } from "../../../components/Dialog";
import { Field, toFieldErrors } from "../../../components/Field";
import { ApiRequestError } from "../../../lib/api";
import { useCreateTouch } from "../../../lib/applications";
import { formatDay, localDay } from "../../../lib/dates";
import { TOUCH_KIND_LABELS } from "../../../lib/labels";
import { FormError } from "../../FormError";

// "Log a touch": what you did to reach someone, when, a note, and the
// follow-up date (collapsed to one line until Change). A dialog over the
// drawer, like Add interview.
export function TouchDialog({ person, open, onClose }: { person: OutreachPerson; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Log a touch" subtitle={person.name}>
      {open && <TouchForm person={person} onDone={onClose} />}
    </Dialog>
  );
}

// The follow-up date the dialog starts with: a date set by hand stays;
// otherwise the touch date plus 4 business days (the shared rule).
const prefillFor = (person: OutreachPerson, day: string) =>
  day ? (followUpAfterTouch(person, "messaged", day).followUpOn ?? "") : (person.followUpOn ?? "");

function TouchForm({ person, onDone }: { person: OutreachPerson; onDone: () => void }) {
  const create = useCreateTouch();
  const today = localDay();
  const [kind, setKind] = useState<TouchKind | null>(null);
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState(() => prefillFor(person, today));
  const [followUpEdited, setFollowUpEdited] = useState(false);
  const [changing, setChanging] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const kindErrorId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  // Suggested while it follows the shared rule (not set by hand, not changed here).
  const suggested = !followUpEdited && !(person.followUpOn !== null && !person.followUpSuggested);

  function changeDay(value: string) {
    setDay(value);
    // Until the follow-up date is changed by hand, it follows the touch date.
    if (!followUpEdited) setFollowUp(prefillFor(person, value));
  }
  function changeFollowUp(value: string) {
    setFollowUp(value);
    setFollowUpEdited(true);
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    const missing: Record<string, string> = {};
    if (!kind) missing.kind = "Choose what you did.";
    if (!day) missing.occurredOn = "Enter a date.";
    else if (day > today) missing.occurredOn = "Cannot be in the future.";
    if (!kind || Object.keys(missing).length > 0) return setFieldErrors(missing);

    // A reply is recorded with the status tag (Replied), not here.
    const input: CreateTouchInput = {
      kind,
      occurredOn: day,
      replied: false,
      note: note.trim() || null,
      // Sent only when changed by hand: it then stays as chosen (null: none).
      ...(followUpEdited && { followUpOn: followUp || null }),
    };
    const check = createTouchSchema.safeParse(input);
    if (!check.success) return setFieldErrors(toFieldErrors(check.error.issues));
    try {
      await create.mutateAsync({ personId: person.id, input });
      onDone();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fields.length > 0) setFieldErrors(toFieldErrors(error.fields));
      else setFormError(error instanceof Error ? error.message : "Could not save this.");
    }
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      <fieldset
        className={`form-wide touch-kinds${fieldErrors.kind ? " field-invalid" : ""}`}
        aria-invalid={fieldErrors.kind ? true : undefined}
        aria-describedby={fieldErrors.kind ? kindErrorId : undefined}
      >
        <legend className="field-label">What did you do?</legend>
        <div className="touch-chips">
          {TOUCH_KINDS.map((k) => (
            <label key={k} className="touch-chip">
              <input type="radio" name="touch-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
              {TOUCH_KIND_LABELS[k]}
            </label>
          ))}
        </div>
        {fieldErrors.kind && (
          <span id={kindErrorId} className="field-error">
            {fieldErrors.kind}
          </span>
        )}
      </fieldset>
      <Field label="Date" error={fieldErrors.occurredOn}>
        <input type="date" required max={today} value={day} onChange={(e) => changeDay(e.target.value)} />
      </Field>
      <Field label="Note" hint="Optional" error={fieldErrors.note} wide>
        <textarea rows={2} maxLength={TOUCH_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>

      <div className="form-wide touch-followup">
        {changing ? (
          <div className="outreach-date-field">
            <Field label="Follow up on" hint="Optional" error={fieldErrors.followUpOn}>
              <input type="date" value={followUp} onChange={(e) => changeFollowUp(e.target.value)} />
            </Field>
            {followUp && (
              <button type="button" className="link-button" aria-label="Clear the follow-up date" onClick={() => changeFollowUp("")}>
                Clear
              </button>
            )}
          </div>
        ) : (
          <div className="touch-followup-line">
            <p>
              {followUp ? (
                <>
                  Follow up {formatDay(followUp)}
                  {suggested && (
                    <>
                      {" "}
                      <span className="outreach-suggested">Suggested</span>
                    </>
                  )}
                </>
              ) : (
                "No follow-up date"
              )}
            </p>
            <button type="button" className="link-button" aria-label="Change the follow-up date" onClick={() => setChanging(true)}>
              Change
            </button>
          </div>
        )}
      </div>

      <div className="form-wide">
        <FormError message={formError} />
      </div>
      <div className="form-actions form-wide">
        <button type="button" className="button-secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={create.isPending}>
          {create.isPending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
