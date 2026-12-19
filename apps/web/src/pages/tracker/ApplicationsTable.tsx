import { APPLICATION_STATUSES, daysSince, isGhosted, type ApplicationListItem, type ApplicationStatus } from "@dogear/shared";
import { Link, useLocation } from "react-router";
import { formatDay, formatDaysAgo } from "../../lib/dates";
import { CLOSE_REASON_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";

export function ApplicationsTable({
  applications,
  onChangeStatus,
  now = new Date(),
}: {
  applications: ApplicationListItem[];
  onChangeStatus: (application: ApplicationListItem, status: ApplicationStatus) => void;
  now?: Date;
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
            <th scope="col">Last activity</th>
            <th scope="col">Follow up</th>
          </tr>
        </thead>
        <tbody>
          {applications.map((a) => (
            <tr key={a.id}>
              <th scope="row" className="jobs-role">
                {/* A real link: keyboard, middle-click, and "open in new tab" all work. */}
                <Link to={{ pathname: `/tracker/${a.id}`, search }}>{a.roleTitle}</Link>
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
              <td>
                {formatDaysAgo(daysSince(a.lastActivityAt, now))}
                {isGhosted(a, now) && <span className="tag tag-quiet">No reply yet</span>}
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
