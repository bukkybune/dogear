import {
  AUTHORIZATION_RULES,
  explainJob,
  jobPlacement,
  optSummary,
  stemSummary,
  type AuthorizationPeriodWithJobs,
  type CalendarDay,
  type CountedType,
  type EmploymentRecord,
  type PeriodCount,
} from "@dogear/shared";
import {
  formatRange,
  gapNote,
  PLACEMENT_NOTE,
  pluralDays,
  STATUS_TEXT,
  typedDiffersNote,
  verdictLabel,
} from "../../lib/authorization-view";
import { Meter, ToneTag, TwoPartMeter, TypePill } from "./parts";

type Actions = {
  onEditPeriod: (period: AuthorizationPeriodWithJobs) => void;
  onAddJob: (period: AuthorizationPeriodWithJobs) => void;
  onEditJob: (period: AuthorizationPeriodWithJobs, job: EmploymentRecord) => void;
};

// For "Before STEM OPT" when the days are not known yet.
export type StemActions = {
  onTypePriorDays: (period: AuthorizationPeriodWithJobs) => void;
  // Adds the OPT period this STEM period extends (the Add dialog, OPT chosen).
  onAddOpt: (stem: AuthorizationPeriodWithJobs) => void;
};

function CardHead({ period, status, onEdit }: { period: AuthorizationPeriodWithJobs; status?: string; onEdit: () => void }) {
  return (
    <div className="auth-period-head">
      <TypePill type={period.type} />
      <span className="auth-period-dates">{formatRange(period.startDate, period.endDate)}</span>
      {status && <ToneTag tone={status === "Active" ? "sage" : "neutral"}>{status}</ToneTag>}
      <button type="button" className="link-button auth-edit" onClick={onEdit}>
        Edit<span className="visually-hidden"> {formatRange(period.startDate, period.endDate)} period</span>
      </button>
    </div>
  );
}

