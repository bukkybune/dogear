import {
  CPT_YEAR_DAYS,
  formatMonths,
  fullTimeCpt,
  optMonthsLeft,
  tense,
  type AuthorizationPeriodWithJobs,
  type CalendarDay,
} from "@dogear/shared";
import { formatLegalDay, periodStatus } from "../../lib/authorization-view";
import { Meter, ToneTag } from "./parts";
import { SCHEDULE_TEXT } from "./PeriodCards";

// Stage 3 summary cards (docs/mockups/Authorization · with CPT, · with
// pre-completion OPT). Neither is an unemployment count: the CPT total
// counts toward the one-year rule, the months come off the 12 months of OPT.
// Both are estimates, and say so.

const LEVEL_TAG = {
  none: null,
  getting_close: { text: "Getting close", tone: "straw" },
  one_year: { text: "One year reached", tone: "clay" },
} as const;

export function CptTotalCard({ periods, today }: { periods: AuthorizationPeriodWithJobs[]; today: CalendarDay }) {
  const total = fullTimeCpt(periods, today);
  const tag = LEVEL_TAG[total.level];
  return (
    <section className="panel auth-days" aria-labelledby="auth-cpt-title">
      <div className="auth-card-head">
        <h2 id="auth-cpt-title">Full-time CPT so far</h2>
        {tag && <ToneTag tone={tag.tone}>{tag.text}</ToneTag>}
      </div>
      <div className="auth-days-figure">
        <p>
          <span className="auth-big-number">{total.days}</span> days of full-time CPT
        </p>
        <ToneTag tone="neutral">estimate, confirm with your DSO</ToneTag>
      </div>
      <Meter value={total.days} max={CPT_YEAR_DAYS} label={`${total.days} of ${CPT_YEAR_DAYS} days of full-time CPT`} variant="during" />
      <p className="auth-small">About {formatMonths(total.tenths)} months.</p>
      {total.level === "one_year" && (
        <p className="auth-small">
          Your entries show a year or more of full-time CPT. If it was at the same degree level as your OPT, talk to your DSO.
        </p>
      )}
      <p className="auth-small">One year or more of full-time CPT ends your eligibility for OPT at the same degree level. Ask your DSO.</p>
      {total.hasPartTime && <p className="auth-small">Part-time CPT is not added here. Ask your DSO if part-time CPT affects your OPT.</p>}
      {total.notIncluded > 0 && (
        <p className="auth-small">
          {total.notIncluded === 1
            ? "1 CPT period without full-time or part-time is not included."
            : `${total.notIncluded} CPT periods without full-time or part-time are not included.`}
        </p>
      )}
    </section>
  );
}

// docs/mockups/Authorization · all types, tidier layout: "About 10 of 12
// months", a sage bar, and how many OPT months are left at the same level.
export function PreCompletionSummaryCard({ periods, today }: { periods: AuthorizationPeriodWithJobs[]; today: CalendarDay }) {
  const left = optMonthsLeft(periods, today);
  const used = left?.usedTenths ?? 0;
  const leftText =
    left === null || left.daysLeft === 0
      ? "No OPT months are left"
      : left.leftTenths === 10
        ? "About 1 month of OPT is left"
        : `About ${formatMonths(left.leftTenths)} months of OPT are left`;
  return (
    <section className="panel auth-days" aria-labelledby="auth-pre-title">
      <h2 id="auth-pre-title">Pre-completion OPT</h2>
      <div className="auth-days-figure">
        <p>
          <span className="auth-big-words">
            {used > 120 ? `About ${formatMonths(used)} months, more than your 12` : `About ${formatMonths(used)} of 12 months`}
          </span>
        </p>
        <ToneTag tone="neutral">estimate, your EAD card decides</ToneTag>
      </div>
      <Meter value={used} max={120} label={`About ${formatMonths(used)} of 12 months of OPT used`} variant="pre" />
      <p className="auth-small">
        <strong>{leftText}</strong> at the same degree level. Part-time counts as half. Your EAD card shows your real end date.
      </p>
    </section>
  );
}

// "Where things stand" when no OPT or STEM OPT period is counted.
export function ScheduleStandingCard({
  periods,
  today,
  programEnd,
}: {
  periods: AuthorizationPeriodWithJobs[];
  today: CalendarDay;
  programEnd: CalendarDay | null;
}) {
  const active = (type: string) => periods.find((p) => p.type === type && periodStatus(p, today) === "running");
  const cpt = active("cpt");
  const pre = active("pre_completion_opt");
  const schedule = (p: AuthorizationPeriodWithJobs) => (p.workSchedule ? SCHEDULE_TEXT[p.workSchedule].toLowerCase() : null);
  let rightNow = "No active period";
  if (cpt) rightNow = [cpt.employer ? `On CPT: ${cpt.employer}` : "On CPT", schedule(cpt)].filter(Boolean).join(", ");
  else if (pre) rightNow = ["On pre-completion OPT", schedule(pre)].filter(Boolean).join(", ");
  const hasCpt = periods.some((p) => p.type === "cpt");
  const hasPre = periods.some((p) => p.type === "pre_completion_opt");
  const counter = hasCpt && hasPre ? "None for CPT or pre-completion OPT" : hasCpt ? "None for CPT" : "None for pre-completion OPT";
  return (
    <section className="panel auth-standing" aria-labelledby="auth-standing-title">
      <h2 id="auth-standing-title">Where things stand</h2>
      <dl className="auth-rows">
        <div>
          <dt>Right now</dt>
          <dd>{rightNow}</dd>
        </div>
        <div>
          <dt>Unemployment counter</dt>
          <dd>{counter}</dd>
        </div>
        {programEnd && (
          <div>
            <dt>Program {tense("ends", programEnd, today)}</dt>
            <dd>{formatLegalDay(programEnd)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
