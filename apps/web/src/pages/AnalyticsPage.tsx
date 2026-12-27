import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { stageBars, type AnalyticsSummary } from "@dogear/shared";
import { Donut } from "../components/Donut";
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
      <p className="analytics-stage-rate">
        <span className="analytics-stage-rate-number">
          {summary.reachedScreenOrLater} of {summary.everApplied}
        </span>{" "}
        <span className="analytics-stage-rate-words">applied jobs reached a screen or later</span>
      </p>
    </section>
  );
}

function OutreachCard({ summary }: { summary: AnalyticsSummary }) {
  const headingId = useId();
  // A touch is any logged contact: a connection request, a message, an
  // email or a call, so the tile says "Touches logged".
  const tiles = [
    { number: String(summary.people), label: "People added" },
    { number: String(summary.touches), label: "Touches logged" },
    { number: `${summary.appliedWithPerson} of ${summary.everApplied}`, label: "Applied jobs with a person added" },
  ];
  return (
    <section className="analytics-outreach panel" aria-labelledby={headingId}>
      <h2 id={headingId} className="home-card-title">
        Outreach
      </h2>
      <ul className="analytics-tiles">
        {tiles.map((tile) => (
          <li key={tile.label} className="analytics-tile">
            <span className="analytics-tile-number">{tile.number}</span> <span className="analytics-tile-label">{tile.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WorkAuthorizationCard({ summary }: { summary: AnalyticsSummary }) {
  const headingId = useId();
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
      <div className="donut-pair">
        <Donut title="Open to OPT" segments={segments(summary.optFit)} />
        <Donut title="Sponsorship" segments={segments(summary.sponsorship)} />
      </div>
    </section>
  );
}
