import { useId, useState } from "react";
import {
  AUTHORIZATION_RULES,
  formatMonths,
  optSummary,
  preCompletionUsed,
  stemSummary,
  type AuthorizationPeriodWithJobs,
  type CalendarDay,
  type EmploymentRecord,
} from "@dogear/shared";
import { formatRange, groupSummary, otherGroups, periodStatus, type PeriodGroup } from "../../lib/authorization-view";
import { TypePill } from "./parts";
import { JobsSection, optOver90Text, preMonthsText, SCHEDULE_TEXT, StatusTag } from "./PeriodCards";

type Actions = {
  onEditPeriod: (period: AuthorizationPeriodWithJobs) => void;
  onAddJob: (period: AuthorizationPeriodWithJobs) => void;
  onEditJob: (period: AuthorizationPeriodWithJobs, job: EmploymentRecord) => void;
};

// docs/mockups/Authorization · collapsed rows, option C, in the page of
// · all types, tidier layout: everything not shown full size, grouped by
// type, one tap-to-open group each. The first group is open.
export function OtherPeriodsCard({
  others,
  periods,
  today,
  ...actions
}: Actions & { others: AuthorizationPeriodWithJobs[]; periods: AuthorizationPeriodWithJobs[]; today: CalendarDay }) {
  const groups = otherGroups(others, today);
  // What the user opened or closed; untouched groups follow the default
  // (the first group open), even when the groups change later.
  const [toggled, setToggled] = useState<Map<string, boolean>>(() => new Map());
  const isOpenGroup = (type: string, index: number) => toggled.get(type) ?? index === 0;
  // "Show jobs" under an ended OPT or STEM row: one row at a time.
  const [jobsFor, setJobsFor] = useState<string | null>(null);
  const id = useId();
  if (groups.length === 0) return null;

  const toggle = (type: string, index: number) =>
    setToggled((current) => new Map(current).set(type, !isOpenGroup(type, index)));

  return (
    <section className="panel auth-others" aria-labelledby={`${id}-title`}>
      <div className="auth-card-head auth-others-head">
        <h2 id={`${id}-title`}>Other periods</h2>
        <span className="auth-small">Previous and next-up periods are shown in full above</span>
      </div>
      {groups.map((group, index) => {
        const summary = groupSummary(group, today);
        const isOpen = isOpenGroup(group.type, index);
        const rowsId = `${id}-${group.type}`;
        return (
          <div key={group.type} className="auth-group">
            <button
              type="button"
              className="auth-group-toggle"
              aria-expanded={isOpen}
              aria-controls={rowsId}
              onClick={() => toggle(group.type, index)}
            >
              {/* The same triangle as the Jobs fold (turned by aria-expanded). */}
              <span className="auth-jobs-caret" aria-hidden="true" />
              <TypePill type={group.type} />
              <strong className="auth-group-count">{summary.count}</strong>
              {summary.sub && <span className="auth-small auth-group-sub">{summary.sub}</span>}
              <span className="auth-group-tag">{summary.tag && <StatusTag status={summary.tag === "active" ? "running" : "not_started"} />}</span>
            </button>
            {isOpen && (
              <ul id={rowsId} className="auth-group-rows">
                {group.periods.map((period) => (
                  <GroupRow
                    key={period.id}
                    group={group}
                    period={period}
                    periods={periods}
                    today={today}
                    jobsOpen={jobsFor === period.id}
                    onToggleJobs={() => setJobsFor((current) => (current === period.id ? null : period.id))}
                    {...actions}
                  />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

function GroupRow({
  group,
  period,
  periods,
  today,
  jobsOpen,
  onToggleJobs,
  onEditPeriod,
  onAddJob,
  onEditJob,
}: Actions & {
  group: PeriodGroup;
  period: AuthorizationPeriodWithJobs;
  periods: AuthorizationPeriodWithJobs[];
  today: CalendarDay;
  jobsOpen: boolean;
  onToggleJobs: () => void;
}) {
  const range = formatRange(period.startDate, period.endDate);
  const status = periodStatus(period, today);
  const counted = period.type === "opt" || period.type === "stem_opt";
  const jobsId = `jobs-${period.id}`;
  let cells: React.ReactNode;
  if (group.type === "cpt") {
    cells = (
      <>
        <strong className="auth-row-name">{period.employer ?? "Employer not added"}</strong>
        <span className="auth-row-dates">{range}</span>
        <span className="auth-row-fill" />
        <span className="auth-small">{period.workSchedule ? SCHEDULE_TEXT[period.workSchedule] : "Full-time or part-time: not set"}</span>
      </>
    );
  } else if (group.type === "pre_completion_opt") {
    cells = (
      <>
        <span className="auth-row-dates">{range}</span>
        <span className="auth-row-fill" />
        {period.workSchedule && <span className="auth-small">{SCHEDULE_TEXT[period.workSchedule]}</span>}
        <span className="auth-small">{preMonthsText(preCompletionUsed([period], today)?.tenths ?? 0).replace(" of your 12", "")}</span>
      </>
    );
  } else if (counted) {
    cells = (
      <>
        <span className="auth-row-dates">{range}</span>
        <span className="auth-row-fill" />
        <span className="auth-small">{countedText(period, periods, today)}</span>
      </>
    );
  } else {
    cells = (
      <>
        <span className="auth-row-dates">{range}</span>
        <span className="auth-row-fill" />
        {period.note && <span className="auth-small auth-row-note">{period.note}</span>}
      </>
    );
  }
  return (
    <li className="auth-group-row">
      <div className="auth-group-line">
        {cells}
        {/* Only an active row gets a tag (option C); "Coming up" is on the group line. */}
        {status === "running" && <StatusTag status={status} />}
        {counted && status === "ended" && (
          <button type="button" className="link-button" aria-expanded={jobsOpen} aria-controls={jobsId} onClick={onToggleJobs}>
            Show jobs<span className="visually-hidden"> for {range}</span>
          </button>
        )}
        <button type="button" className="link-button" onClick={() => onEditPeriod(period)}>
          Edit<span className="visually-hidden"> {range} period</span>
        </button>
      </div>
      {period.type === "opt" && overUsed(period, periods, today) !== null && (
        <p className="auth-small auth-over auth-row-over">{optOver90Text(overUsed(period, periods, today)!)}</p>
      )}
      {counted && jobsOpen && (
        <div id={jobsId} className="auth-group-jobs">
          <JobsSection
            period={period}
            type={period.type === "stem_opt" ? "stem_opt" : "opt"}
            today={today}
            periods={periods}
            onAddJob={onAddJob}
            onEditJob={onEditJob}
          />
        </div>
      )}
    </li>
  );
}

// The OPT's days when over 90, else null.
function overUsed(period: AuthorizationPeriodWithJobs, periods: AuthorizationPeriodWithJobs[], today: CalendarDay) {
  const s = optSummary({ ...period, type: "opt" }, today, periods);
  return s.over > 0 ? s.used : null;
}

// "12 of 90 days" / "40 of 150 days" (or STEM days alone when the days
// before STEM are not known).
function countedText(period: AuthorizationPeriodWithJobs, periods: AuthorizationPeriodWithJobs[], today: CalendarDay) {
  if (period.type === "opt") {
    const s = optSummary({ ...period, type: "opt" }, today, periods);
    return `${s.used} of ${s.limit} days`;
  }
  const s = stemSummary({ ...period, type: "stem_opt" }, periods, today);
  return s.total !== null ? `${s.total} of ${AUTHORIZATION_RULES.stemOpt.aggregateLimitDays} days` : `${s.stemUsed} days used on STEM OPT`;
}
