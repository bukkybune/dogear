import { Link } from "react-router";
import { tense, type CalendarDay } from "@dogear/shared";
import { daysLeftText, formatLegalDay, LEVEL_TEXT, LEVEL_TONE } from "../../lib/authorization-view";
import type { OptBar, OptBarTick } from "../../lib/home-view";
import { ToneTag } from "../authorization/parts";

// The Home OPT bar, in one of two states chosen by whether you are working
// today (the Authorization page's own employedToday). The numbers are the
// Authorization page's; this only lays them out.
export function OptBarCard({ bar, today }: { bar: OptBar; today: CalendarDay }) {
  // Color never carries the meaning alone: the warning word is shown.
  const word = bar.level !== "calm" && bar.level !== "unknown" && <ToneTag tone={LEVEL_TONE[bar.level]!}>{LEVEL_TEXT[bar.level]}</ToneTag>;
  const ends = bar.endDate ? `${bar.label} ${tense("ends", bar.endDate, today)} ${formatLegalDay(bar.endDate)}` : null;
  const authorizationLink = bar.needsAuthorizationLink && (
    <Link className="opt-bar-link" to="/authorization">
      Open Authorization
    </Link>
  );

  if (bar.working) {
    const [first, ...rest] = bar.employers;
    const working = first ? `Working at ${first}${rest.length ? ` and ${rest.length} more` : ""}` : "Working";
    return (
      <section className="home-opt panel" aria-label={bar.label}>
        <div className="opt-bar-head">
          <p className="opt-bar-headline">{working}</p>
          <p className="opt-bar-aside">
            {ends && bar.endDate ? <Pair first={ends} second={`· ${daysLeftText(bar.endDate, today)}`} /> : "No end date saved"}
          </p>
        </div>
        {bar.passedPercent !== null && <Bar percent={bar.passedPercent} variant="passed" ticks={[]} />}
        <p className="opt-bar-quiet">
          {bar.used !== null
            ? `Unemployment days used so far: ${bar.used} of ${bar.limit}`
            : `Unemployment days used so far: ${bar.stemUsed ?? 0} on STEM OPT. The days before it are unknown.`}
          {word && <> {word}</>}
        </p>
        {authorizationLink && <p className="opt-bar-meta">{authorizationLink}</p>}
        <p className="opt-bar-dso">Estimate, confirm with your DSO.</p>
      </section>
    );
  }

  const headline =
    bar.used !== null ? (
      <Pair first={`${bar.used} of ${bar.limit} unemployment days used`} second={`· ${bar.left} left`} />
    ) : (
      <Pair first={`${bar.stemUsed ?? 0} days used on STEM OPT so far`} second="· days left unknown" />
    );
  return (
    <section className="home-opt panel" aria-label={bar.label}>
      <div className="opt-bar-head">
        <p className="opt-bar-headline">{headline}</p>
        {word}
      </div>
      <Bar percent={bar.usedPercent} variant="used" ticks={bar.ticks} />
      <p className="opt-bar-meta">
        <span>{ends ?? "No end date saved"}</span>
        {authorizationLink}
      </p>
      <p className="opt-bar-dso">Every calendar day counts. This is an estimate, confirm with your DSO.</p>
    </section>
  );
}

// Before any authorization period exists (module shown): the card's shape,
// with no number (the limit is not known yet), an empty bar and "Set up".
export function OptPlaceholder() {
  return (
    <section className="home-opt home-opt--ghost panel" aria-label="Unemployment days">
      <div className="opt-bar-head">
        <p className="opt-bar-headline">Unemployment days</p>
        <Link className="opt-bar-link" to="/authorization">
          Set up
        </Link>
      </div>
      <Bar percent={0} variant="used" ticks={[]} />
      <p className="opt-bar-dso">Every calendar day counts. This is an estimate, confirm with your DSO.</p>
    </section>
  );
}

// Two parts of a line; the second never breaks inside ("· 78 left" stays
// together), so a narrow screen wraps before the dot, never before "left".
function Pair({ first, second }: { first: string; second: string }) {
  return (
    <>
      {first} <span className="nowrap">{second}</span>
    </>
  );
}

// A slim bar. Positions are SVG attributes in percent (no inline styles):
// the fill, and the ticks with their day numbers under them.
function Bar({ percent, variant, ticks }: { percent: number; variant: "used" | "passed"; ticks: OptBarTick[] }) {
  return (
    <svg className="opt-bar-svg" width="100%" height={ticks.length ? 40 : 12} aria-hidden="true" focusable="false">
      <rect className="opt-bar-track" x="0" y="1" width="100%" height="10" rx="5" />
      {percent > 0 && <rect className={`opt-bar-fill opt-bar-fill--${variant}`} x="0" y="1" width={`${percent}%`} height="10" rx="5" />}
      {ticks.map((tick) => (
        <g key={tick.day}>
          <line className="opt-bar-tick" x1={`${tick.percent}%`} x2={`${tick.percent}%`} y1="0" y2="16" />
          <text className="opt-bar-tick-label" x={`${tick.percent}%`} y="34" textAnchor={tick.percent > 92 ? "end" : "middle"}>
            {tick.day}
          </text>
        </g>
      ))}
    </svg>
  );
}
