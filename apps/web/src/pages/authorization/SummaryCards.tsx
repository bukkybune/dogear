import {
  AUTHORIZATION_RULES,
  leftWithStem,
  optSummary,
  showStemTotal,
  stemSummary,
  stemWarningLevel,
  stemWindow,
  warningLevel,
  type AuthorizationPeriodWithJobs,
  type CalendarDay,
  type StemWarningLevel,
  type WarningLevel,
} from "@dogear/shared";
import {
  formatLegalDay,
  LEVEL_TEXT,
  LEVEL_TONE,
  rightNowText,
  stemLimitText,
} from "../../lib/authorization-view";
import { Meter, ToneTag, TwoPartMeter } from "./parts";

type OptPeriod = AuthorizationPeriodWithJobs & { type: "opt" };
type StemPeriod = AuthorizationPeriodWithJobs & { type: "stem_opt" };

function LimitValue({ level }: { level: StemWarningLevel }) {
  if (level === "unknown") return <>Unknown until you add your OPT days</>;
  const tone = LEVEL_TONE[level as WarningLevel];
  return tone ? <ToneTag tone={tone}>{LEVEL_TEXT[level]}</ToneTag> : <>{LEVEL_TEXT[level]}</>;
}

const OverNote = ({ limit }: { limit: number }) => (
  <p className="auth-small auth-over">Your entries show more than {limit} days. Talk to your DSO now.</p>
);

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
  // The non-binding nudge: only while no STEM period exists, from 90 days
  // before this OPT ends through its end.
  const window = periods.some((p) => p.type === "stem_opt") ? null : stemWindow(period.endDate, today);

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
              exists, or this OPT ends within 90 days. */}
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
            <dd>
              <LimitValue level={level} />
            </dd>
          </div>
          <div>
            <dt>OPT ends</dt>
            <dd>{period.endDate ? formatLegalDay(period.endDate) : "End date not set"}</dd>
          </div>
          {window && (
            <div className="auth-row-stack">
              <dt>STEM OPT window</dt>
              <dd>Open now</dd>
              <dd className="auth-row-note">
                If your degree is STEM-eligible, you may be able to apply for the 24-month STEM OPT extension from{" "}
                {formatLegalDay(window.opens)}, 90 days before your OPT ends. Ask your DSO.
              </dd>
            </div>
          )}
        </dl>
        {level === "over" && <OverNote limit={AUTHORIZATION_RULES.opt.unemploymentLimitDays} />}
      </section>
    </div>
  );
}

// The same two cards for a current STEM OPT period (docs/mockups/
// Authorization · with STEM OPT, and · STEM, days before unknown). When the
// days before STEM are unknown there is no total and no "left", ever.
export function StemSummaryCards({
  period,
  periods,
  today,
  onAddOptDays,
}: {
  period: StemPeriod;
  periods: AuthorizationPeriodWithJobs[];
  today: CalendarDay;
  onAddOptDays: () => void;
}) {
  const summary = stemSummary(period, periods, today);
  const { before, count, stemUsed, limit } = summary;
  const level = stemWarningLevel(summary);
  // Counting runs from the OPT start when the OPT's days are included.
  const countingFrom = before.source === "paired_opt" ? before.opt.startDate : period.startDate;

  return (
    <div className="auth-summary">
      <section className="panel auth-days" aria-labelledby="auth-days-title">
        <h2 id="auth-days-title">Unemployment days</h2>
        {summary.total !== null ? (
          <>
            <div className="auth-days-figure">
              <p>
                <span className="auth-big-number">{summary.total}</span> of {limit} used
              </p>
              <ToneTag tone="neutral">{summary.over! > 0 ? `${summary.over} over` : `${summary.left} left`}</ToneTag>
            </div>
            <TwoPartMeter before={before.days!} during={stemUsed} max={limit} />
            <p className="auth-small">
              STEM OPT allows {limit} days in total, including the {before.days} you used on OPT. Counting every day from{" "}
              {formatLegalDay(countingFrom)}, weekends included.
            </p>
          </>
        ) : (
          <>
            <div className="auth-days-figure">
              <p>
                <span className="auth-big-number">{stemUsed}</span> days used on STEM OPT so far
              </p>
              <ToneTag tone="neutral">Days left: unknown</ToneTag>
            </div>
            <Meter value={stemUsed} max={limit} label={`${stemUsed} days during STEM OPT; days before it not known`} variant="during" />
            <p className="auth-small">
              STEM OPT allows {limit} days in total, including the days you used on OPT. Add your OPT days to see how many
              you have left.
            </p>
            <button type="button" className="button-secondary auth-days-action" onClick={onAddOptDays}>
              Add your OPT days
            </button>
          </>
        )}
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
            <dd>
              <LimitValue level={level} />
            </dd>
          </div>
          <div>
            <dt>STEM OPT ends</dt>
            <dd>{period.endDate ? formatLegalDay(period.endDate) : "End date not set"}</dd>
          </div>
        </dl>
        {level === "over" && <OverNote limit={limit} />}
      </section>
    </div>
  );
}
