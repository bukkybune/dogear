import { useId } from "react";
import { Link } from "react-router";
import type { CalendarDay, TodayResult } from "@dogear/shared";
import { TODAY_TAGS, todayLine, todayTitle } from "../../lib/home-view";
import { rememberOpener } from "../../lib/focus-return";

// The marker that makes the drawer return to Home when it closes.
export const FROM_HOME = { from: "home" } as const;

// "Today": follow-ups due, interviews soon, jobs waiting at Saved. Each row is
// one link that opens its job.
export function TodayCard({
  result,
  today,
  now,
  loading,
  failed,
  noJobs,
}: {
  result: TodayResult;
  today: CalendarDay;
  now: Date;
  loading: boolean;
  failed: boolean;
  // No jobs at all yet: the card shows its shape (a dashed empty state).
  noJobs: boolean;
}) {
  const headingId = useId();
  return (
    <section className="home-today panel" aria-labelledby={headingId}>
      <h2 id={headingId} className="home-card-title">
        Today
      </h2>
      {loading ? (
        <p className="muted" role="status">
          Loading…
        </p>
      ) : failed ? (
        <p className="muted">Could not load your jobs. Reload the page to try again.</p>
      ) : noJobs && result.rows.length === 0 ? (
        <p className="home-ghost">Follow-ups, interviews and saved jobs that need you will show up here.</p>
      ) : result.rows.length === 0 ? (
        <p className="muted">Nothing needs you today.</p>
      ) : (
        <ul className="today-list">
          {result.rows.map((row) => (
            <li key={row.key}>
              <Link
                className="today-row"
                to={`/tracker/${row.applicationId}`}
                state={FROM_HOME}
                data-focus-key={`today:${row.key}`}
                onClick={() => rememberOpener(`today:${row.key}`)}
              >
                {/* Spaces between the parts, so the link's name reads as words. */}
                <span className={`today-tag today-tag--${row.kind}`}>{TODAY_TAGS[row.kind]}</span>{" "}
                <span className="today-text">
                  <span className="today-title">{todayTitle(row)}</span>{" "}
                  <span className="today-line">{todayLine(row, today, now)}</span>
                </span>
                <svg className="today-chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
                  <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!loading && !failed && (result.moreOther > 0 || result.moreSaved > 0) && (
        <p className="today-more">
          {result.moreOther > 0 && <Link to="/calendar?view=agenda">{`${result.moreOther} more in the Calendar`}</Link>}
          {result.moreSaved > 0 && (
            <Link to="/tracker?status=saved">{result.moreSaved === 1 ? "1 more saved job" : `${result.moreSaved} more saved jobs`}</Link>
          )}
        </p>
      )}
    </section>
  );
}
