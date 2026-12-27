import { APPLICATION_STATUSES, daysSince, isNoReply, type ApplicationListItem, type ApplicationStatus } from "@dogear/shared";
import { rememberOpener } from "../../lib/focus-return";
import { Link, useLocation } from "react-router";
import { formatDay, formatDaysAgo } from "../../lib/dates";
import { formatInterviewTime, upcomingNextInterview } from "../../lib/interviews";
import { CLOSE_REASON_LABELS, INTERVIEW_TYPE_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";

export function ApplicationsTable({
  applications,
  onChangeStatus,
  now,
}: {
  applications: ApplicationListItem[];
  onChangeStatus: (application: ApplicationListItem, status: ApplicationStatus) => void;
  // Passed in (refreshed every minute by the page) so everything that
  // compares against "now" agrees and a stale list never shows a past
  // interview as next.
  now: Date;
}) {
  const { search } = useLocation();
  return (
    // Scrolls sideways on narrow screens instead of squashing columns.
    <div className="table-scroll">
      <table className="jobs-table">
        <thead>
          <tr>
            <th scope="col">Role</th>
            <th scope="col">Company</th>
            <th scope="col">Status</th>
            <th scope="col">Source</th>
            <th scope="col">Last updated</th>
            <th scope="col">Next interview</th>
            <th scope="col">Follow up</th>
          </tr>
        </thead>
        <tbody>
          {applications.map((a) => (
            <tr key={a.id}>
              <th scope="row" className="jobs-role">
                {/* A real link: keyboard, middle-click, and "open in new tab" all work. */}
                <Link to={{ pathname: `/tracker/${a.id}`, search }} data-focus-key={`row:${a.id}`} onClick={() => rememberOpener(`row:${a.id}`)}>
                  {a.roleTitle}
                </Link>
              </th>
              <td>{a.company}</td>
              <td>
                <select
                  className="status-select"
                  value={a.currentStatus}
                  aria-label={`Status for ${a.roleTitle} at ${a.company}`}
                  onChange={(e) => onChangeStatus(a, e.target.value as ApplicationStatus)}
                >
                  {APPLICATION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
                {a.closedReason && (
                  <span className="tag tag-closed">{CLOSE_REASON_LABELS[a.closedReason]}</span>
                )}
              </td>
              <td>{a.source ? <span className="tag tag-sage">{SOURCE_LABELS[a.source]}</span> : <span className="muted">Not set</span>}</td>
              <td className="cell-wrap">
                {/* Flex with a gap, so the tag never touches the text and
                    drops onto its own line when the column is narrow. */}
                <span className="cell-stack">
                  <span>{formatDaysAgo(daysSince(a.lastActivityAt, now))}</span>
                  {isNoReply(a, now) && <span className="tag tag-quiet">No reply</span>}
                </span>
              </td>
              <td>
                <NextInterviewCell application={a} now={now} />
              </td>
              <td>
                {a.nextFollowUpOn ? (
                  <span className="tag tag-straw">{formatDay(a.nextFollowUpOn, now)}</span>
                ) : (
                  <span className="muted">None</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NextInterviewCell({ application, now }: { application: ApplicationListItem; now: Date }) {
  // The server picked it when the list was fetched; re-check against now.
  const next = upcomingNextInterview(application, now);
  if (!next) return <span className="muted">None</span>;
  return (
    <span className="tag tag-interview" title={INTERVIEW_TYPE_LABELS[next.type]}>
      <time dateTime={next.scheduledAt}>{formatInterviewTime(next.scheduledAt, now)}</time>
    </span>
  );
}
