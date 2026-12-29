import { useCallback, useRef, useState, type SubmitEvent } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  CLOSE_REASONS,
  linkedInCompanyPage,
  updateApplicationSchema,
  updateEventSchema,
  updateStatusSchema,
  type ApplicationSource,
  type ApplicationStatus,
  type ApplicationWithTimeline,
  type CloseReason,
  type FitAnswer,
  type UpdateApplicationInput,
} from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { Field, toFieldErrors } from "../../components/Field";
import { ApiRequestError } from "../../lib/api";
import { useApplication, useChangeStatus, useUpdateApplication, useUpdateEvent } from "../../lib/applications";
import { formatDay, localDay } from "../../lib/dates";
import { usePendingDelete } from "../../lib/pending-delete";
import { defaultDayFor, planStatusSave } from "../../lib/status-save";
import { CLOSE_REASON_LABELS, FIT_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";
import { useMe } from "../../lib/me";
import { useReportUnsaved, UnsavedChangesProvider } from "../../lib/unsaved";
import { returnFocusAfterClose } from "../../lib/focus-return";
import { FormError } from "../FormError";
import { FitChoice } from "./FitChoice";
import { InterviewsSection } from "./InterviewsSection";
import { OutreachSection } from "./outreach/OutreachSection";
import { Timeline } from "./Timeline";

// Opened by the route /tracker/:id, so Back closes it and the URL can be
// shared or bookmarked. Closing returns to /tracker with the same query
// string (view and filters, from 6d on), or to Home when Home opened it
// (the { from: "home" } marker in the location state).
export function ApplicationDrawer() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const fromHome = (state as { from?: unknown } | null)?.from === "home";
  const { data, isPending, isError, error } = useApplication(id);
  // Every way of closing returns focus to the row, chip or card that opened
  // the drawer (or the page's h1 when there is none, or after Delete job).
  const close = (options?: { toHeading?: boolean }) => {
    if (fromHome) navigate("/");
    else navigate({ pathname: "/tracker", search });
    returnFocusAfterClose(options);
  };

  // Forms in the drawer report unsaved changes; closing (Escape, ×, a click
  // on the dimmed area) asks first instead of throwing them away.
  const unsaved = useRef(new Set<string>());
  const report = useCallback((key: string, isUnsaved: boolean) => {
    if (isUnsaved) unsaved.current.add(key);
    else unsaved.current.delete(key);
  }, []);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const beforeClose = () => {
    if (unsaved.current.size === 0) return true;
    setConfirmingClose(true);
    return false;
  };

  const title = data ? data.roleTitle : isError ? "Job not found" : "Loading…";
  return (
    <Dialog open onClose={() => close()} title={title} subtitle={data?.company} variant="drawer" dismissOnBackdrop beforeClose={beforeClose}>
      {isPending && (
        <p className="muted" role="status">
          Loading…
        </p>
      )}
      {isError && (
        <p>
          {error instanceof ApiRequestError && error.status === 404
            ? "This job does not exist or was deleted."
            : `Could not load this job. ${error.message}`}
        </p>
      )}
      <UnsavedChangesProvider value={report}>{data && <DrawerBody application={data} onDeleted={() => close({ toHeading: true })} />}</UnsavedChangesProvider>
      <Dialog open={confirmingClose} onClose={() => setConfirmingClose(false)} title="Discard your changes?">
        <p>Some changes in this job are not saved.</p>
        <div className="form-actions">
          <button type="button" className="button-secondary" onClick={() => setConfirmingClose(false)}>
            Keep editing
          </button>
          <button
            type="button"
            className="button-danger"
            onClick={() => {
              setConfirmingClose(false);
              close();
            }}
          >
            Discard and close
          </button>
        </div>
      </Dialog>
    </Dialog>
  );
}

