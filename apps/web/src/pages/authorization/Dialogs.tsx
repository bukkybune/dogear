import { useEffect, useState, type SubmitEvent } from "react";
import {
  AUTHORIZATION_DATE_MAX,
  AUTHORIZATION_DATE_MIN,
  AUTHORIZATION_RULES,
  addDays,
  AUTHORIZATION_TYPES,
  countUnemployment,
  createJobSchema,
  createPeriodSchema,
  EMPLOYER_MAX,
  findBaseOpt,
  isCalendarDay,
  jobOutsidePeriodMessage,
  jobOverlapsPeriod,
  jobStartsBeforeOpt,
  periodLengthWarning,
  periodTooLong,
  periodTooLongMessage,
  PRIOR_UNEMPLOYMENT_DAYS_MAX,
  HOURS_PER_WEEK_MAX,
  HOURS_PER_WEEK_MIN,
  JOB_TITLE_MAX,
  PERIOD_NOTE_MAX,
  RULE_BASIS,
  RULES_CHECKED_ON,
  showStemTotal,
  SOURCES,
  suggestedEndDate,
  WATCH,
  updateJobSchema,
  updatePeriodSchema,
  type AuthorizationPeriodWithJobs,
  type AuthorizationType,
  type CalendarDay,
  type EmploymentRecord,
  type SourceKey,
} from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { Field, toFieldErrors } from "../../components/Field";
import { ApiRequestError } from "../../lib/api";
import {
  useCreateJob,
  useCreatePeriod,
  useDeleteAllAuthorization,
  useDeleteJob,
  useDeletePeriod,
  useUpdateJob,
  useUpdatePeriod,
} from "../../lib/authorization";
import { AVAILABLE_TYPES, deleteAllSummary, formatLegalDay, PRIOR_DAYS_LABEL, TYPE_LABELS } from "../../lib/authorization-view";
import { FormError } from "../FormError";
import { JobsStepDialog, showsJobsStep } from "./JobsStep";

type FieldErrors = Partial<Record<string, string>>;

// A failed save: field errors go next to their inputs; anything else (an
// overlap, a cap, a network error) shows as the form's message.
function describeError(error: unknown, fallback: string): { fields: FieldErrors; message: string | null } {
  if (error instanceof ApiRequestError && error.fields.length > 0) return { fields: toFieldErrors(error.fields), message: null };
  return { fields: {}, message: error instanceof Error ? error.message : fallback };
}

const STEM_TOTAL_HELP = ` It becomes ${AUTHORIZATION_RULES.stemOpt.aggregateLimitDays} in total once you add STEM OPT.`;

const LIMIT_TEXT: Record<AuthorizationType, { value: string; help: string }> = {
  opt: { value: `${AUTHORIZATION_RULES.opt.unemploymentLimitDays} days`, help: "Set from the type." },
  stem_opt: {
    value: `${AUTHORIZATION_RULES.stemOpt.aggregateLimitDays} days in total`,
    help: "Set from the type. Includes the days used on your OPT.",
  },
  cpt: { value: "No unemployment counter", help: "Set from the type." },
  other: { value: "No unemployment counter", help: "Set from the type." },
  pre_completion_opt: { value: "No unemployment counter", help: "Set from the type." },
};

// --- Period -----------------------------------------------------------------

// focus: "priorDays" opens the form on the STEM "days before" field.
// endBefore: adding the OPT a STEM period extends, from that STEM card: the
// end date starts as the day before this STEM start (and nothing else is
// guessed).
export type PeriodDialogState =
  | { mode: "add"; type: AuthorizationType; endBefore?: CalendarDay }
  | { mode: "edit"; period: AuthorizationPeriodWithJobs; focus?: "priorDays" };

const LENGTH_WARNING = {
  opt_over_12_months:
    "OPT usually lasts 12 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.",
  stem_over_24_months:
    "STEM OPT usually lasts 24 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.",
  pre_over_12_months: "Pre-completion OPT is part of your 12 months of OPT. Check your EAD card.",
} as const;