function DaysWithoutAJob({ count, title }: { count: PeriodCount; title: string }) {
  return (
    <>
      <h3>{title}</h3>
      {count.unemployedRanges.length === 0 ? (
        <p className="auth-small">{count.status === "not_started" ? "Nothing counted yet." : "None so far."}</p>
      ) : (
        <ul className="auth-list">
          {count.unemployedRanges.map((r) => (
            <li key={r.start} className="auth-list-row">
              <span>{formatRange(r.start, r.end)}</span>
              <ToneTag tone="clay">{pluralDays(r.days)}</ToneTag>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function JobsSection({
  period,
  type,
  today,
  onAddJob,
  onEditJob,
}: Pick<Actions, "onAddJob" | "onEditJob"> & { period: AuthorizationPeriodWithJobs; type: CountedType; today: CalendarDay }) {
  // OPT: the "no jobs yet" wording of the no-jobs state; STEM keeps its own.
  const emptyText =
    type === "opt"
      ? "No jobs yet. Every day counts until you add the jobs you had."
      : "No jobs yet. Add one to stop the count from its start date.";
  return (
    <>
      <div className="auth-jobs-head">
        <h3>Jobs</h3>
        <button type="button" className="link-button" onClick={() => onAddJob(period)}>
          + Add job
        </button>
      </div>
      {period.jobs.length === 0 ? (
        <p className="auth-small">{emptyText}</p>
      ) : (
        <ul className="auth-list auth-jobs">
          {period.jobs.map((job) => {
            const verdict = verdictLabel(explainJob(job, { ...period, type }, today));
            const placement = PLACEMENT_NOTE[jobPlacement(job, period)];
            return (
              <li key={job.id} className="auth-job">
                <div className="auth-job-top">
                  <p>
                    <strong>{job.employer}</strong>
                    {job.jobTitle && <span className="auth-muted"> · {job.jobTitle}</span>}
                  </p>
                  <ToneTag tone={verdict.tone}>{verdict.text}</ToneTag>
                </div>
                <p className="auth-small">
                  {formatRange(job.startDate, job.endDate, "present")} · {job.hoursPerWeek} hours a week ·{" "}
                  {job.paid ? "Paid" : "Unpaid"} · {job.relatedToField ? "Related to my field of study" : "Not related to my field"}
                </p>
                {placement && <p className="auth-small auth-note">{placement}</p>}
                <button type="button" className="link-button auth-job-edit" onClick={() => onEditJob(period, job)}>
                  Edit<span className="visually-hidden"> {job.employer}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function OptPeriodCard({
  period,
  today,
  onEditPeriod,
  onAddJob,
  onEditJob,
}: Actions & { period: AuthorizationPeriodWithJobs & { type: "opt" }; today: CalendarDay }) {
  const summary = optSummary(period, today);
  const { count } = summary;

  return (
    <article className="panel auth-period" aria-label={`OPT, ${formatRange(period.startDate, period.endDate)}`}>
      <CardHead period={period} status={STATUS_TEXT[count.status]} onEdit={() => onEditPeriod(period)} />

      <p className="auth-period-count">
        <span className="auth-mid-number">
          {summary.used} of {summary.limit} days
        </span>{" "}
        <span className="auth-small">estimate, confirm with your DSO</span>
      </p>
      <Meter value={summary.used} max={summary.limit} label={`${summary.used} of ${summary.limit} days used`} />
      {period.note && <p className="auth-small auth-note">{period.note}</p>}

      <DaysWithoutAJob count={count} title="Days without a job" />
      <JobsSection period={period} type="opt" today={today} onAddJob={onAddJob} onEditJob={onEditJob} />
    </article>
  );
}

export const beforeBlockId = (periodId: string) => `before-block-${periodId}`;

export const STEM_JOB_RULE =
  "On STEM OPT, each employer must give at least 20 hours a week, and unpaid work may not count. Ask your DSO.";

// The STEM OPT card (docs/mockups/Authorization · with STEM OPT, and
// · STEM, days before unknown). The days used before STEM come from the
// paired OPT period, a typed number, or nowhere yet; unknown is never 0.
export function StemPeriodCard({
  period,
  periods,
  today,
  onEditPeriod,
  onAddJob,
  onEditJob,
  onTypePriorDays,
  onAddOpt,
}: Actions &
  StemActions & {
    period: AuthorizationPeriodWithJobs & { type: "stem_opt" };
    periods: AuthorizationPeriodWithJobs[];
    today: CalendarDay;
  }) {
  const summary = stemSummary(period, periods, today);
  const { before, count, stemUsed } = summary;
  const limit = AUTHORIZATION_RULES.stemOpt.aggregateLimitDays;

  return (
    <article className="panel auth-period" aria-label={`STEM OPT, ${formatRange(period.startDate, period.endDate)}`}>
      <CardHead period={period} status={STATUS_TEXT[count.status]} onEdit={() => onEditPeriod(period)} />

      {summary.total !== null ? (
        <>
          <p className="auth-period-count">
            <span className="auth-mid-number">
              {summary.total} of {limit} days
            </span>{" "}
            <span className="auth-small">estimate, confirm with your DSO</span>
          </p>
          <TwoPartMeter before={before.days!} during={stemUsed} max={limit} />
        </>
      ) : (
        <p className="auth-period-count">
          <span className="auth-mid-number">{pluralDays(stemUsed)} used</span>{" "}
          <span className="auth-small">on STEM OPT, estimate, confirm with your DSO</span>
        </p>
      )}
      {period.note && <p className="auth-small auth-note">{period.note}</p>}

      {/* Focusable, so "Add your OPT days" in the summary can bring it into
          view and move focus here, where both choices are. */}
      <section id={beforeBlockId(period.id)} tabIndex={-1} className="auth-before" aria-labelledby={`before-${period.id}`}>
        <h3 id={`before-${period.id}`}>Before STEM OPT</h3>
        {before.source === "unknown" ? (
          <>
            <div className="auth-before-row">
              <strong>Not known yet</strong>
              <ToneTag tone="neutral">Needed for days left</ToneTag>
            </div>
            <p className="auth-small">The {limit} days include the days you used on OPT. Add either of these:</p>
            <p className="auth-before-actions">
              <button type="button" className="link-button" onClick={() => onAddOpt(period)}>
                Add my OPT period
              </button>
              <button type="button" className="link-button" onClick={() => onTypePriorDays(period)}>
                Type the number of days
              </button>
            </p>
            <p className="auth-small">Not sure? Ask your DSO. They can see it in SEVIS.</p>
          </>
        ) : (
          <>
            <div className="auth-before-row">
              <span className="auth-before-days">{pluralDays(before.days)}</span>
              <ToneTag tone="sage">{before.source === "paired_opt" ? "From your OPT period" : "You entered this"}</ToneTag>
            </div>
            {before.source === "paired_opt" ? (
              <p className="auth-small">
                {formatRange(before.opt.startDate, before.opt.endDate)}. Dogear uses your OPT period's days.
              </p>
            ) : (
              <p className="auth-small">
                Dogear uses the number you entered. If you add your OPT period, its days are used instead.{" "}
                <button type="button" className="link-button" onClick={() => onTypePriorDays(period)}>
                  Change
                </button>
              </p>
            )}
            {before.source === "paired_opt" && before.typedDays !== null && summary.notes.includes("typed_differs") && (
              <p className="auth-small auth-note">{typedDiffersNote(before.days, before.typedDays)}</p>
            )}
          </>
        )}
        {summary.notes.includes("gap") && <p className="auth-small auth-note">{gapNote(summary.gapDays)}</p>}
      </section>

      <DaysWithoutAJob count={count} title="Days without a job on STEM OPT" />
      <JobsSection period={period} type="stem_opt" today={today} onAddJob={onAddJob} onEditJob={onEditJob} />
      <p className="auth-small auth-stem-rule">{STEM_JOB_RULE}</p>
    </article>
  );
}

// CPT and Other get their own cards in stage 3. Until then a period of those
// types shows its dates.
export function BasicPeriodCard({ period, onEditPeriod }: { period: AuthorizationPeriodWithJobs; onEditPeriod: Actions["onEditPeriod"] }) {
  return (
    <article className="panel auth-period" aria-label={formatRange(period.startDate, period.endDate)}>
      <CardHead period={period} onEdit={() => onEditPeriod(period)} />
      {period.note && <p className="auth-small auth-note">{period.note}</p>}
    </article>
  );
}
