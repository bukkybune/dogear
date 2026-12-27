import { useId } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { appliedSince, percentText, stageBars, type ActivityResponse, type AnalyticsSummary, type AuthorizationResponse } from "@dogear/shared";
import { Donut } from "../components/Donut";
import { LEVEL_TEXT, LEVEL_TONE } from "../lib/authorization-view";
import { localDay } from "../lib/dates";
import { optBarModel } from "../lib/home-view";
import { useNow } from "../lib/use-now";
import { ToneTag } from "./authorization/parts";
import { PageHeader } from "../layout/PageHeader";
import { api } from "../lib/api";
import { STATUS_LABELS } from "../lib/labels";
import { useMe } from "../lib/me";
import { queryKeys } from "../lib/query";
import { ActivityCard } from "./home/ActivityCard";

// Analytics: Activity (Month by default), Jobs by stage, Outreach, and Work
// authorization (only while the module is shown). Counts come from GET
// /analytics/summary (counts only). Every card shows its shape when there
// is nothing yet. No sentences of explanation.

const EMPTY: AnalyticsSummary = {
  byStatus: { saved: 0, applied: 0, screen: 0, interview: 0, offer: 0, closed: 0 },
  everApplied: 0,
  reachedScreenOrLater: 0,
  reachedInterviewOrLater: 0,
  people: 0,
  touches: 0,
  appliedWithPerson: 0,
  optFit: { yes: 0, no: 0, unknown: 0 },
  sponsorship: { yes: 0, no: 0, unknown: 0 },
};

const jobs = (n: number) => (n === 1 ? "1 job" : `${n} jobs`);

export function AnalyticsPage() {
  const me = useMe();
  const authorizationShown = me.data?.profile?.authorizationEnabled === true;
  const query = useQuery({ queryKey: queryKeys.analytics, queryFn: () => api.getAnalyticsSummary() });
  // The cards keep their shape while loading (all zeros).
  const summary = query.data ?? EMPTY;

  return (
    <div className="analytics-page">
      <PageHeader title="Analytics" />
      {query.isError && <p className="muted">Could not load your numbers. Reload the page to try again.</p>}
      <div className="analytics-grid">
        <ActivityCard defaultRange="month" className="analytics-activity" />
        <StagesCard summary={summary} />
        <OutreachCard summary={summary} />
        {authorizationShown && <WorkAuthorizationCard summary={summary} />}
      </div>
    </div>
  );
}

function StagesCard({ summary }: { summary: AnalyticsSummary }) {
  const headingId = useId();
  const rows = stageBars(summary.byStatus);
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  return (
    <section className="analytics-stages panel" aria-labelledby={headingId}>
      <div className="analytics-card-head">
        <h2 id={headingId} className="home-card-title">
          Jobs by stage
        </h2>
        <span className="analytics-stage-total">{jobs(total)}</span>
      </div>
      <ul className="analytics-stage-list">
        {rows.map((row) => (
          <li key={row.status} className="analytics-stage-row">
            <span className="analytics-stage-label">{STATUS_LABELS[row.status]}</span>
            <svg className="analytics-stage-bar" width="100%" height="12" aria-hidden="true" focusable="false">
              <rect className="analytics-stage-track" x="0" y="0" width="100%" height="12" rx="6" />
              <rect className={`analytics-stage-fill analytics-stage-fill--${row.status}`} x="0" y="0" width={`${row.width * 100}%`} height="12" rx="6" />
            </svg>
            <span className={row.count === 0 ? "analytics-stage-count analytics-stage-count--zero" : "analytics-stage-count"}>{row.count}</span>
          </li>
        ))}
      </ul>
      <div className="analytics-rates">
        <Rate part={summary.reachedScreenOrLater} total={summary.everApplied} words="reached a screen or later" />
        <Rate part={summary.reachedInterviewOrLater} total={summary.everApplied} words="reached an interview" />
      </div>
    </section>
  );
}

// "50%  reached a screen or later · 6 of 12 applied": the percent never alone.
function Rate({ part, total, words }: { part: number; total: number; words: string }) {
  return (
    <p className="analytics-rate">
      <span className={total === 0 ? "analytics-rate-percent analytics-rate-percent--zero" : "analytics-rate-percent"}>{percentText(part, total)}</span>{" "}
      {/* The dot stays with the words; the count never splits across lines. */}
      <span className="analytics-rate-text">
        <span className="analytics-rate-words">{words} ·</span>{" "}
        <span className="analytics-rate-count">
          {part} of {total} applied
        </span>
      </span>
    </p>
  );
}

