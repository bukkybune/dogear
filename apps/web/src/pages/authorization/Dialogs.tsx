import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import {
  AUTHORIZATION_DATE_MAX,
  AUTHORIZATION_DATE_MIN,
  AUTHORIZATION_RULES,
  addDays,
  alsoCountedOn,
  countingJobs,
  typeInSentence,
  countUnemployment,
  createJobSchema,
  createPeriodSchema,
  EMPLOYER_MAX,
  findBaseOpt,
  hasCounter,
  formatMonths,
  optEndTooLong,
  optMonthsLeft,
  suggestedOptEndAfterPre,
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
  type OptMonthsLeft,
  type SourceKey,
  type UpdatePeriodInput,
  type WorkSchedule,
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
import { deleteAllSummary, formatLegalDay, formatRange, PRIOR_DAYS_LABEL, TYPE_LABELS } from "../../lib/authorization-view";
import { FormError } from "../FormError";
import { JobsStepDialog, showsJobsStep } from "./JobsStep";
import { TypePill } from "./parts";
import { ALL_OPT_MONTHS_USED, OLD_JOBS_NOTE } from "./PeriodCards";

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
  // No type: start with "What are you adding?" (step 1). A tile or a card
  // link passes the type and skips it.
  | { mode: "add"; type?: AuthorizationType; endBefore?: CalendarDay }
  | { mode: "edit"; period: AuthorizationPeriodWithJobs; focus?: "priorDays" };

const LENGTH_WARNING = {
  opt_over_12_months:
    "OPT usually lasts 12 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.",
  stem_over_24_months:
    "STEM OPT usually lasts 24 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.",
  pre_over_12_months: "Pre-completion OPT is part of your 12 months of OPT. Check your EAD card.",
} as const;

const END_FROM_STEM_HINT = "Your OPT usually ends the day before STEM OPT starts. Check your EAD card.";
const CPT_DSO_NOTE = "Your DSO must authorize CPT before you start. You cannot start before the start date on your I-20.";
// docs/mockups/Add OPT · months left after pre-completion OPT. Numbers are
// computed (one decimal, ".0" dropped); never blocking.
const monthsText = (tenths: number) => `${formatMonths(tenths)} ${tenths === 10 ? "month" : "months"}`;
const optAfterPreHint = (left: OptMonthsLeft) =>
  `You had pre-completion OPT (about ${monthsText(left.usedTenths)}). If it was at the same degree level, you have about ${monthsText(left.leftTenths)} of OPT left. Check your EAD card.`;
const optTooLongWarning = (left: OptMonthsLeft) =>
  `This OPT is longer than the ${monthsText(left.leftTenths)} you may have left. If your pre-completion OPT was at a different degree level, or your end date is for cap-gap, keep your dates. Check your EAD card.`;
const SCHEDULE_HELP: Partial<Record<AuthorizationType, string>> = {
  cpt: "Full-time is more than 20 hours a week. Your I-20 says which.",
  pre_completion_opt: "Part-time while school is in session.",
};
const SCHEDULE_LABELS: Record<WorkSchedule, string> = { full_time: "Full-time", part_time: "Part-time" };

// Step 1 (docs/mockups/Add period · type picker options, option B).
const PICKER: { value: AuthorizationType; line: string }[] = [
  { value: "opt", line: "After you graduate. Has the 90-day unemployment counter." },
  { value: "pre_completion_opt", line: "OPT before you graduate. No counter." },
  { value: "stem_opt", line: "The 24-month extension. 150 days in total." },
  { value: "cpt", line: "Training your DSO put on your I-20. No counter." },
  { value: "other", line: "A pending application, or anything else." },
];

function TypePicker({
  choice,
  onChoose,
  onCancel,
  onContinue,
}: {
  choice: AuthorizationType | null;
  onChoose: (type: AuthorizationType) => void;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const id = useId();
  const listRef = useRef<HTMLFieldSetElement>(null);
  // Back from the form ("Change type"): focus the type already chosen. On the
  // dialog's first opening the Dialog focuses the first option itself.
  useEffect(() => {
    if (choice !== null) listRef.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
    // Only on mount.
  }, []);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (choice) onContinue();
      }}
    >
      <fieldset ref={listRef} className="setup-options">
        <legend className="visually-hidden">What are you adding?</legend>
        {PICKER.map((option) => (
          <label key={option.value} className={choice === option.value ? "setup-option setup-option--on" : "setup-option"}>
            <input
              type="radio"
              name="period-kind"
              value={option.value}
              checked={choice === option.value}
              aria-labelledby={`${id}-${option.value}-name`}
              aria-describedby={`${id}-${option.value}-line`}
              onChange={() => onChoose(option.value)}
            />
            <span className="setup-option-text">
              <span id={`${id}-${option.value}-name`} className="setup-option-label">
                {TYPE_LABELS[option.value]}
              </span>
              <span id={`${id}-${option.value}-line`} className="auth-small">
                {option.line}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="form-actions">
        <button type="button" className="button-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="button-primary" disabled={!choice}>
          Continue
        </button>
      </div>
    </form>
  );
}

export function PeriodDialog({
  state,
  onClose,
  periods,
  today,
  onEditJob,
}: {
  state: PeriodDialogState | null;
  onClose: () => void;
  periods: AuthorizationPeriodWithJobs[];
  today: string;
  // An old job on a CPT or Other period (listed in its Edit dialog).
  onEditJob?: (period: AuthorizationPeriodWithJobs, job: EmploymentRecord) => void;
}) {
  // A newly saved OPT/STEM period that has started: step 2, "your jobs".
  const [saved, setSaved] = useState<AuthorizationPeriodWithJobs | null>(null);
  // Option B: "pick" (What are you adding?) or "form". The form stays
  // mounted (hidden) while the picker shows, so "Change type" keeps
  // everything already typed.
  const [openedFor, setOpenedFor] = useState<PeriodDialogState | null>(null);
  const [step, setStep] = useState<"pick" | "form">("form");
  const [type, setType] = useState<AuthorizationType | null>(null);
  const [choice, setChoice] = useState<AuthorizationType | null>(null);
  if (state !== openedFor) {
    // A new opening (or closing): start fresh from what the caller asked for.
    setOpenedFor(state);
    const initial = state === null ? null : state.mode === "edit" ? state.period.type : (state.type ?? null);
    setType(initial);
    setChoice(initial);
    setStep(initial === null ? "pick" : "form");
    if (state === null) setSaved(null);
  }

  const title = step === "pick" ? "What are you adding?" : state?.mode === "edit" ? "Edit period" : "Add a period";
  return (
    <>
      <Dialog
        open={state !== null && saved === null}
        // Moving on to step 2 closes this dialog too; that is not a cancel.
        onClose={() => {
          if (!saved) onClose();
        }}
        title={title}
      >
        {state && step === "pick" && (
          <TypePicker
            choice={choice}
            onChoose={setChoice}
            onCancel={onClose}
            onContinue={() => {
              setType(choice);
              setStep("form");
            }}
          />
        )}
        {state && type !== null && (
          <div hidden={step === "pick"}>
            <PeriodForm
              state={state}
              type={type}
              visible={step === "form"}
              periods={periods}
              today={today}
              onChangeType={
                state.mode === "add"
                  ? () => {
                      setChoice(type);
                      setStep("pick");
                    }
                  : undefined
              }
              onDone={onClose}
              onEditJob={onEditJob}
              onCreated={(period) => (showsJobsStep(period, today) ? setSaved(period) : onClose())}
            />
          </div>
        )}
      </Dialog>
      {saved && <JobsStepDialog open={state !== null} period={saved} periods={periods} today={today} onClose={onClose} />}
    </>
  );
}

function PeriodForm({
  state,
  type,
  visible,
  periods,
  today,
  onChangeType,
  onDone,
  onCreated,
  onEditJob,
}: {
  onEditJob?: (period: AuthorizationPeriodWithJobs, job: EmploymentRecord) => void;
  state: PeriodDialogState;
  // Chosen in step 1 (or the period's own type when editing).
  type: AuthorizationType;
  visible: boolean;
  periods: AuthorizationPeriodWithJobs[];
  today: string;
  // Back to step 1, keeping what was typed (adding only).
  onChangeType?: () => void;
  onDone: () => void;
  // After a new period is saved (instead of onDone).
  onCreated: (period: AuthorizationPeriodWithJobs) => void;
}) {
  const editing = state.mode === "edit" ? state.period : null;
  const formRef = useRef<HTMLFormElement>(null);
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
  // CPT: the employer; CPT and pre-completion OPT: full-time or part-time.
  // Kept across "Change type" like everything else.
  const [employer, setEmployer] = useState(editing?.employer ?? "");
  const [schedule, setSchedule] = useState<WorkSchedule | null>(editing?.workSchedule ?? null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const create = useCreatePeriod();
  const update = useUpdatePeriod();
  const remove = useDeletePeriod();

  // A new type from step 1: suggest an end date for it if none was typed,
  // and drop errors that belonged to the other type's fields.
  const firstType = useRef(type);
  useEffect(() => {
    if (type === firstType.current) return;
    firstType.current = type;
    setFieldErrors({});
    setFormError(null);
    suggestEnd(type, startDate);
    // Only when the type changes.
  }, [type]);

  // Shown after step 1 (the first time, or again after "Change type"):
  // focus the first field, as on opening. Reached from the picker, the form
  // is new but the picker that had focus is gone, so its first showing
  // counts as "shown again" too.
  const cameFromPicker = state.mode === "add" && state.type === undefined;
  const wasVisible = useRef(cameFromPicker ? false : visible);
  useEffect(() => {
    if (visible && !wasVisible.current) formRef.current?.querySelector<HTMLElement>("input:not([readonly]), textarea")?.focus();
    wasVisible.current = visible;
  }, [visible]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    // The typed days apply only to STEM OPT, and only when no OPT period is
    // paired (that one's days are used instead, so the number stays as is).
    const priorUnemploymentDays =
      type !== "stem_opt" || pairedOpt ? undefined : priorDays.trim() === "" ? null : Number(priorDays);
    const takesEmployer = type === "cpt";
    const takesSchedule = type === "cpt" || type === "pre_completion_opt";
    // An edit never sends the type: to change it, the period is deleted and
    // a new one added (the type is shown as plain text when editing). An edit
    // of a CPT row saved before stage 3 sends only what is filled in, so its
    // missing employer, schedule or end date never block a note change.
    const input = {
      ...(!editing && { type }),
      startDate,
      ...(editing && takesEmployer && endDate === "" ? {} : { endDate: endDate || null }),
      note: note.trim() || null,
      ...(priorUnemploymentDays !== undefined && { priorUnemploymentDays }),
      ...(takesEmployer && (!editing || employer.trim() !== "") && { employer: employer.trim() === "" ? null : employer.trim() }),
      ...(takesSchedule && (!editing || schedule !== null) && { workSchedule: schedule }),
    };
    // An edit may leave a CPT row saved before stage 3 without an employer or
    // end date, but never clear one that was set (the API refuses it; say so
    // here, instead of quietly keeping the old value).
    if (editing && takesEmployer) {
      const cleared: FieldErrors = {};
      if (editing.employer !== null && employer.trim() === "") cleared.employer = "Enter the employer.";
      if (editing.endDate !== null && endDate === "") cleared.endDate = "Enter the end date.";
      if (Object.keys(cleared).length > 0) {
        setFieldErrors(cleared);
        return;
      }
    }
    // The firm length limit (the API checks too): longer than 24 months
    // (OPT, pre-completion OPT) or 36 (STEM OPT) is refused; between, the
    // form only warns.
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
        // An edit sends only the keys the edit schema accepts (no null
        // employer or schedule), and that schema just passed.
        await update.mutateAsync({ id: editing.id, input: input as UpdatePeriodInput });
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
    // After pre-completion OPT, an OPT is suggested only the days left (none
    // at 0). Computed here, not from the render's value, so a type change
    // from step 1 uses it too.
    const left =
      nextType === "opt" && isCalendarDay(nextStart) ? optMonthsLeft(periods.filter((p) => p.id !== editing?.id), today, nextStart) : null;
    if (suggestion !== null && left !== null) {
      const capped = suggestedOptEndAfterPre(nextStart, left.daysLeft);
      suggestion = capped === null ? null : capped < suggestion ? capped : suggestion;
    }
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
  const pairedOptDays = pairedOpt ? countUnemployment({ ...pairedOpt, type: "opt" }, countingJobs(pairedOpt, periods), today).used : null;
  const secondOpt = type === "opt" && others.some((p) => p.type === "opt");
  // Months of OPT left after pre-completion OPT (null without it, or not OPT).
  // Only pre-completion periods that end before this OPT starts (decided 2026-12-22).
  const monthsLeft = type === "opt" ? optMonthsLeft(others, today, isCalendarDay(startDate) ? startDate : undefined) : null;
  const tooLong = monthsLeft !== null && (monthsLeft.daysLeft === 0 || (isCalendarDay(startDate) && optEndTooLong(startDate, endDate || null, monthsLeft.daysLeft)));
  const limitHelp =
    // "It becomes 150 ... once you add STEM OPT": only while there is no STEM period yet.
    LIMIT_TEXT[type].help +
    (type === "opt" && !others.some((p) => p.type === "stem_opt") && showStemTotal(others, endDate || null, today) ? STEM_TOTAL_HELP : "");
  const startHelp = type === "cpt" ? "Use the start date on your I-20." : counted || type === "pre_completion_opt" ? "Use the start date on your EAD card." : undefined;
  const endHelp =
    type === "cpt"
      ? "Use the end date on your I-20."
      : monthsLeft && endSuggested && endDate
        ? "Suggested from the months left. Change it if your EAD card says otherwise."
        : (endSuggested || monthsLeft) && endDate
          ? "Check your EAD card. It can be shorter."
          : undefined;
  const scheduleHelp = SCHEDULE_HELP[type];

  return (
    <form ref={formRef} className="form-grid" onSubmit={handleSubmit} noValidate>
      {editing ? (
        <div className="form-wide auth-type-readonly-field">
          <span className="field-label">Type</span>
          <p className="auth-type-readonly">{TYPE_LABELS[editing.type]}</p>
          <span className="field-help">To change the type, delete this period and add a new one.</span>
        </div>
      ) : (
        <div className="form-wide auth-type-picked">
          <TypePill type={type} />
          {onChangeType && (
            <button type="button" className="link-button" onClick={onChangeType}>
              Change type
            </button>
          )}
          {secondOpt && <span className="field-help auth-type-picked-help">OPT is normally one period per degree level.</span>}
        </div>
      )}

      {type === "cpt" && (
        <Field label="Employer" error={fieldErrors.employer} wide>
          <input type="text" placeholder="Company" maxLength={EMPLOYER_MAX} value={employer} onChange={(e) => setEmployer(e.target.value)} />
        </Field>
      )}

      <Field label="Start date" help={startHelp} error={fieldErrors.startDate}>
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
        hint={type === "cpt" ? undefined : "If known"}
        warning={(() => {
          const warning = periodLengthWarning(type, startDate, endDate || null);
          return warning ? LENGTH_WARNING[warning] : undefined;
        })()}
        help={endHelp}
        error={fieldErrors.endDate}
      >
        <input
          type="date"
          required={type === "cpt"}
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

      {scheduleHelp && (
        <fieldset className={`form-wide auth-segmented auth-segmented--two${fieldErrors.workSchedule ? " field-invalid" : ""}`}>
          <legend className="field-label">Full-time or part-time</legend>
          <div className="auth-segmented-options">
            {(["full_time", "part_time"] as const).map((value) => (
              <label key={value} className={schedule === value ? "auth-segment auth-segment--on" : "auth-segment"}>
                <input type="radio" name="work-schedule" value={value} checked={schedule === value} onChange={() => setSchedule(value)} />
                {SCHEDULE_LABELS[value]}
              </label>
            ))}
          </div>
          {fieldErrors.workSchedule ? <span className="field-error">{fieldErrors.workSchedule}</span> : <span className="field-help">{scheduleHelp}</span>}
        </fieldset>
      )}

      <Field label="Unemployment limit" help={limitHelp} wide>
        <input readOnly className="auth-readonly" value={LIMIT_TEXT[type].value} />
      </Field>

      {type === "cpt" && <p className="form-wide setup-note">{CPT_DSO_NOTE}</p>}
      {monthsLeft &&
        (monthsLeft.daysLeft === 0 ? (
          // All 12 months used: one message (never blocking; a typed date stays).
          <p className="form-wide setup-note">{ALL_OPT_MONTHS_USED}</p>
        ) : (
          <>
            <p className="form-wide setup-note">{optAfterPreHint(monthsLeft)}</p>
            {tooLong && <p className="form-wide setup-note">{optTooLongWarning(monthsLeft)}</p>}
          </>
        ))}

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

      {/* Jobs saved on a CPT or Other period before jobs were limited to OPT
          and STEM OPT: kept, never counted; Edit opens each (it can delete). */}
      {editing && !hasCounter(editing.type) && editing.jobs.length > 0 && (
        <section className="form-wide auth-old-jobs" aria-label="Jobs">
          <h3>Jobs</h3>
          <p className="auth-small auth-note">{OLD_JOBS_NOTE}</p>
          <ul className="auth-list auth-jobs">
            {editing.jobs.map((job) => (
              <li key={job.id} className="auth-job">
                <p>
                  <strong>{job.employer}</strong>
                </p>
                <p className="auth-small">
                  {formatRange(job.startDate, job.endDate, "present")} · {job.hoursPerWeek} hours a week
                </p>
                {onEditJob && (
                  <button type="button" className="link-button auth-job-edit" onClick={() => onEditJob(editing, job)}>
                    Edit<span className="visually-hidden"> {job.employer}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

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

export function JobDialog({
  state,
  onClose,
  periods = [],
}: {
  state: JobDialogState | null;
  onClose: () => void;
  periods?: AuthorizationPeriodWithJobs[];
}) {
  return (
    <Dialog open={state !== null} onClose={onClose} title={state?.job ? "Edit job" : "Add a job"}>
      {state && <JobForm state={state} periods={periods} onDone={onClose} />}
    </Dialog>
  );
}

export function JobForm({
  state,
  onDone,
  onCancel = onDone,
  extraHelp,
  periods = [],
}: {
  // Every period, for "Counted on your OPT period too." (shared jobs).
  periods?: AuthorizationPeriodWithJobs[];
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

  // Starts before this period, and another OPT/STEM period covers those days:
  // that period counts them too (shared jobs).
  const countedElsewhere = isCalendarDay(startDate)
    ? alsoCountedOn({ startDate, endDate: stillThere || !isCalendarDay(endDate) ? null : endDate }, period, periods)
    : null;

  return (
    <form className="form-grid" onSubmit={handleSubmit} noValidate>
      <Field label="Employer" error={fieldErrors.employer}>
        <input required maxLength={EMPLOYER_MAX} placeholder="Company" value={employer} onChange={(e) => setEmployer(e.target.value)} />
      </Field>
      <Field label="Job title" hint="Optional" error={fieldErrors.jobTitle}>
        <input maxLength={JOB_TITLE_MAX} placeholder="Role" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
      </Field>
      <Field
        label="Start date"
        help={countedElsewhere ? `Counted on your ${typeInSentence(countedElsewhere.type)} period too.` : undefined}
        error={fieldErrors.startDate}
      >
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
  // Stage 3: CPT and pre-completion OPT (the D13 wording).
  { key: "cptDsoBeforeStart", text: "Your DSO must authorize CPT before you start. You cannot start before the CPT start date on your I-20." },
  { key: "cptOnI20", text: "CPT shows on your I-20 with the employer, the dates, and whether it is full-time or part-time." },
  { key: "cptFullTimeDefinition", text: "Full-time CPT is more than 20 hours a week. Part-time is 20 hours or less." },
  { key: "cptFullTimeYearEndsOpt", text: "One year or more of full-time CPT ends your eligibility for OPT at the same degree level." },
  { key: "cptPartTimeNotAdded", text: "Dogear does not add part-time CPT to the full-time total. Ask your DSO if part-time CPT affects your OPT." },
  { key: "cptYearDays", text: "Dogear counts a year of full-time CPT as 365 days, and says “Getting close” from 274 days." },
  {
    key: "preCompletionDeducted",
    text: "At the same degree level, pre-completion OPT is taken off your 12 months of OPT. Your EAD card shows your real end date.",
  },
  { key: "preCompletionPartTimeHalf", text: "Part-time pre-completion OPT counts as half: a year of part-time uses 6 months." },
  { key: "preCompletionPartTimeInSession", text: "Pre-completion OPT can be at most 20 hours a week while school is in session." },
  { key: "optPeriodsNoOverlap", text: "OPT periods cannot overlap, including pre-completion OPT." },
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
