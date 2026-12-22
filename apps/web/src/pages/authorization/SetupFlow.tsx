import { useState, type ReactNode, type SubmitEvent } from "react";
import {
  AUTHORIZATION_DATE_MAX,
  AUTHORIZATION_DATE_MIN,
  createPeriodSchema,
  isCalendarDay,
  notAppliedDates,
  optFilingWindow,
  periodLengthWarning,
  periodTooLong,
  periodTooLongMessage,
  PRIOR_UNEMPLOYMENT_DAYS_MAX,
  programEndProblem,
  setupSchema,
  suggestedEndDate,
  type AuthorizationPeriodWithJobs,
  type AuthorizationSetup,
  type AuthorizationSituation,
  type CalendarDay,
  type SetupInput,
} from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { Field, toFieldErrors } from "../../components/Field";
import { ApiRequestError } from "../../lib/api";
import { useCreatePeriod, useSaveSetup } from "../../lib/authorization";
import { daysLeftText, formatLegalDay, opensText } from "../../lib/authorization-view";
import { useAuthorization } from "../../lib/authorization";
import { FormError } from "../FormError";
import { JobsStepDialog, showsJobsStep } from "./JobsStep";

// The first-visit setup (docs/mockups/Authorization · setup flow). Two steps:
// where you are, then the dates that situation needs. Every step 2 has Back;
// step 1 can be skipped. Nothing is counted until a real date is entered.

type FieldErrors = Partial<Record<string, string>>;

// Stage 3: students may have CPT or pre-completion OPT; both are periods.
export const STUDENT_CPT_LINE = "If you have CPT or pre-completion OPT, add it as a period. Neither has an unemployment counter.";

const OPTIONS: { value: AuthorizationSituation; label: string; comingSoon?: boolean }[] = [
  { value: "student", label: "I'm still a student" },
  { value: "graduated_not_applied", label: "I've graduated and haven't applied for OPT" },
  { value: "applied_waiting", label: "I've applied and I'm waiting for my EAD" },
  { value: "have_ead", label: "I have my EAD card" },
  { value: "on_stem", label: "I'm on STEM OPT" },
  { value: "not_sure", label: "I'm not sure" },
];

export const STEP_TWO_LABEL: Record<AuthorizationSituation, string> = {
  student: "Still a student",
  graduated_not_applied: "Graduated, not applied yet",
  applied_waiting: "Applied, waiting for my EAD",
  have_ead: "I have my EAD card",
  on_stem: "I'm on STEM OPT",
  not_sure: "Not sure",
};

export const WHY_TWO_DATES =
  "Why two dates? Under the usual rule you can apply up to 60 days after your program end date. A 2026 rule would have cut your grace period to 30 days. A court reportedly cancelled it in November, and an appeal is possible. So aim for the safer date, and talk to your DSO now.";

export const WAITING_TEXT =
  "Counting starts on the start date on your EAD card. Add it when your card arrives. If you're not sure of a date, check your I-20, your USCIS approval notice, or ask your DSO. Dogear won't count anything until it has a real date.";