const END_FROM_STEM_HINT = "Your OPT usually ends the day before STEM OPT starts. Check your EAD card.";

export function PeriodDialog({
  state,
  onClose,
  periods,
  today,
}: {
  state: PeriodDialogState | null;
  onClose: () => void;
  periods: AuthorizationPeriodWithJobs[];
  today: string;
}) {
  // A newly saved OPT/STEM period that has started: step 2, "your jobs".
  const [saved, setSaved] = useState<AuthorizationPeriodWithJobs | null>(null);
  useEffect(() => {
    if (state === null) setSaved(null);
  }, [state]);

  return (
    <>
      <Dialog
        open={state !== null && saved === null}
        // Moving on to step 2 closes this dialog too; that is not a cancel.
        onClose={() => {
          if (!saved) onClose();
        }}
        title={state?.mode === "edit" ? "Edit period" : "Add a period"}
      >
        {state && (
          <PeriodForm
            state={state}
            periods={periods}
            today={today}
            onDone={onClose}
            onCreated={(period) => (showsJobsStep(period, today) ? setSaved(period) : onClose())}
          />
        )}
      </Dialog>
      {saved && <JobsStepDialog open={state !== null} period={saved} periods={periods} today={today} onClose={onClose} />}
    </>
  );
}

function PeriodForm({
  state,
  periods,
  today,
  onDone,
  onCreated,
}: {
  state: PeriodDialogState;
  periods: AuthorizationPeriodWithJobs[];
  today: string;
  onDone: () => void;
  // After a new period is saved (instead of onDone).
  onCreated: (period: AuthorizationPeriodWithJobs) => void;
}) {
  const editing = state.mode === "edit" ? state.period : null;
  const [type, setType] = useState<AuthorizationType>(editing?.type ?? (state.mode === "add" ? state.type : "opt"));
  const [startDate, setStartDate] = useState(editing?.startDate ?? "");
  // Adding the OPT a STEM period extends: no date is guessed, but a hint
  // says where its end usually falls.
  const addingOptForStem = state.mode === "add" && state.endBefore !== undefined;
  const [endDate, setEndDate] = useState(editing?.endDate ?? "");
  // True while the end date is our suggestion (start + 12 months - 1 day),
  // not something the user typed. Only then may a new start replace it.
  const [endSuggested, setEndSuggested] = useState(false);
  const [note, setNote] = useState(editing?.note ?? "");
  // STEM only: the days used before it, typed ("" = not known).
  const [priorDays, setPriorDays] = useState(editing?.priorUnemploymentDays?.toString() ?? "");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const create = useCreatePeriod();
  const update = useUpdatePeriod();
  const remove = useDeletePeriod();

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    // The typed days apply only to STEM OPT, and only when no OPT period is
    // paired (that one's days are used instead, so the number stays as is).
    const priorUnemploymentDays =
      type !== "stem_opt" || pairedOpt ? undefined : priorDays.trim() === "" ? null : Number(priorDays);
    // An edit never sends the type: to change it, the period is deleted and
    // a new one added (the type is shown as plain text when editing).
    const input = {
      ...(!editing && { type }),
      startDate,
      endDate: endDate || null,
      note: note.trim() || null,
      ...(priorUnemploymentDays !== undefined && { priorUnemploymentDays }),
    };
    // The firm length limit (the API checks too): longer than 18 months
    // (OPT) or 30 (STEM OPT) is refused; between, the form only warns.
    if (periodTooLong(type, startDate, endDate || null)) {
      setFormError(periodTooLongMessage(type));
      return;
    }
    const check = (editing ? updatePeriodSchema : createPeriodSchema).safeParse(input);
    if (!check.success) {
      setFieldErrors(toFieldErrors(check.error.issues));
      return;
    }
    try {
      if (editing) {
        await update.mutateAsync({ id: editing.id, input });
        onDone();
      } else {
        onCreated(await create.mutateAsync({ ...input, type }));
      }
    } catch (error) {
      const { fields, message } = describeError(error, "Could not save the period.");
      setFieldErrors(fields);
      setFormError(message);
    }
  }

  async function handleDelete() {
    if (!editing) return;
    try {
      await remove.mutateAsync(editing.id);
      onDone();
    } catch (error) {
      setFormError(describeError(error, "Could not delete the period.").message);
    }
  }

  const saving = create.isPending || update.isPending;
  const counted = type === "opt" || type === "stem_opt";

  // Prefill an empty end date (or replace our own earlier suggestion) when
  // the start date or type changes. Anything the user typed stays.
  function suggestEnd(nextType: AuthorizationType, nextStart: string) {
    if (endDate !== "" && !endSuggested) return; // never replace a typed date
    let suggestion = suggestedEndDate(nextType, nextStart);
    // An OPT ends no later than the day before a STEM period that overlaps
    // the suggested dates; if that day falls before the start, nothing is
    // suggested. (A STEM period that ended before this start is ignored.)
    if (suggestion !== null && nextType === "opt") {
      const until = suggestion;
      const stems = [
        ...periods.filter((p) => p.id !== editing?.id && p.type === "stem_opt"),
        ...(state.mode === "add" && state.endBefore ? [{ startDate: state.endBefore, endDate: null }] : []),
      ].filter((stem) => stem.startDate <= until && (stem.endDate === null || stem.endDate >= nextStart));
      const firstStem = stems.map((stem) => stem.startDate).sort()[0];
      if (firstStem !== undefined) {
        const dayBefore = addDays(firstStem, -1);
        suggestion = dayBefore >= nextStart ? dayBefore : null;
      }
    }
    setEndDate(suggestion ?? "");
    setEndSuggested(suggestion !== null);
  }

  const others = periods.filter((p) => p.id !== editing?.id);
  // The OPT period this STEM period would carry over from, if any (D-S10).
  const pairedOpt =
    type === "stem_opt" && isCalendarDay(startDate) ? findBaseOpt({ type, startDate, endDate: endDate || null }, others) : null;
  const pairedOptDays = pairedOpt ? countUnemployment({ ...pairedOpt, type: "opt" }, pairedOpt.jobs, today).used : null;
  const secondOpt = type === "opt" && others.some((p) => p.type === "opt");
  const typeHelp = "CPT and Other are coming soon.";
  const limitHelp =
    LIMIT_TEXT[type].help + (type === "opt" && showStemTotal(others, endDate || null, today) ? STEM_TOTAL_HELP : "");

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      {editing ? (
        <div className="form-wide auth-type-readonly-field">
          <span className="field-label">Type</span>
          <p className="auth-type-readonly">{TYPE_LABELS[editing.type]}</p>
          <span className="field-help">To change the type, delete this period and add a new one.</span>
        </div>
      ) : (
        <fieldset className="form-wide auth-segmented">
          <legend className="field-label">Type</legend>
          <div className="auth-segmented-options">
            {/* The four original types until the stage 3 type picker replaces this switch. */}
            {AUTHORIZATION_TYPES.filter((t) => t !== "pre_completion_opt").map((t) => {
              const available = AVAILABLE_TYPES.includes(t);
              return (
                <label key={t} className={type === t ? "auth-segment auth-segment--on" : "auth-segment"}>
                  <input
                    type="radio"
                    name="period-type"
                    value={t}
                    checked={type === t}
                    disabled={!available}
                    onChange={() => {
                      setType(t);
                      suggestEnd(t, startDate);
                    }}
                  />
                  {TYPE_LABELS[t]}
                  {!available && <span className="visually-hidden"> (coming soon)</span>}
                </label>
              );
            })}
          </div>
          <span className="field-help">{typeHelp}</span>
          {secondOpt && <span className="field-help">OPT is normally one period per degree level.</span>}
          {fieldErrors.type && <span className="field-error">{fieldErrors.type}</span>}
        </fieldset>
      )}

      <Field label="Start date" help={counted ? "Use the start date on your EAD card." : undefined} error={fieldErrors.startDate}>
        <input
          type="date"
          required
          min={AUTHORIZATION_DATE_MIN}
          max={AUTHORIZATION_DATE_MAX}
          value={startDate}
          onChange={(e) => {
            setStartDate(e.target.value);
            suggestEnd(type, e.target.value);
          }}
        />
      </Field>
      <Field
        label="End date"
        hint="If known"
        warning={(() => {
          const warning = periodLengthWarning(type, startDate, endDate || null);
          return warning ? LENGTH_WARNING[warning] : undefined;
        })()}
        help={endSuggested && endDate ? "Check your EAD card. It can be shorter." : undefined}
        error={fieldErrors.endDate}
      >
        <input
          type="date"
          min={startDate || AUTHORIZATION_DATE_MIN}
          max={AUTHORIZATION_DATE_MAX}
          value={endDate}
          onChange={(e) => {
            setEndDate(e.target.value);
            setEndSuggested(false);
          }}
        />
      </Field>

      {addingOptForStem && <p className="form-wide field-help">{END_FROM_STEM_HINT}</p>}

      <Field label="Unemployment limit" help={limitHelp} wide>
        <input readOnly className="auth-readonly" value={LIMIT_TEXT[type].value} />
      </Field>

      {type === "stem_opt" &&
        (pairedOpt ? (
          <p className="form-wide auth-small">Dogear uses your OPT period's days ({pairedOptDays}).</p>
        ) : (
          <Field label={PRIOR_DAYS_LABEL} hint="If known" help="Ask your DSO. They can see it in SEVIS." error={fieldErrors.priorUnemploymentDays} wide>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={PRIOR_UNEMPLOYMENT_DAYS_MAX}
              step={1}
              value={priorDays}
              data-autofocus={state.mode === "edit" && state.focus === "priorDays" ? "" : undefined}
              onChange={(e) => setPriorDays(e.target.value)}
            />
          </Field>
        ))}

      <Field label="Note" hint="Optional" error={fieldErrors.note} wide>
        <textarea rows={3} maxLength={PERIOD_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>

      <div className="form-wide">
        <FormError message={formError} />
      </div>

      <div className="form-actions form-wide">
        {editing && !confirmingDelete && (
          <button type="button" className="button-danger auth-delete" onClick={() => setConfirmingDelete(true)}>
            Delete period
          </button>
        )}
        <button type="button" className="button-secondary" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={saving}>
          {saving ? "Saving…" : "Save period"}
        </button>
      </div>

      {editing && confirmingDelete && (
        <div className="confirm-inline form-wide" role="group" aria-label="Confirm deletion">
          <span>
            Delete this period
            {editing.jobs.length > 0 && ` and its ${editing.jobs.length === 1 ? "job" : `${editing.jobs.length} jobs`}`}? This cannot be
            undone.
          </span>
          <button type="button" className="button-danger button-small" onClick={handleDelete} disabled={remove.isPending}>
            Delete
          </button>
          <button type="button" className="button-secondary button-small" onClick={() => setConfirmingDelete(false)}>
            Keep it
          </button>
        </div>
      )}
    </form>
  );
}

