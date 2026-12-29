import {
  AUTHORIZATION_RULES,
  addDays,
  countingJobs,
  leftWithStem,
  optSummary,
  showStemTotal,
  stemSummary,
  stemWarningLevel,
  stemWindow,
  tense,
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

// While the counted period has no jobs, the most likely reason for a high
// number is jobs not added yet, so the red line says so first.
const OverNote = ({ limit, noJobs }: { limit: number; noJobs: boolean }) => (
  <p className="auth-small auth-over">
    {noJobs
      ? `Your entries show more than ${limit} days. If you had jobs, add them. If not, talk to your DSO now.`
      : `Your entries show more than ${limit} days. Talk to your DSO now.`}
  </p>
);

// "No jobs added yet" (docs/mockups/Authorization · OPT, no jobs yet): for a
// counted period that has started and has no jobs. The number stays as is.
function NoJobsBlock({ onAddJobs }: { onAddJobs: () => void }) {
  return (
    <section className="auth-nojobs" aria-labelledby="auth-nojobs-title">
      <h3 id="auth-nojobs-title">No jobs added yet</h3>
      <p className="auth-small">Every day counts until you add the jobs you had. If you didn't work, this number is right.</p>
      <button type="button" className="button-secondary" onClick={onAddJobs}>
        Add my jobs
      </button>
    </section>
  );
}

// "Unemployment days" and "Where things stand", for the current OPT period.
export function SummaryCards({
  period,
  periods,
  today,
  onAddJobs,
}: {
  period: OptPeriod;
  periods: AuthorizationPeriodWithJobs[];
  today: CalendarDay;
  onAddJobs: () => void;
}) {
  const summary = optSummary(period, today, periods);
  const { count } = summary;
  const level = warningLevel(summary, count.employedToday, count.status);
  // No job counts here, logged under this period or another (shared jobs).
  const noJobs = count.status !== "not_started" && countingJobs(period, [period, ...periods]).length === 0;
  // The non-binding nudge: only while no STEM period exists, from 90 days
  // before this OPT ends through its end.
  const window = periods.some((p) => p.type === "stem_opt") ? null : stemWindow(period.endDate, today, period.startDate);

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
        {noJobs && <NoJobsBlock onAddJobs={onAddJobs} />}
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
            {/* "OPT ended" once the end date has passed (the user's day). */}
            <dt>OPT {period.endDate ? tense("ends", period.endDate, today) : "ends"}</dt>
            <dd>{period.endDate ? formatLegalDay(period.endDate) : "End date not set"}</dd>
          </div>
          {window && (
            <div className="auth-row-stack">
              <dt>STEM OPT window</dt>
              <dd>Open now</dd>
              <dd className="auth-row-note">
                If your degree is STEM-eligible, you may be able to apply for the 24-month STEM OPT extension from{" "}
                {formatLegalDay(window.opens)}
                {/* Clamped to the OPT start, the window is not "90 days before". */}
                {period.endDate !== null && window.opens === addDays(period.endDate, -90) ? ", 90 days before your OPT ends" : ""}. Ask your DSO.
              </dd>
            </div>
          )}
        </dl>
        {level === "over" && <OverNote limit={AUTHORIZATION_RULES.opt.unemploymentLimitDays} noJobs={noJobs} />}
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
  onAddJobs,
}: {
  period: StemPeriod;
  periods: AuthorizationPeriodWithJobs[];
  today: CalendarDay;
  onAddOptDays: () => void;
  onAddJobs: () => void;
}) {
  const summary = stemSummary(period, periods, today);
  const { before, count, stemUsed, limit } = summary;
  const level = stemWarningLevel(summary);
  // Counting runs from the OPT start when the OPT's days are included.
  const countingFrom = before.source === "paired_opt" ? before.opt.startDate : period.startDate;
  const noJobs = count.status !== "not_started" && countingJobs(period, [period, ...periods]).length === 0;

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
        {noJobs && <NoJobsBlock onAddJobs={onAddJobs} />}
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
            <dt>STEM OPT {period.endDate ? tense("ends", period.endDate, today) : "ends"}</dt>
            <dd>{period.endDate ? formatLegalDay(period.endDate) : "End date not set"}</dd>
          </div>
        </dl>
        {level === "over" && <OverNote limit={limit} noJobs={noJobs} />}
      </section>
    </div>
  );
}
