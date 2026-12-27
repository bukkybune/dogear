import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ACTIVITY_RANGES, activitySeries, activitySummary, type ActivityRange } from "@dogear/shared";
import { Chart, type ChartSeries } from "../../components/Chart";
import { api } from "../../lib/api";
import { localDay } from "../../lib/dates";
import { activityAriaLabel } from "../../lib/home-view";
import { queryKeys } from "../../lib/query";
import { useNow } from "../../lib/use-now";

// Home's Activity card: grouped bars (Saved, Applied, Interviews, always in
// that order) over this week, this month or all time, from GET /activity
// (timestamps only), bucketed in the user's own days. With no activity at
// all it shows the chart's shape (the ghost) and a dimmed, disabled switch,
// and no sentence.

const RANGE_LABELS: Record<ActivityRange, string> = { week: "Week", month: "Month", all: "All" };

// `defaultRange`: Week on Home, Month on Analytics. `className` places the
// card in its page's grid.
export function ActivityCard({ defaultRange = "week", className = "home-activity" }: { defaultRange?: ActivityRange; className?: string }) {
  const headingId = useId();
  const [range, setRange] = useState<ActivityRange>(defaultRange);
  const now = useNow();
  const today = localDay(now);
  const activity = useQuery({ queryKey: queryKeys.activity, queryFn: () => api.getActivity() });

  const series = activity.data ? activitySeries(activity.data, range, { now, today, toDay: (iso) => localDay(new Date(iso)) }) : null;
  // The ghost while loading too, so nothing flashes; real once there is data.
  const ghost = !series?.hasActivity;
  const summary = series ? activitySummary(range, series.totals) : "";
  const bars: ChartSeries[] = series
    ? [
        { key: "saved", label: "Saved", values: series.points.map((p) => p.saved) },
        { key: "applied", label: "Applied", values: series.points.map((p) => p.applied) },
        { key: "interviews", label: "Interviews", values: series.points.map((p) => p.interviews) },
      ]
    : [];

  return (
    <section className={`${className} panel`} aria-labelledby={headingId}>
      <div className="activity-head">
        <h2 id={headingId} className="home-card-title">
          Activity
        </h2>
        <div className={`chart-switch${ghost ? " chart-switch--dim" : ""}`} role="group" aria-label="Range">
          {ACTIVITY_RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={range === r} disabled={ghost} onClick={() => setRange(r)}>
              {RANGE_LABELS[r]}
            </button>
          ))}
        </div>
      </div>
      {activity.isError ? (
        <p className="muted">Could not load your activity. Reload the page to try again.</p>
      ) : ghost ? (
        <div className="chart-ghost">
          <Chart kind="bars" labels={[]} series={[]} ariaLabel="Activity chart, nothing yet" ghost />
        </div>
      ) : (
        <Chart
          kind="bars"
          labels={series!.points.map((p) => p.label)}
          series={bars}
          ariaLabel={activityAriaLabel(range, series!.points)}
          summary={summary}
        />
      )}
    </section>
  );
}