// --- Job --------------------------------------------------------------------

export type JobDialogState = { period: AuthorizationPeriodWithJobs; job?: EmploymentRecord };

export const JOB_HELP =
  "Employment of at least 20 hours a week in your field stops the day count. On STEM OPT, that is 20 hours with each employer, and unpaid work may not count. Ask your DSO.";

export function JobDialog({ state, onClose }: { state: JobDialogState | null; onClose: () => void }) {
  return (
    <Dialog open={state !== null} onClose={onClose} title={state?.job ? "Edit job" : "Add a job"}>
      {state && <JobForm state={state} onDone={onClose} />}
    </Dialog>
  );
}

export function JobForm({
  state,
  onDone,
  onCancel = onDone,
  extraHelp,
}: {
  state: JobDialogState;
  onDone: () => void;
  onCancel?: () => void;
  // An extra line under the usual help (the jobs step's period hint).
  extraHelp?: string;
}) {
  const { period, job } = state;
  const [employer, setEmployer] = useState(job?.employer ?? "");
  const [jobTitle, setJobTitle] = useState(job?.jobTitle ?? "");
  const [startDate, setStartDate] = useState(job?.startDate ?? "");
  const [endDate, setEndDate] = useState(job?.endDate ?? "");
  // "I still work here" starts unticked for a new job: an empty end date
  // must be a deliberate choice.
  const [stillThere, setStillThere] = useState(job ? job.endDate === null : false);
  const [hours, setHours] = useState(job ? String(job.hoursPerWeek) : "");
  const [paid, setPaid] = useState<"paid" | "unpaid">(job && !job.paid ? "unpaid" : "paid");
  // Ticked for a new job; a saved job keeps its stored value.
  const [related, setRelated] = useState(job?.relatedToField ?? true);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const create = useCreateJob();
  const update = useUpdateJob();
  const remove = useDeleteJob();

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    // An empty end date only means "still working there" when the box says so.
    if (!stillThere && !endDate) {
      setFieldErrors({ endDate: "Enter an end date, or tick I still work here." });
      return;
    }
    // A job must share at least one day with its period (the API checks too).
    if (isCalendarDay(startDate) && !jobOverlapsPeriod({ startDate, endDate: stillThere ? null : endDate }, period)) {
      setFormError(jobOutsidePeriodMessage(period));
      return;
    }
    const input = {
      employer,
      jobTitle: jobTitle.trim() || null,
      startDate,
      endDate: stillThere ? null : endDate,
      hoursPerWeek: hours === "" ? Number.NaN : Number(hours),
      paid: paid === "paid",
      relatedToField: related,
    };
    const check = (job ? updateJobSchema : createJobSchema).safeParse(input);
    if (!check.success) {
      setFieldErrors(toFieldErrors(check.error.issues));
      return;
    }
    try {
      if (job) await update.mutateAsync({ periodId: period.id, jobId: job.id, input });
      else await create.mutateAsync({ periodId: period.id, input });
      onDone();
    } catch (error) {
      const { fields, message } = describeError(error, "Could not save the job.");
      setFieldErrors(fields);
      setFormError(message);
    }
  }

  async function handleDelete() {
    if (!job) return;
    try {
      await remove.mutateAsync({ periodId: period.id, jobId: job.id });
      onDone();
    } catch (error) {
      setFormError(describeError(error, "Could not delete the job.").message);
    }
  }

  const saving = create.isPending || update.isPending;
  // OPT only: a job that starts before the OPT start date (a soft warning).
  const startsBeforeOpt =
    isCalendarDay(startDate) &&
    jobStartsBeforeOpt({ startDate, endDate: stillThere || !isCalendarDay(endDate) ? null : endDate }, period);

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      <Field label="Employer" error={fieldErrors.employer}>
        <input required maxLength={EMPLOYER_MAX} placeholder="Company" value={employer} onChange={(e) => setEmployer(e.target.value)} />
      </Field>
      <Field label="Job title" hint="Optional" error={fieldErrors.jobTitle}>
        <input maxLength={JOB_TITLE_MAX} placeholder="Role" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
      </Field>
      <Field label="Start date" error={fieldErrors.startDate}>
        <input
          type="date"
          required
          min={AUTHORIZATION_DATE_MIN}
          max={AUTHORIZATION_DATE_MAX}
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
        />
      </Field>
      <Field label="End date" error={fieldErrors.endDate}>
        <input
          type="date"
          disabled={stillThere}
          min={startDate || AUTHORIZATION_DATE_MIN}
          max={AUTHORIZATION_DATE_MAX}
          value={stillThere ? "" : endDate}
          onChange={(e) => setEndDate(e.target.value)}
        />
      </Field>
      {startsBeforeOpt && (
        <p className="form-wide field-warning" role="note">
          This job starts before your OPT start date ({formatLegalDay(period.startDate)}). You can't work on OPT before the
          start date on your EAD card. If this is a typo, fix it. Dogear counts only the days inside the period.
        </p>
      )}
      <label className="form-wide auth-check">
        <input
          type="checkbox"
          checked={stillThere}
          onChange={(e) => {
            setStillThere(e.target.checked);
            if (e.target.checked) {
              setEndDate("");
              // The end date is no longer needed, so its error no longer applies.
              setFieldErrors(({ endDate: _resolved, ...rest }) => rest);
            }
          }}
        />
        I still work here
      </label>
      <Field label="Hours a week" error={fieldErrors.hoursPerWeek}>
        <input
          type="number"
          inputMode="numeric"
          required
          min={HOURS_PER_WEEK_MIN}
          max={HOURS_PER_WEEK_MAX}
          step={1}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
        />
      </Field>
      <Field label="Pay" error={fieldErrors.paid}>
        <select value={paid} onChange={(e) => setPaid(e.target.value as "paid" | "unpaid")}>
          <option value="paid">Paid</option>
          <option value="unpaid">Unpaid</option>
        </select>
      </Field>
      <label className="form-wide auth-check">
        <input type="checkbox" checked={related} onChange={(e) => setRelated(e.target.checked)} />
        Related to my field of study
      </label>
      {!related && (
        <p className="form-wide field-warning" role="note">
          This job won't stop the count. Only work related to your field of study does. Ask your DSO if you're not sure.
        </p>
      )}
      <p className="form-wide field-help">{JOB_HELP}</p>
      {extraHelp && <p className="form-wide field-help">{extraHelp}</p>}

      <div className="form-wide">
        <FormError message={formError} />
      </div>

      <div className="form-actions form-wide">
        {job && !confirmingDelete && (
          <button type="button" className="button-danger auth-delete" onClick={() => setConfirmingDelete(true)}>
            Delete job
          </button>
        )}
        <button type="button" className="button-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={saving}>
          {saving ? "Saving…" : "Save job"}
        </button>
      </div>

      {job && confirmingDelete && (
        <div className="confirm-inline form-wide" role="group" aria-label="Confirm deletion">
          <span>Delete this job? This cannot be undone.</span>
          <button type="button" className="button-danger button-small" onClick={handleDelete} disabled={remove.isPending}>
            Delete
          </button>
          <button type="button" className="button-secondary button-small" onClick={() => setConfirmingDelete(false)}>
            Keep it
          </button>
        </div>
      )}
    </form>
  );
}

