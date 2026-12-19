import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router";
import {
  APPLICATION_STATUSES,
  daysSince,
  isNoReply,
  type ApplicationListItem,
  type ApplicationStatus,
} from "@dogear/shared";
import { groupByStatus } from "../../lib/board";
import { formatInterviewTime, upcomingNextInterview } from "../../lib/interviews";
import { CLOSE_REASON_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";

// The board (mockup): one column per status, cards in activity order. The
// keyboard path is each card's status <select>; drag and drop is added on
// top of these columns and cards, never instead of them.

type MoveFn = (application: ApplicationListItem, target: ApplicationStatus) => boolean;

export function Board({
  applications,
  columns,
  now,
  onMove,
  onLeftList,
}: {
  applications: ApplicationListItem[];
  columns: ApplicationStatus[];
  now: Date;
  onMove: MoveFn;
  // Called when a card moved with its select is no longer shown (filtered
  // out or its column hidden), so the page can move focus somewhere sensible.
  onLeftList: () => void;
}) {
  const groups = groupByStatus(applications, columns);
  const boardRef = useRef<HTMLDivElement>(null);
  // After a keyboard move, follow the card to its new column.
  const followFocus = useRef<{ id: string; status: ApplicationStatus; until: number } | null>(null);

  useEffect(() => {
    const follow = followFocus.current;
    if (!follow) return;
    if (Date.now() > follow.until) {
      followFocus.current = null; // the move failed and rolled back, or never landed
      return;
    }
    const card = boardRef.current?.querySelector<HTMLElement>(`[data-card-id="${follow.id}"]`);
    if (!card) {
      followFocus.current = null;
      onLeftList();
      return;
    }
    if (card.dataset.status !== follow.status) return; // not moved yet: wait for the next render
    followFocus.current = null;
    card.querySelector<HTMLSelectElement>("select")?.focus();
  }, [applications, onLeftList]);

  function moveWithSelect(application: ApplicationListItem, target: ApplicationStatus) {
    if (onMove(application, target)) {
      followFocus.current = { id: application.id, status: target, until: Date.now() + 5000 };
    }
  }

  return (
    <div ref={boardRef} className="board" aria-label="Board">
      {columns.map((status) => {
        const cards = groups.get(status) ?? [];
        return (
          <section key={status} className="board-column" data-column={status} aria-labelledby={`column-${status}`}>
            <h2 id={`column-${status}`} className="board-column-title">
              {STATUS_LABELS[status]} <span className="board-column-count">· {cards.length}</span>
            </h2>
            {cards.length === 0 ? (
              <p className="board-empty">Nothing yet</p>
            ) : (
              <ul className="board-cards">
                {cards.map((application) => (
                  <li key={application.id}>
                    <BoardCard application={application} now={now} onMove={moveWithSelect} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function BoardCard({
  application: a,
  now,
  onMove,
}: {
  application: ApplicationListItem;
  now: Date;
  onMove: (application: ApplicationListItem, target: ApplicationStatus) => void;
}) {
  const { search } = useLocation();
  const days = daysSince(a.lastActivityAt, now);
  const next = upcomingNextInterview(a, now);
  const activity = days === 0 ? "today" : `${days}d`;

  return (
    <article className="board-card" data-card-id={a.id} data-status={a.currentStatus}>
      <Link to={{ pathname: `/tracker/${a.id}`, search }} className="board-card-role">
        {a.roleTitle}
      </Link>
      <p className="board-card-company">{a.company}</p>
      <p className="board-card-tags">
        <span className="tag tag-sage" title={`Last activity ${days === 0 ? "today" : `${days} days ago`}`}>
          {a.source ? `${SOURCE_LABELS[a.source]} · ${activity}` : activity}
        </span>
        {next && (
          <span className="tag tag-interview">
            <time dateTime={next.scheduledAt}>{formatInterviewTime(next.scheduledAt, now)}</time>
          </span>
        )}
        {a.closedReason && <span className="tag tag-closed">{CLOSE_REASON_LABELS[a.closedReason]}</span>}
        {isNoReply(a, now) && <span className="tag tag-quiet">No reply</span>}
      </p>
      {/* The keyboard (and touch) path: move without dragging. */}
      <select
        className="status-select board-card-select"
        value={a.currentStatus}
        aria-label={`Status for ${a.roleTitle} at ${a.company}`}
        onChange={(e) => onMove(a, e.target.value as ApplicationStatus)}
      >
        {APPLICATION_STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABELS[s]}
          </option>
        ))}
      </select>
    </article>
  );
}
