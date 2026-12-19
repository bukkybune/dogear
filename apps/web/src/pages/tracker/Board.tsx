import { useEffect, useMemo, useRef, useState } from "react";
import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { Link, useLocation } from "react-router";
import {
  APPLICATION_STATUSES,
  daysSince,
  isNoReply,
  type ApplicationListItem,
  type ApplicationStatus,
} from "@dogear/shared";
import { groupByStatus } from "../../lib/board";
import { createClickGuard, dragStartsFrom } from "../../lib/drag-guards";
import { formatInterviewTime, upcomingNextInterview } from "../../lib/interviews";
import { CLOSE_REASON_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";

// The board (mockup): one column per status, cards in activity order. The
// keyboard path is each card's status <select>; drag and drop (Pragmatic
// drag and drop, the browser's native dragging) is added on top of these
// columns and cards, never instead of them. Both paths call the same onMove.

const CARD = "board-card"; // drag data type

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
  const clickGuard = useMemo(() => createClickGuard(), []);

  // The latest list and handler, for the long-lived drop monitor below.
  const latest = useRef({ applications, onMove });
  latest.current = { applications, onMove };

  // A card dropped on a column: the same move as the select (optimistic,
  // rolled back on error, then the Undo toast). Same column: nothing sent.
  useEffect(
    () =>
      monitorForElements({
        canMonitor: ({ source }) => source.data.type === CARD,
        onDrop: ({ source, location }) => {
          clickGuard.dragEnded();
          const target = location.current.dropTargets[0]?.data.status as ApplicationStatus | undefined;
          const application = latest.current.applications.find((a) => a.id === source.data.id);
          if (target && application) latest.current.onMove(application, target);
        },
      }),
    [clickGuard],
  );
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
      {columns.map((status) => (
        <BoardColumn
          key={status}
          status={status}
          cards={groups.get(status) ?? []}
          now={now}
          onMove={moveWithSelect}
          clickGuard={clickGuard}
        />
      ))}
    </div>
  );
}

type ClickGuard = ReturnType<typeof createClickGuard>;

function BoardColumn({
  status,
  cards,
  now,
  onMove,
  clickGuard,
}: {
  status: ApplicationStatus;
  cards: ApplicationListItem[];
  now: Date;
  onMove: (application: ApplicationListItem, target: ApplicationStatus) => void;
  clickGuard: ClickGuard;
}) {
  const ref = useRef<HTMLElement>(null);
  const [isOver, setIsOver] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return dropTargetForElements({
      element,
      getData: () => ({ status }),
      canDrop: ({ source }) => source.data.type === CARD,
      onDragEnter: () => setIsOver(true),
      onDragLeave: () => setIsOver(false),
      onDrop: () => setIsOver(false),
    });
  }, [status]);

  return (
    <section
      ref={ref}
      className="board-column"
      data-column={status}
      data-drop-over={isOver || undefined}
      aria-labelledby={`column-${status}`}
    >
      <h2 id={`column-${status}`} className="board-column-title">
        {STATUS_LABELS[status]} <span className="board-column-count">· {cards.length}</span>
      </h2>
      {cards.length === 0 ? (
        <p className="board-empty">Nothing yet</p>
      ) : (
        <ul className="board-cards">
          {cards.map((application) => (
            <li key={application.id}>
              <BoardCard application={application} now={now} onMove={onMove} clickGuard={clickGuard} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function BoardCard({
  application: a,
  now,
  onMove,
  clickGuard,
}: {
  application: ApplicationListItem;
  now: Date;
  onMove: (application: ApplicationListItem, target: ApplicationStatus) => void;
  clickGuard?: ClickGuard;
}) {
  const { search } = useLocation();
  const ref = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return combine(
      draggable({
        element,
        // Never from the select, the role link, or another control.
        canDrag: ({ input }) => dragStartsFrom(document.elementFromPoint(input.clientX, input.clientY)),
        getInitialData: () => ({ type: CARD, id: a.id, status: a.currentStatus }),
        // The browser snapshots the card right after this: lift it for the
        // snapshot (tilt and shadow), then leave a placeholder behind.
        onGenerateDragPreview: () => element.classList.add("board-card--preview"),
        onDragStart: () => {
          element.classList.remove("board-card--preview");
          setDragging(true);
        },
        onDrop: () => setDragging(false),
      }),
    );
  }, [a.id, a.currentStatus]);
  const days = daysSince(a.lastActivityAt, now);
  const next = upcomingNextInterview(a, now);
  const activity = days === 0 ? "today" : `${days}d`;

  return (
    <article
      ref={ref}
      className={dragging ? "board-card board-card--dragging" : "board-card"}
      data-card-id={a.id}
      data-status={a.currentStatus}
    >
      <Link
        to={{ pathname: `/tracker/${a.id}`, search }}
        className="board-card-role"
        // The card is what drags; the link must not start its own URL drag.
        draggable={false}
        onClick={(event) => {
          // The click some browsers fire on release after a drop.
          if (clickGuard?.shouldBlockClick()) event.preventDefault();
        }}
      >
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