function DrawerBody({
  application,
  onDeleted,
}: {
  application: ApplicationWithTimeline;
  onDeleted: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const { scheduleDelete } = usePendingDelete();
  // "Work authorization fit" shows only while the Authorization module is
  // shown (and not while /me is loading, so it never flashes in). Hiding it
  // keeps the answers.
  const showFit = useMe().data?.profile?.authorizationEnabled === true;

  function handleDelete() {
    scheduleDelete(application.id, `${application.roleTitle} at ${application.company}`);
    onDeleted();
  }

  return (
    <div className="drawer-body">
      <section aria-labelledby="drawer-details">
        <div className="section-heading">
          <h3 id="drawer-details">Details</h3>
          {!editing && (
            <button type="button" className="link-button" onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
        </div>
        {editing ? (
          <EditDetailsForm application={application} showFit={showFit} onDone={() => setEditing(false)} />
        ) : (
          <DetailsView application={application} showFit={showFit} />
        )}
      </section>

      <section aria-labelledby="drawer-status">
        <h3 id="drawer-status">Status</h3>
        <p className="current-status">
          <span className="status-pill">{STATUS_LABELS[application.currentStatus]}</span>
          {application.closedReason && (
            <span className="tag tag-closed">{CLOSE_REASON_LABELS[application.closedReason]}</span>
          )}
        </p>
        {/* Remount after each change so the form resets to the new status. */}
        <ChangeStatusForm key={`${application.updatedAt}:${application.timeline.length}`} application={application} />
      </section>

      <OutreachSection application={application} />

      <InterviewsSection application={application} />

      <Timeline application={application} />

      <section className="drawer-danger">
        <button type="button" className="button-danger" onClick={handleDelete}>
          Delete job
        </button>
      </section>
    </div>
  );
}

// The user's own answer, never a fact about the company.
const fitText = (answer: FitAnswer) => (answer === "unknown" ? FIT_LABELS.unknown : `${FIT_LABELS[answer]} (your answer)`);

function DetailsView({ application, showFit }: { application: ApplicationWithTimeline; showFit: boolean }) {
  return (
    <>
      <dl className="details-list">
        <dt>Job link</dt>
        <dd>
          {application.jobUrl ? (
            // jobUrl is validated as http(s) by the API, so it cannot run script.
            <a className="job-link" href={application.jobUrl} target="_blank" rel="noopener noreferrer">
              {new URL(application.jobUrl).hostname}
            </a>
          ) : (
            <span className="muted">None</span>
          )}
        </dd>
        <dt>Company LinkedIn page</dt>
        <dd>
          {application.linkedinCompanyUrl ? (
            // Stored normalized by the API (https://www.linkedin.com/company/<slug>/).
            <a className="job-link" href={application.linkedinCompanyUrl} target="_blank" rel="noopener noreferrer">
              {application.linkedinCompanyUrl.replace(/^https:\/\/www\./, "").replace(/\/$/, "")}
            </a>
          ) : (
            <span className="muted">None</span>
          )}
        </dd>
        <dt>Source</dt>
        <dd>{application.source ? SOURCE_LABELS[application.source] : <span className="muted">Not set</span>}</dd>
        <dt>Follow up on</dt>
        <dd>
          {application.nextFollowUpOn ? (
            <span className="tag tag-straw">{formatDay(application.nextFollowUpOn)}</span>
          ) : (
            <span className="muted">None</span>
          )}
        </dd>
        <dt>Closing date</dt>
        <dd>{application.closesOn ? formatDay(application.closesOn) : <span className="muted">None</span>}</dd>
        <dt>Notes</dt>
        <dd className="notes">{application.notes ?? <span className="muted">None</span>}</dd>
      </dl>
      {showFit && (
        <>
          <h4 className="details-subheading">Work authorization fit</h4>
          <dl className="details-list details-list--fit">
            <dt>Open to OPT or STEM OPT?</dt>
            <dd>{application.optFit === "unknown" ? <span className="muted">{fitText("unknown")}</span> : fitText(application.optFit)}</dd>
            <dt>Visa sponsorship?</dt>
            <dd>{application.sponsorship === "unknown" ? <span className="muted">{fitText("unknown")}</span> : fitText(application.sponsorship)}</dd>
            <dt>Fit notes</dt>
            <dd className="notes">{application.workAuthNote ?? <span className="muted">None</span>}</dd>
          </dl>
        </>
      )}
    </>
  );
}

function EditDetailsForm({
  application,
  showFit,
  onDone,
}: {
  application: ApplicationWithTimeline;
  showFit: boolean;
  onDone: () => void;
}) {
  const update = useUpdateApplication(application.id);
  const [form, setForm] = useState({
    company: application.company,
    roleTitle: application.roleTitle,
    jobUrl: application.jobUrl ?? "",
    source: (application.source ?? "") as ApplicationSource | "",
    nextFollowUpOn: application.nextFollowUpOn ?? "",
    closesOn: application.closesOn ?? "",
    notes: application.notes ?? "",
    optFit: application.optFit,
    sponsorship: application.sponsorship,
    workAuthNote: application.workAuthNote ?? "",
    linkedinCompanyUrl: application.linkedinCompanyUrl ?? "",
  });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  useReportUnsaved(
    form.company !== application.company ||
      form.roleTitle !== application.roleTitle ||
      form.jobUrl !== (application.jobUrl ?? "") ||
      form.source !== (application.source ?? "") ||
      form.nextFollowUpOn !== (application.nextFollowUpOn ?? "") ||
      form.closesOn !== (application.closesOn ?? "") ||
      form.notes !== (application.notes ?? "") ||
      form.optFit !== application.optFit ||
      form.sponsorship !== application.sponsorship ||
      form.workAuthNote !== (application.workAuthNote ?? "") ||
      form.linkedinCompanyUrl !== (application.linkedinCompanyUrl ?? ""),
  );

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    // Send only what changed; an emptied optional field is sent as null.
    const next = {
      company: form.company.trim(),
      roleTitle: form.roleTitle.trim(),
      jobUrl: form.jobUrl.trim() || null,
      source: form.source || null,
      nextFollowUpOn: form.nextFollowUpOn || null,
      closesOn: form.closesOn || null,
      notes: form.notes.trim() || null,
      workAuthNote: form.workAuthNote.trim() || null,
    };
    const input: UpdateApplicationInput = {};
    if (next.company !== application.company) input.company = next.company;
    if (next.roleTitle !== application.roleTitle) input.roleTitle = next.roleTitle;
    if (next.jobUrl !== application.jobUrl) input.jobUrl = next.jobUrl;
    if (next.source !== application.source) input.source = next.source;
    if (next.nextFollowUpOn !== application.nextFollowUpOn) input.nextFollowUpOn = next.nextFollowUpOn;
    if (next.closesOn !== application.closesOn) input.closesOn = next.closesOn;
    if (next.notes !== application.notes) input.notes = next.notes;
    // Compared normalized; anything that is not a company page goes to the
    // schema check below, which explains what is expected.
    const companyPage = form.linkedinCompanyUrl.trim();
    const normalizedPage = companyPage ? linkedInCompanyPage(companyPage) : null;
    if (companyPage && !normalizedPage) input.linkedinCompanyUrl = companyPage;
    else if (normalizedPage !== application.linkedinCompanyUrl) input.linkedinCompanyUrl = normalizedPage;
    // The fit answers are only on the form while the module is shown.
    if (showFit) {
      if (form.optFit !== application.optFit) input.optFit = form.optFit;
      if (form.sponsorship !== application.sponsorship) input.sponsorship = form.sponsorship;
      if (next.workAuthNote !== application.workAuthNote) input.workAuthNote = next.workAuthNote;
    }
    if (Object.keys(input).length === 0) return onDone(); // nothing changed

    const check = updateApplicationSchema.safeParse(input);
    if (!check.success) return setFieldErrors(toFieldErrors(check.error.issues));

    try {
      await update.mutateAsync(input);
      onDone();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fields.length > 0) {
        setFieldErrors(toFieldErrors(error.fields));
      } else {
        setFormError(error instanceof Error ? error.message : "Could not save.");
      }
    }
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      <Field label="Company" error={fieldErrors.company}>
        <input value={form.company} maxLength={200} onChange={(e) => set("company", e.target.value)} />
      </Field>
      <Field label="Role" error={fieldErrors.roleTitle}>
        <input value={form.roleTitle} maxLength={200} onChange={(e) => set("roleTitle", e.target.value)} />
      </Field>
      <Field label="Job link" hint="Optional" error={fieldErrors.jobUrl} wide>
        <input type="url" placeholder="https://" value={form.jobUrl} onChange={(e) => set("jobUrl", e.target.value)} />
      </Field>
      <Field label="Company LinkedIn page" hint="Optional" error={fieldErrors.linkedinCompanyUrl} wide>
        <input
          type="url"
          placeholder="https://www.linkedin.com/company/"
          value={form.linkedinCompanyUrl}
          onChange={(e) => set("linkedinCompanyUrl", e.target.value)}
        />
      </Field>
      <Field label="Follow up on" hint="Optional" error={fieldErrors.nextFollowUpOn}>
        <input type="date" value={form.nextFollowUpOn} onChange={(e) => set("nextFollowUpOn", e.target.value)} />
      </Field>
      <Field label="Closing date" hint="Optional" error={fieldErrors.closesOn}>
        <input type="date" value={form.closesOn} onChange={(e) => set("closesOn", e.target.value)} />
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
      <Field label="Notes" hint="Optional" error={fieldErrors.notes} wide>
        <textarea rows={4} maxLength={5000} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>
      {showFit && (
        <fieldset className="form-wide fit-section">
          <legend className="details-subheading">Work authorization fit</legend>
          <FitChoice legend="Open to OPT or STEM OPT?" value={form.optFit} onChange={(answer) => set("optFit", answer)} />
          <FitChoice legend="Visa sponsorship?" value={form.sponsorship} onChange={(answer) => set("sponsorship", answer)} />
          <Field label="Fit notes" hint="Optional" error={fieldErrors.workAuthNote}>
            <textarea rows={2} maxLength={500} value={form.workAuthNote} onChange={(e) => set("workAuthNote", e.target.value)} />
          </Field>
        </fieldset>
      )}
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

function ChangeStatusForm({ application }: { application: ApplicationWithTimeline }) {
  const changeStatus = useChangeStatus();
  const updateEvent = useUpdateEvent(application.id);
  const [status, setStatus] = useState<ApplicationStatus>(application.currentStatus);
  // "Date of this change": for the current status, the day it was reached.
  const [day, setDay] = useState(() => defaultDayFor(application, application.currentStatus));
  const [note, setNote] = useState("");
  const initialReason = (status: ApplicationStatus) =>
    status === "closed" && application.currentStatus === "closed" ? (application.closedReason ?? "") : "";
  const [closeReason, setCloseReason] = useState<CloseReason | "">(initialReason(application.currentStatus));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // Save stays enabled; this only stops a double click sending twice.
  const saving = useRef(false);
  // Anything Save would send is unsaved.
  useReportUnsaved(planStatusSave(application, { status, day, note, closeReason }).length > 0);

  function chooseStatus(next: ApplicationStatus) {
    setStatus(next);
    setDay(defaultDayFor(application, next));
    setCloseReason(initialReason(next));
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    setFieldErrors({});
    setFormError(null);

    // The rules (new status, same-status date edit, note) live in
    // planStatusSave and are unit-tested. No steps: nothing changed, so
    // nothing is sent.
    const steps = planStatusSave(application, { status, day, note, closeReason });
    if (steps.length === 0) return;

    for (const step of steps) {
      const check =
        step.kind === "edit-event" ? updateEventSchema.safeParse(step.input) : updateStatusSchema.safeParse(step.input);
      if (!check.success) return setFieldErrors(toFieldErrors(check.error.issues));
    }

    saving.current = true;
    try {
      for (const step of steps) {
        if (step.kind === "edit-event") await updateEvent.mutateAsync({ eventId: step.eventId, input: step.input });
        else await changeStatus.mutateAsync({ id: application.id, input: step.input });
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "already_in_status") {
        // The API's safety net. The plan never sends this, but if another tab
        // changed the status meanwhile, the refetch shows the truth; no message.
      } else if (error instanceof ApiRequestError && error.fields.length > 0) {
        setFieldErrors(toFieldErrors(error.fields));
      } else {
        setFormError(error instanceof Error ? error.message : "Could not save.");
      }
    } finally {
      saving.current = false;
    }
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      <Field label="Move to" error={fieldErrors.status}>
        <select value={status} onChange={(e) => chooseStatus(e.target.value as ApplicationStatus)}>
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Date of this change" help="Today or earlier" error={fieldErrors.occurredAt}>
        <input type="date" required max={localDay()} value={day} onChange={(e) => setDay(e.target.value)} />
      </Field>
      {status === "closed" && (
        <Field label="Reason" hint="Optional" error={fieldErrors.closeReason} wide>
          <select value={closeReason} onChange={(e) => setCloseReason(e.target.value as CloseReason | "")}>
            <option value="">Not set</option>
            {CLOSE_REASONS.map((r) => (
              <option key={r} value={r}>
                {CLOSE_REASON_LABELS[r]}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Note" hint="Optional" error={fieldErrors.note} wide>
        <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="form-wide">
        <FormError message={formError} />
      </div>
      <div className="form-actions form-wide">
        <button type="submit" className="button-primary">
          Save
        </button>
      </div>
    </form>
  );
}
