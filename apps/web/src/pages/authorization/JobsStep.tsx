import { useState } from "react";
import {
  AUTHORIZATION_RULES,
  jobVerdict,
  optSummary,
  stemSummary,
  type AuthorizationPeriodWithJobs,
  type CalendarDay,
} from "@dogear/shared";
import { Dialog } from "../../components/Dialog";
import { formatRange, TYPE_LABELS, verdictLabel } from "../../lib/authorization-view";
import { JobForm } from "./Dialogs";
import { Meter, ToneTag } from "./parts";

// "Did you work during this period?" (docs/mockups/Add period · step 2 your
// jobs): shown right after an OPT or STEM OPT period that has started is
// saved, from the Add period dialog and from the setup survey. Nothing new
// is stored: "No" and "later" just close; "Yes" adds ordinary jobs.

export const showsJobsStep = (period: { type: string; startDate: CalendarDay }, today: CalendarDay) =>
  (period.type === "opt" || period.type === "stem_opt") && period.startDate <= today;

export const PERIOD_HINT_TEXT =
  "A job that started before the period, or goes on after it, is fine. Dogear counts only the days inside the period.";

type Choice = "yes" | "no" | "later";
const CHOICES: { value: Choice; label: string; sub: string }[] = [
  { value: "yes", label: "Yes, I'll add my jobs now", sub: "One at a time. You can add more later." },
  { value: "no", label: "No, I wasn't working", sub: "Every day in this period counts." },
  { value: "later", label: "I'll add them later", sub: "Every day counts until you add your jobs." },
];

export function JobsStepDialog({
  open,
  period,
  periods,
  today,
  eyebrow = "Step 2 of 2",
  onClose,
}: {
  open: boolean;
  period: AuthorizationPeriodWithJobs;
  periods: AuthorizationPeriodWithJobs[];
  today: CalendarDay;
  // Omitted in the setup survey, whose own steps are numbered differently.
  eyebrow?: string | null;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<"choose" | "form" | "list">("choose");
  const [choice, setChoice] = useState<Choice | null>(null);
  // The period as the server has it now, with the jobs added in this step.
  const live = periods.find((p) => p.id === period.id) ?? period;
  const typeLabel = TYPE_LABELS[live.type];
  const dates = formatRange(live.startDate, live.endDate);
  const limit = live.type === "stem_opt" ? AUTHORIZATION_RULES.stemOpt.aggregateLimitDays : AUTHORIZATION_RULES.opt.unemploymentLimitDays;

  if (phase === "form") {
    return (
      <Dialog open={open} onClose={onClose} title="Add a job" subtitle={`For your ${typeLabel} · ${dates}`}>
        <JobForm
          state={{ period: live }}
          extraHelp={PERIOD_HINT_TEXT}
          onDone={() => setPhase("list")}
          onCancel={() => setPhase(live.jobs.length > 0 ? "list" : "choose")}
        />
      </Dialog>
    );
  }

  if (phase === "list") {
    let total: { figure: string; used: number } ;
    if (live.type === "stem_opt") {
      const summary = stemSummary({ ...live, type: "stem_opt" }, periods, today);
      total =
        summary.total !== null
          ? { figure: `${summary.total} of ${limit} days`, used: summary.total }
          : { figure: `${summary.stemUsed} days used on STEM OPT`, used: summary.stemUsed };
    } else {
      const summary = optSummary({ ...live, type: "opt" }, today);
      total = { figure: `${summary.used} of ${limit} days`, used: summary.used };
    }
    return (
      <Dialog open={open} onClose={onClose} title="Your jobs in this period" eyebrow={eyebrow ?? undefined}>
        <ul className="auth-list auth-jobs jobs-step-list">
          {live.jobs.map((job) => {
            const verdict = verdictLabel(jobVerdict(job, live.type === "stem_opt" ? "stem_opt" : "opt"));
            return (
              <li key={job.id} className="auth-job">
                <div className="auth-job-top">
                  <strong>{job.employer}</strong>
                  <ToneTag tone={verdict.tone}>{verdict.text}</ToneTag>
                </div>
                <p className="auth-small">
                  {job.jobTitle ? `${job.jobTitle} · ` : ""}
                  {formatRange(job.startDate, job.endDate, "present")} · {job.hoursPerWeek} hours a week
                </p>
              </li>
            );
          })}
        </ul>
        <section className="jobs-step-total" aria-labelledby="jobs-step-total-title">
          <h3 id="jobs-step-total-title">With these jobs</h3>
          <p>
            <span className="auth-mid-number">{total.figure}</span> <span className="auth-small">estimate, confirm with your DSO</span>
          </p>
          <Meter value={total.used} max={limit} label={total.figure} />
        </section>
        <div className="form-actions jobs-step-actions">
          <button type="button" className="button-secondary" onClick={() => setPhase("form")}>
            + Add another job
          </button>
          <button type="button" className="button-primary" onClick={onClose}>
            Finish
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Did you work during this period?"
      eyebrow={eyebrow ?? undefined}
      tag={<ToneTag tone="sage">{`Period saved · ${typeLabel} · ${dates}`}</ToneTag>}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (choice === "yes") setPhase("form");
          else if (choice) onClose(); // "No" and "later": nothing to store
        }}
      >
        <p className="auth-small setup-intro">
          Days without a job count toward your {limit} days. If you had a job, add it now so Dogear stops counting those
          days.
        </p>
        <fieldset className="setup-options">
          <legend className="visually-hidden">Did you work during this period?</legend>
          {CHOICES.map((option) => (
            <label key={option.value} className={choice === option.value ? "setup-option setup-option--on" : "setup-option"}>
              <input
                type="radio"
                name="worked"
                value={option.value}
                checked={choice === option.value}
                onChange={() => setChoice(option.value)}
              />
              <span className="setup-option-text">
                <span className="setup-option-label">{option.label}</span>
                <span className="auth-small">{option.sub}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="form-actions">
          <button type="submit" className="button-primary" disabled={!choice}>
            Continue
          </button>
        </div>
      </form>
    </Dialog>
  );
}
