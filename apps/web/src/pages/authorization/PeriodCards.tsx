import {
  jobPlacement,
  jobVerdict,
  optSummary,
  type AuthorizationPeriodWithJobs,
  type CalendarDay,
  type EmploymentRecord,
} from "@dogear/shared";
import {
  formatRange,
  PLACEMENT_NOTE,
  pluralDays,
  STATUS_TEXT,
  verdictLabel,
} from "../../lib/authorization-view";
import { Meter, ToneTag, TypePill } from "./parts";

type Actions = {
  onEditPeriod: (period: AuthorizationPeriodWithJobs) => void;
  onAddJob: (period: AuthorizationPeriodWithJobs) => void;
  onEditJob: (period: AuthorizationPeriodWithJobs, job: EmploymentRecord) => void;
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

      <h3>Days without a job</h3>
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

      <div className="auth-jobs-head">
        <h3>Jobs</h3>
        <button type="button" className="link-button" onClick={() => onAddJob(period)}>
          + Add job
        </button>
      </div>
      {period.jobs.length === 0 ? (
        <p className="auth-small">No jobs yet. Add one to stop the count from its start date.</p>
      ) : (
        <ul className="auth-list auth-jobs">
          {period.jobs.map((job) => {
            const verdict = verdictLabel(jobVerdict(job, "opt"));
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
    </article>
  );
}

// STEM OPT, CPT and Other get their own cards in the next stages. Until then
// a period of those types (only possible through the API) shows its dates.
export function BasicPeriodCard({ period, onEditPeriod }: { period: AuthorizationPeriodWithJobs; onEditPeriod: Actions["onEditPeriod"] }) {
  return (
    <article className="panel auth-period" aria-label={formatRange(period.startDate, period.endDate)}>
      <CardHead period={period} onEdit={() => onEditPeriod(period)} />
      {period.note && <p className="auth-small auth-note">{period.note}</p>}
    </article>
  );
}
