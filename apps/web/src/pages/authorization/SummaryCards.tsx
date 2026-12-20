import {
  AUTHORIZATION_RULES,
  leftWithStem,
  optSummary,
  showStemTotal,
  warningLevel,
  type AuthorizationPeriodWithJobs,
  type CalendarDay,
} from "@dogear/shared";
import {
  formatLegalDay,
  LEVEL_TEXT,
  LEVEL_TONE,
  rightNowText,
  stemLimitText,
} from "../../lib/authorization-view";
import { Meter, ToneTag } from "./parts";

type OptPeriod = AuthorizationPeriodWithJobs & { type: "opt" };

// "Unemployment days" and "Where things stand", for the current OPT period.
export function SummaryCards({
  period,
  periods,
  today,
}: {
  period: OptPeriod;
  periods: AuthorizationPeriodWithJobs[];
  today: CalendarDay;
}) {
  const summary = optSummary(period, today);
  const { count } = summary;
  const level = warningLevel(summary, count.employedToday, count.status);
  const tone = LEVEL_TONE[level];

  return (
    <div className="auth-summary">
      <section className="panel auth-days" aria-labelledby="auth-days-title">
        <h2 id="auth-days-title">Unemployment days</h2>
        <div className="auth-days-figure">
          <p>
            <span className="auth-big-number">{summary.used}</span> of {summary.limit} used
          </p>
          <ToneTag tone="neutral">{summary.over > 0 ? `${summary.over} over` : `${summary.left} left`}</ToneTag>
        </div>
        <Meter value={summary.used} max={summary.limit} label={`${summary.used} of ${summary.limit} days used`} />
        <p className="auth-small">
          {count.status === "not_started"
            ? `Counting starts on ${formatLegalDay(period.startDate)}, weekends included.`
            : `Counting every day from ${formatLegalDay(period.startDate)}, weekends included.`}{" "}
          {/* Only when it matters (an app choice, rules.ts): a STEM period
              exists, or this OPT ends within 120 days. */}
          {showStemTotal(periods, period.endDate, today) && stemLimitText(leftWithStem(summary.used))}
        </p>
      </section>

      <section className="panel auth-standing" aria-labelledby="auth-standing-title">
        <h2 id="auth-standing-title">Where things stand</h2>
        <dl className="auth-rows">
          <div>
            <dt>Right now</dt>
            <dd>{rightNowText(count)}</dd>
          </div>
          <div>
            <dt>Unemployment limit</dt>
            <dd>{tone ? <ToneTag tone={tone}>{LEVEL_TEXT[level]}</ToneTag> : LEVEL_TEXT[level]}</dd>
          </div>
          <div>
            <dt>OPT ends</dt>
            <dd>{period.endDate ? formatLegalDay(period.endDate) : "End date not set"}</dd>
          </div>
        </dl>
        {level === "over" && (
          <p className="auth-small auth-over">
            Your entries show more than {AUTHORIZATION_RULES.opt.unemploymentLimitDays} days. Talk to your DSO now.
          </p>
        )}
      </section>
    </div>
  );
}