function OutreachCard({ summary }: { summary: AnalyticsSummary }) {
  const headingId = useId();
  // A touch is any logged contact: a connection request, a message, an
  // email or a call, so the tile says "Touches logged".
  const tiles = [
    { number: String(summary.people), label: "People added" },
    { number: String(summary.touches), label: "Touches logged" },
    {
      number: percentText(summary.appliedWithPerson, summary.everApplied),
      label: (
        <>
          of applied jobs have a person added ·{" "}
          <span className="nowrap">
            {summary.appliedWithPerson} of {summary.everApplied}
          </span>
        </>
      ),
    },
  ];
  return (
    <section className="analytics-outreach panel" aria-labelledby={headingId}>
      <h2 id={headingId} className="home-card-title">
        Outreach
      </h2>
      <ul className="analytics-tiles">
        {tiles.map((tile, i) => (
          <li key={i} className="analytics-tile">
            <span className="analytics-tile-number">{tile.number}</span> <span className="analytics-tile-label">{tile.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WorkAuthorizationCard({ summary }: { summary: AnalyticsSummary }) {
  const headingId = useId();
  // The same data and helpers as Home's OPT bar (optBarModel) and the
  // Activity chart (GET /activity): no new calculation.
  const authorization = useQuery({ queryKey: queryKeys.authorization, queryFn: () => api.getAuthorization() });
  const activity = useQuery({ queryKey: queryKeys.activity, queryFn: () => api.getActivity() });
  const segments = (counts: AnalyticsSummary["optFit"]) => [
    { key: "yes", label: "Yes", value: counts.yes },
    { key: "no", label: "No", value: counts.no },
    { key: "unknown", label: "Unknown", value: counts.unknown },
  ];
  return (
    <section className="analytics-auth panel" aria-labelledby={headingId}>
      <h2 id={headingId} className="home-card-title">
        Work authorization
      </h2>
      {authorization.data && <AuthorizationTiles authorization={authorization.data} activity={activity.data} />}
      <div className="donut-pair">
        <Donut title="Open to OPT" segments={segments(summary.optFit)} />
        <Donut title="Sponsorship" segments={segments(summary.sponsorship)} />
      </div>
    </section>
  );
}

// The top row of the Work authorization card. Tile 1 is Home's OPT bar
// (optBarModel: the same numbers, warning word and hidden states); tile 2
// counts jobs first applied on or after the current period's start (the
// Applied line's rule, in the user's days). No period ever: two dashed
// placeholders. A period not running (Home hides its bar): no tiles.
function AuthorizationTiles({ authorization, activity }: { authorization: AuthorizationResponse; activity: ActivityResponse | undefined }) {
  const now = useNow();
  const today = localDay(now);
  if (authorization.periods.length === 0) {
    return (
      <>
        <div className="analytics-auth-tiles">
          <div className="analytics-auth-tile analytics-auth-tile--empty">
            <span className="auth-tile-number auth-tile-number--empty">—</span>{" "}
            <Link className="opt-bar-link" to="/authorization">
              Set up
            </Link>
          </div>
          <div className="analytics-auth-tile analytics-auth-tile--empty">
            <span className="auth-tile-number auth-tile-number--empty">—</span>
          </div>
        </div>
        <hr className="analytics-divider" />
      </>
    );
  }
  const bar = optBarModel(authorization, today);
  if (!bar) return null;
  const word = bar.level !== "calm" && bar.level !== "unknown" && <ToneTag tone={LEVEL_TONE[bar.level]!}>{LEVEL_TEXT[bar.level]}</ToneTag>;
  const since = activity ? appliedSince(activity, bar.startDate, (iso) => localDay(new Date(iso))) : 0;
  return (
    <>
      <div className="analytics-auth-tiles">
        <div className="analytics-auth-tile">
          <span className={bar.used === null ? "auth-tile-number auth-tile-number--empty" : "auth-tile-number"}>
            {bar.used === null ? "—" : percentText(bar.used, bar.limit)}
          </span>{" "}
          <span className="auth-tile-label">
            {bar.used === null ? `${bar.stemUsed ?? 0} days used on STEM OPT so far` : `${bar.used} of ${bar.limit} unemployment days used`}
          </span>
          <svg className="auth-tile-bar" width="100%" height="6" aria-hidden="true" focusable="false">
            <rect className="opt-bar-track" x="0" y="0" width="100%" height="6" rx="3" />
            <rect className="auth-tile-fill" x="0" y="0" width={`${bar.usedPercent}%`} height="6" rx="3" />
          </svg>
          {word}
          {bar.needsAuthorizationLink && (
            <Link className="opt-bar-link" to="/authorization">
              Open Authorization
            </Link>
          )}
        </div>
        <div className="analytics-auth-tile">
          <span className="auth-tile-number">{since}</span>{" "}
          <span className="auth-tile-label">applications since your {bar.label} started</span>
        </div>
      </div>
      <hr className="analytics-divider" />
    </>
  );
}