// --- Delete all -------------------------------------------------------------

export function DeleteAllDialog({
  open,
  onClose,
  onDeleted,
  periods,
  hasSetup,
}: {
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
  periods: AuthorizationPeriodWithJobs[];
  hasSetup: boolean;
}) {
  const remove = useDeleteAllAuthorization();
  const [error, setError] = useState<string | null>(null);
  const jobs = periods.reduce((n, p) => n + p.jobs.length, 0);

  async function handleDelete() {
    setError(null);
    try {
      await remove.mutateAsync(undefined);
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the data.");
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Delete all work authorization data?">
      <p>
        This removes {deleteAllSummary(periods.length, jobs, hasSetup)} from Dogear. It cannot be undone.
      </p>
      <FormError message={error} />
      <div className="form-actions">
        <button type="button" className="button-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button-danger" onClick={handleDelete} disabled={remove.isPending}>
          {remove.isPending ? "Deleting…" : "Delete all"}
        </button>
      </div>
    </Dialog>
  );
}

// --- What counts (rules with their sources) ---------------------------------

const STATUS_NOTE = {
  confirmed: null,
  partly_confirmed: "Partly confirmed by official sources.",
  not_confirmed: "Not confirmed by an official source. Ask your DSO.",
  app_choice: "Dogear's own choice, to stay on the safe side.",
} as const;

const RULE_TEXT: { key: keyof typeof RULE_BASIS; text: string }[] = [
  { key: "optLimit", text: `OPT allows up to ${AUTHORIZATION_RULES.opt.unemploymentLimitDays} days of unemployment.` },
  { key: "stemLimit", text: `With STEM OPT, the total is ${AUTHORIZATION_RULES.stemOpt.aggregateLimitDays} days, including the days used on OPT.` },
  { key: "startDateIsDayOne", text: "Counting starts on the start date on your EAD card." },
  { key: "weekendsCount", text: "Every calendar day counts, weekends included." },
  { key: "todayCounts", text: "Dogear counts today too." },
  { key: "daysAbroadCount", text: "Days outside the U.S. count unless you are employed (including authorized leave or travel for the job)." },
  { key: "optMinHours", text: "A job stops the count when it is at least 20 hours a week and related to your field of study." },
  { key: "optTwelveMonthsPerLevel", text: "OPT is up to 12 months per degree level. Moving to a higher degree level allows another 12." },
  {
    key: "optShorterThan12Months",
    text: "OPT can be shorter than 12 months, for example when you used pre-completion OPT at the same level. Check your EAD card.",
  },
  { key: "noWorkBeforeEad", text: "You cannot start working before the start date on your EAD card." },
  { key: "preCompletionNoCounter", text: "Pre-completion OPT and CPT have no unemployment counter." },
  { key: "optCombineJobs", text: "On OPT, related jobs can add up to 20 hours." },
  { key: "stemMinHoursPerEmployer", text: "On STEM OPT, each employer must give at least 20 hours a week." },
  { key: "optUnpaidCounts", text: "On OPT, unpaid or volunteer work in your field can count." },
  { key: "stemUnpaidDoesNotCount", text: "On STEM OPT, Dogear does not count unpaid work." },
  { key: "capGapInsideLimit", text: "Cap-gap days count like any other day: extend your OPT or STEM OPT end date to include them." },
  {
    key: "capGapExtension",
    text: "With a pending H-1B, cap-gap can extend OPT or STEM OPT until April 1 of the following year. SEVIS prints a comment on page 2 of your I-20.",
  },
  { key: "employerDataDecides", text: "SEVIS counts from the employer information reported for you, so report every job." },
];

export function RulesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="What counts toward unemployment days" subtitle="An estimate. Confirm with your DSO.">
      <ul className="auth-rules">
        {RULE_TEXT.map(({ key, text }) => {
          const basis = RULE_BASIS[key];
          const note = STATUS_NOTE[basis.status];
          return (
            <li key={key}>
              <p>{text}</p>
              {note && <p className="auth-small auth-note">{note}</p>}
              {basis.sources.length > 0 && (
                <p className="auth-small">
                  Source:{" "}
                  {basis.sources.map((s: SourceKey, i: number) => (
                    <span key={s}>
                      {i > 0 && ", "}
                      <a href={SOURCES[s].url} target="_blank" rel="noopener noreferrer">
                        {SOURCES[s].title}
                      </a>
                    </span>
                  ))}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="auth-small">Rules last checked on {formatLegalDay(RULES_CHECKED_ON)}.</p>

      <h3 className="auth-watch-title">Pending changes we are watching</h3>
      <p className="auth-small">Not used in any count. Each says who reports it.</p>
      <ul className="auth-rules auth-watch">
        {WATCH.map((item) => (
          <li key={item.key}>
            <p>
              <strong>{item.title}</strong>
            </p>
            <p>{item.status}</p>
            <p className="auth-small auth-note">{item.reportedBy}</p>
            <p className="auth-small">{item.wouldChange}</p>
            <p className="auth-small">
              {item.officialSources.map((key, i) => (
                <span key={key}>
                  {i > 0 && ", "}
                  <a href={SOURCES[key].url} target="_blank" rel="noopener noreferrer">
                    {SOURCES[key].title}
                  </a>
                </span>
              ))}
            </p>
            {item.otherSources.length > 0 && (
              <p className="auth-small">
                Law firm and university reports:{" "}
                {item.otherSources.map((source, i) => (
                  <span key={source.url}>
                    {i > 0 && ", "}
                    <a href={source.url} target="_blank" rel="noopener noreferrer">
                      {source.title}
                    </a>
                  </span>
                ))}
              </p>
            )}
            <p className="auth-small">Checked {formatLegalDay(item.checkedOn)}.</p>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
