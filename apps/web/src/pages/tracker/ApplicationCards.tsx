import { daysSince, type ApplicationListItem } from "@dogear/shared";
import { rememberOpener } from "../../lib/focus-return";
import { Link, useLocation } from "react-router";
import { formatDaysAgo } from "../../lib/dates";
import { formatInterviewTime, upcomingNextInterview } from "../../lib/interviews";
import { STATUS_LABELS } from "../../lib/labels";
import { peopleCountLabel } from "../../lib/outreach";

// The Table view on phone and tablet (responsive slice 2): one card per job
// instead of a seven-column table, which does not fit beside the rail. Each
// card is one link to the same job drawer. The key date is the upcoming
// interview, else when it was last updated. Everything else the table shows
// (source, follow-up, changing the status) is in the drawer.
export function ApplicationCards({ applications, now }: { applications: ApplicationListItem[]; now: Date }) {
  const { search } = useLocation();
  return (
    <ul className="job-cards" aria-label="Jobs">
      {applications.map((a) => {
        const next = upcomingNextInterview(a, now);
        return (
          <li key={a.id}>
            <Link
              to={{ pathname: `/tracker/${a.id}`, search }}
              className="job-card"
              data-focus-key={`row:${a.id}`}
              onClick={() => rememberOpener(`row:${a.id}`)}
            >
              <span className="job-card-top">
                <span className="job-card-role">{a.roleTitle}</span>
                <span className={`status-pill status-pill--${a.currentStatus}`}>{STATUS_LABELS[a.currentStatus]}</span>
              </span>
              <span className="job-card-company">{a.company}</span>
              <span className="job-card-date">
                {next ? (
                  <>
                    Interview <time dateTime={next.scheduledAt}>{formatInterviewTime(next.scheduledAt, now)}</time>
                  </>
                ) : (
                  `Updated ${formatDaysAgo(daysSince(a.lastActivityAt, now))}`
                )}
                {a.peopleCount > 0 && ` · ${peopleCountLabel(a.peopleCount)}`}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