// "When to apply for OPT (estimates)": card 2 of the mockup. The safer date is
// the grace period under the reportedly vacated 2026 rule; it is never
// called a filing deadline.
export function ApplyWindowCard({ programEnd, today }: { programEnd: CalendarDay; today: CalendarDay }) {
  const dates = notAppliedDates(programEnd)!;
  const window = optFilingWindow(programEnd)!;
  const rows = [
    { label: "Safer date to aim for", sub: "Apply before this", date: dates.earlierDateToAimFor, status: daysLeftText(dates.earlierDateToAimFor, today) },
    { label: "Usual last day to apply", sub: "60 days after program end", date: dates.laterDate, status: daysLeftText(dates.laterDate, today) },
    { label: "Earliest you could apply", sub: "90 days before program end", date: window.opens, status: opensText(window.opens, today) },
  ];
  return (
    <section className="setup-card" aria-labelledby="apply-window-title">
      <h3 id="apply-window-title">
        When to apply for OPT <span className="setup-card-note">(estimates)</span>
      </h3>
      <p className="auth-small">Counted from your program end date, {formatLegalDay(programEnd)}.</p>
      <dl className="setup-rows">
        {rows.map((row) => (
          <div key={row.label}>
            <dt>
              <span>{row.label}</span>
              <span className="auth-small">{row.sub}</span>
            </dt>
            <dd>
              <strong>{formatLegalDay(row.date)}</strong>
              <span className="auth-small">{row.status}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}


function Actions({ onBack, saving, saveLabel = "Save" }: { onBack: () => void; saving: boolean; saveLabel?: string }) {
  return (
    <div className="form-actions form-wide">
      <button type="button" className="button-secondary" onClick={onBack}>
        Back
      </button>
      <button type="submit" className="button-primary" disabled={saving}>
        {saving ? "Saving…" : saveLabel}
      </button>
    </div>
  );
}

// A date input with an "I don't know it yet" box under it.
function UnknownableDate({
  label,
  help,
  value,
  unknown,
  error,
  onChange,
  onUnknown,
}: {
  label: string;
  help?: string;
  value: string;
  unknown: boolean;
  error?: string;
  onChange: (value: string) => void;
  onUnknown: (unknown: boolean) => void;
}) {
  return (
    <>
      <Field label={label} help={help} error={error} wide>
        <input
          type="date"
          min={AUTHORIZATION_DATE_MIN}
          max={AUTHORIZATION_DATE_MAX}
          disabled={unknown}
          value={unknown ? "" : value}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      <label className="form-wide auth-check setup-unknown">
        <input type="checkbox" checked={unknown} onChange={(e) => onUnknown(e.target.checked)} />
        I don't know it yet
      </label>
    </>
  );
}

const I20_HELP = "Use the end date on your I-20. It can differ from your graduation ceremony.";

export const PROGRAM_END_PROBLEM_TEXT = {
  passed_for_student:
    "That date has passed. If you've finished your program, go back and choose 'I've graduated and haven't applied for OPT'.",
  future_for_graduate: "That date hasn't happened yet. If you're still a student, go back and choose that.",
} as const;

// The flow lives in one dialog (like Add job): both steps and Back happen
// inside it. Escape, the backdrop, × and "Skip for now" all call onDismiss;
// the page decides what a dismissal means. Mount it with a new key each
// time it opens, so it starts fresh.
export function SetupFlow({
  open,
  initial,
  today,
  onDone,
  onDismiss,
  onShowRules,
}: {
  open: boolean;
  initial: AuthorizationSetup | null;
  today: CalendarDay;
  onDone: () => void;
  onDismiss: () => void;
  onShowRules: () => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [situation, setSituation] = useState<AuthorizationSituation | null>(initial?.situation ?? null);
  const [programEnd, setProgramEnd] = useState(initial?.programEndDate ?? "");
  const [programEndUnknown, setProgramEndUnknown] = useState(initial?.situation != null && initial.programEndDate === null);
  const [requestedStart, setRequestedStart] = useState(initial?.requestedStartDate ?? "");
  const [requestedStartUnknown, setRequestedStartUnknown] = useState(
    initial?.situation === "applied_waiting" && initial.requestedStartDate === null,
  );
  const [eadStart, setEadStart] = useState("");
  const [eadEnd, setEadEnd] = useState("");
  const [eadEndSuggested, setEadEndSuggested] = useState(false);
  // "I'm on STEM OPT": the STEM dates and the days used before it.
  const [stemStart, setStemStart] = useState("");
  const [stemEnd, setStemEnd] = useState("");
  const [stemEndSuggested, setStemEndSuggested] = useState(false);
  const [priorDays, setPriorDays] = useState("");
  const [priorUnknown, setPriorUnknown] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const saveSetup = useSaveSetup();
  // "I have my EAD card" saved a period that has started: the jobs step.
  const [savedPeriod, setSavedPeriod] = useState<AuthorizationPeriodWithJobs | null>(null);
  const authorization = useAuthorization();
  const createPeriod = useCreatePeriod();
  const saving = saveSetup.isPending || createPeriod.isPending;

  function back() {
    setFieldErrors({});
    setFormError(null);
    setStep(1);
  }

  function fail(error: unknown, fallback: string) {
    if (error instanceof ApiRequestError && error.fields.length > 0) setFieldErrors(toFieldErrors(error.fields));
    else setFormError(error instanceof Error ? error.message : fallback);
  }

  async function save(input: SetupInput) {
    const check = setupSchema.safeParse(input);
    if (!check.success) {
      setFieldErrors(toFieldErrors(check.error.issues));
      return;
    }
    try {
      await saveSetup.mutateAsync(input);
      onDone();
    } catch (error) {
      fail(error, "Could not save your answers.");
    }
  }


  // A date field that is not ticked "I don't know" must have a date.
  const dateOrNull = (
    value: string,
    unknown: boolean,
    field: string,
    message = "Enter the date, or tick I don't know it yet.",
  ): CalendarDay | null | false => {
    if (unknown) return null;
    if (!value) {
      setFieldErrors((e) => ({ ...e, [field]: message }));
      return false;
    }
    return value;
  };

  // "I have my EAD card" and "I'm on STEM OPT": the period first (with the
  // same rules as the Add period form: dates, firm limit, overlap), then the
  // answer. If the period is refused, the answer is not saved. A period that
  // has started is followed by the "your jobs" step.
  async function savePeriodThenAnswer(
    period: { type: "opt" | "stem_opt"; startDate: string; endDate: string | null; note: null; priorUnemploymentDays?: number | null },
    answer: "have_ead" | "on_stem",
  ) {
    const check = createPeriodSchema.safeParse(period);
    if (!check.success) {
      setFieldErrors(toFieldErrors(check.error.issues));
      return;
    }
    if (periodTooLong(period.type, period.startDate, period.endDate)) {
      setFormError(periodTooLongMessage(period.type));
      return;
    }
    let created: AuthorizationPeriodWithJobs;
    try {
      created = await createPeriod.mutateAsync(period);
    } catch (error) {
      fail(error, period.type === "opt" ? "Could not add your OPT period." : "Could not add your STEM OPT period.");
      return;
    }
    try {
      await saveSetup.mutateAsync({ situation: answer });
    } catch (error) {
      fail(error, "Could not save your answers.");
      return;
    }
    // The answer is saved from here on: closing never means "skip" again.
    if (showsJobsStep(created, today)) setSavedPeriod(created);
    else onDone();
  }

  async function handleStepTwo(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    if (!situation) return;

    if (situation === "student" || situation === "graduated_not_applied") {
      const end = dateOrNull(programEnd, programEndUnknown, "programEndDate");
      if (end === false) return;
      // The date must fit the answer: shown as the field's error, never saved.
      if (programEndProblem(situation, end, today)) return;
      await save({ situation, programEndDate: end });
    } else if (situation === "applied_waiting") {
      const end = dateOrNull(programEnd, false, "programEndDate", "Enter your program end date.");
      const start = dateOrNull(requestedStart, requestedStartUnknown, "requestedStartDate");
      if (end === false || start === false) return;
      await save({ situation, programEndDate: end, requestedStartDate: start });
    } else if (situation === "have_ead") {
      // The card's dates become an OPT period; then the answer is saved.
      await savePeriodThenAnswer({ type: "opt", startDate: eadStart, endDate: eadEnd || null, note: null }, "have_ead");
    } else if (situation === "on_stem") {
      // The days before STEM: a number, or "I don't know" (unknown, never 0).
      if (!priorUnknown && priorDays.trim() === "") {
        setFieldErrors({ priorUnemploymentDays: "Enter the number, or tick I don't know, ask my DSO." });
        return;
      }
      await savePeriodThenAnswer(
        {
          type: "stem_opt",
          startDate: stemStart,
          endDate: stemEnd || null,
          note: null,
          priorUnemploymentDays: priorUnknown ? null : Number(priorDays),
        },
        "on_stem",
      );
    } else if (situation === "not_sure") {
      await save({ situation: "not_sure" });
    }
  }

  if (savedPeriod) {
    return (
      <JobsStepDialog
        open={open}
        period={savedPeriod}
        periods={authorization.data?.periods ?? [savedPeriod]}
        today={today}
        onClose={onDone}
      />
    );
  }

  const dialog = (eyebrow: string, title: string, body: ReactNode) => (
    <Dialog open={open} onClose={onDismiss} title={title} eyebrow={eyebrow} dismissOnBackdrop>
      {body}
    </Dialog>
  );

  if (step === 1) {
    return dialog(
      "Step 1 of 2",
      "Where are you right now?",
      <>
        <p className="auth-small setup-intro">Pick the closest one. You can skip this and add things yourself later.</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (situation) setStep(2);
          }}
        >
          <fieldset className="setup-options">
            <legend className="visually-hidden">Where are you right now?</legend>
            {OPTIONS.map((option) => (
              <label
                key={option.value}
                className={[
                  "setup-option",
                  situation === option.value ? "setup-option--on" : "",
                  option.comingSoon ? "setup-option--disabled" : "",
                ].join(" ")}
              >
                <input
                  type="radio"
                  name="situation"
                  value={option.value}
                  checked={situation === option.value}
                  disabled={option.comingSoon}
                  onChange={() => setSituation(option.value)}
                />
                <span>{option.label}</span>
                {option.comingSoon && <span className="auth-tag auth-tag--neutral">Coming soon</span>}
              </label>
            ))}
          </fieldset>
          <FormError message={formError} />
          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={onDismiss} disabled={saving}>
              Skip for now
            </button>
            <button type="submit" className="button-primary" disabled={!situation}>
              Next
            </button>
          </div>
        </form>
      </>,
    );
  }

  const label = `Step 2 of 2 · ${STEP_TWO_LABEL[situation!]}`;
  const errorBlock = (
    <div className="form-wide">
      <FormError message={formError} />
    </div>
  );

  if (situation === "student" || situation === "graduated_not_applied") {
    const enteredEnd = !programEndUnknown && isCalendarDay(programEnd) ? programEnd : null;
    const problem = programEndProblem(situation, enteredEnd, today);
    const showWindow = situation === "graduated_not_applied" && enteredEnd !== null && problem === null;
    return dialog(
      label,
      "Your program end date",
      <>
        <form className="form-grid" onSubmit={handleStepTwo} noValidate>
          <UnknownableDate
            label="Program end date"
            help={I20_HELP}
            value={programEnd}
            unknown={programEndUnknown}
            error={problem ? PROGRAM_END_PROBLEM_TEXT[problem] : fieldErrors.programEndDate}
            onChange={setProgramEnd}
            onUnknown={(unknown) => {
              setProgramEndUnknown(unknown);
              setFieldErrors(({ programEndDate: _resolved, ...rest }) => rest);
            }}
          />
          {situation === "student" && <p className="form-wide auth-small">{STUDENT_CPT_LINE}</p>}
          {situation === "graduated_not_applied" && (
            <div className="form-wide">
              {showWindow ? (
                <ApplyWindowCard programEnd={programEnd} today={today} />
              ) : (
                !problem && <p className="auth-small">Add your program end date to see when to apply.</p>
              )}
              <p className="auth-small setup-why">{WHY_TWO_DATES}</p>
            </div>
          )}
          {errorBlock}
          <Actions onBack={back} saving={saving} />
        </form>
      </>,
    );
  }

  if (situation === "applied_waiting") {
    return dialog(
      label,
      "Your dates so far",
      <>
        <form className="form-grid" onSubmit={handleStepTwo} noValidate>
          <Field label="Program end date" error={fieldErrors.programEndDate} wide>
            <input
              type="date"
              min={AUTHORIZATION_DATE_MIN}
              max={AUTHORIZATION_DATE_MAX}
              value={programEnd}
              onChange={(e) => setProgramEnd(e.target.value)}
            />
          </Field>
          <UnknownableDate
            label="Start date you requested"
            value={requestedStart}
            unknown={requestedStartUnknown}
            error={fieldErrors.requestedStartDate}
            onChange={setRequestedStart}
            onUnknown={(unknown) => {
              setRequestedStartUnknown(unknown);
              setFieldErrors(({ requestedStartDate: _resolved, ...rest }) => rest);
            }}
          />
          <div className="form-wide">
            <dl className="setup-card setup-rows">
              <div>
                <dt>Right now</dt>
                <dd>
                  <strong>Not started yet</strong>
                </dd>
              </div>
            </dl>
            <p className="auth-small setup-why">{WAITING_TEXT}</p>
          </div>
          {errorBlock}
          <Actions onBack={back} saving={saving} />
        </form>
      </>,
    );
  }

  if (situation === "have_ead") {
    return dialog(
      label,
      "Dates on your card",
      <>
        <form className="form-grid" onSubmit={handleStepTwo} noValidate>
          <Field label="Start date" error={fieldErrors.startDate}>
            <input
              type="date"
              required
              min={AUTHORIZATION_DATE_MIN}
              max={AUTHORIZATION_DATE_MAX}
              value={eadStart}
              onChange={(e) => {
                setEadStart(e.target.value);
                // Same suggestion as the period form; a typed end date stays.
                if (eadEnd === "" || eadEndSuggested) {
                  const suggestion = suggestedEndDate("opt", e.target.value);
                  setEadEnd(suggestion ?? "");
                  setEadEndSuggested(suggestion !== null);
                }
              }}
            />
          </Field>
          <Field
            label="End date"
            help={eadEndSuggested && eadEnd ? "Check your EAD card. It can be shorter." : undefined}
            error={fieldErrors.endDate}
          >
            <input
              type="date"
              min={eadStart || AUTHORIZATION_DATE_MIN}
              max={AUTHORIZATION_DATE_MAX}
              value={eadEnd}
              onChange={(e) => {
                setEadEnd(e.target.value);
                setEadEndSuggested(false);
              }}
            />
          </Field>
          <p className="form-wide auth-small">
            Copy both dates from your card. Counting starts on the start date, and weekends count.
          </p>
          <p className="form-wide setup-note">
            This adds your OPT period. Dogear shows days without a job as an estimate. Confirm with your DSO.
          </p>
          {errorBlock}
          <Actions onBack={back} saving={saving} saveLabel="Save and see my timeline" />
        </form>
      </>,
    );
  }

  if (situation === "on_stem") {
    const lengthWarning = periodLengthWarning("stem_opt", stemStart, stemEnd || null);
    return dialog(
      label,
      "Your STEM OPT dates",
      <>
        <form className="form-grid" onSubmit={handleStepTwo} noValidate>
          <Field label="Start date" error={fieldErrors.startDate}>
            <input
              type="date"
              required
              min={AUTHORIZATION_DATE_MIN}
              max={AUTHORIZATION_DATE_MAX}
              value={stemStart}
              onChange={(e) => {
                setStemStart(e.target.value);
                // Start + 24 months - 1 day; a typed end date stays.
                if (stemEnd === "" || stemEndSuggested) {
                  const suggestion = suggestedEndDate("stem_opt", e.target.value);
                  setStemEnd(suggestion ?? "");
                  setStemEndSuggested(suggestion !== null);
                }
              }}
            />
          </Field>
          <Field
            label="End date"
            warning={
              lengthWarning
                ? "STEM OPT usually lasts 24 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates."
                : undefined
            }
            error={fieldErrors.endDate}
          >
            <input
              type="date"
              min={stemStart || AUTHORIZATION_DATE_MIN}
              max={AUTHORIZATION_DATE_MAX}
              value={stemEnd}
              onChange={(e) => {
                setStemEnd(e.target.value);
                setStemEndSuggested(false);
              }}
            />
          </Field>
          <p className="form-wide auth-small">Copy both dates from your card. Check it, because it can differ from 24 months.</p>
          <Field label="Unemployment days you had already used before STEM OPT" help="Ask your DSO. They can see it in SEVIS." error={fieldErrors.priorUnemploymentDays} wide>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={PRIOR_UNEMPLOYMENT_DAYS_MAX}
              step={1}
              disabled={priorUnknown}
              value={priorUnknown ? "" : priorDays}
              onChange={(e) => setPriorDays(e.target.value)}
            />
          </Field>
          <label className="form-wide auth-check setup-unknown">
            <input
              type="checkbox"
              checked={priorUnknown}
              onChange={(e) => {
                setPriorUnknown(e.target.checked);
                if (e.target.checked) {
                  setPriorDays("");
                  setFieldErrors(({ priorUnemploymentDays: _resolved, ...rest }) => rest);
                }
              }}
            />
            I don't know, ask my DSO
          </label>
          <p className="form-wide setup-note">Without this number, Dogear counts your days on STEM OPT but shows no days left.</p>
          {errorBlock}
          <Actions onBack={back} saving={saving} saveLabel="Save and see my timeline" />
        </form>
      </>,
    );
  }

  // Not sure: no dates.
  return dialog(
    label,
    "That's fine",
    <>
      <form className="form-grid" onSubmit={handleStepTwo} noValidate>
        <p className="form-wide">
          Your school's international office (your DSO) can tell you where you stand and which dates apply to you. Dogear
          won't count anything until it has a real date.
        </p>
        <p className="form-wide">
          <button type="button" className="link-button" onClick={onShowRules}>
            See what counts toward unemployment days, with links to official sources
          </button>
        </p>
        {errorBlock}
        <Actions onBack={back} saving={saving} />
      </form>
    </>,
  );
}
