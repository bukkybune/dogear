import { useEffect, useMemo, useRef, useState } from "react";
import { rememberOpener } from "../../lib/focus-return";
import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { disableNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/element/disable-native-drag-preview";
import { Link, useLocation } from "react-router";
import {
  APPLICATION_STATUSES,
  daysSince,
  isNoReply,
  type ApplicationListItem,
  type ApplicationStatus,
} from "@dogear/shared";
import {
  browserStorage,
  foldable,
  groupByStatus,
  isFolded,
  orderColumns,
  phoneStages,
  readExpanded,
  readPhoneFolds,
  writeExpanded,
  writePhoneFolds,
} from "../../lib/board";
import type { LayoutSize } from "../../lib/breakpoints";
import { formatDay } from "../../lib/dates";
import { createClickGuard, dragStartsFrom } from "../../lib/drag-guards";
import { formatInterviewTime, upcomingNextInterview } from "../../lib/interviews";
import { CLOSE_REASON_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";
import { peopleCountLabel } from "../../lib/outreach";

// The board, "Board D" (docs/mockups/Board D · Trays + rails@1x.png): each
// status is a tray of paper cards; empty columns and Closed fold into slim
// rails. The keyboard path is each card's status control (a native <select>);
// drag and drop (Pragmatic drag and drop, the browser's native dragging) sits
// on top of it. Both call the same onMove. Colors come from the Board D tokens
// in global.css.
//
// By width (responsive slice 2), all laid out by CSS classes (no inline sizes):
// - desktop: as before, trays share the width and empty columns and Closed
//   fold into rails;
// - tablet: every stage is a real column of a fixed width, scrolling sideways
//   inside the board (an empty one says "None yet"), no rails;
// - phone: a list grouped by stage (StageList), empty stages hidden.

const CARD = "board-card"; // drag data type

type MoveFn = (application: ApplicationListItem, target: ApplicationStatus) => boolean;
type ClickGuard = ReturnType<typeof createClickGuard>;

const jobs = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;

export function Board({
  applications,
  columns,
  now,
  onMove,
  onLeftList,
  layout = "desktop",
}: {
  applications: ApplicationListItem[];
  columns: ApplicationStatus[];
  now: Date;
  onMove: MoveFn;
  layout?: LayoutSize;
  // Called when a card moved with its control is no longer on the board
  // (filtered out or its column hidden), so the page can move focus.
  onLeftList: () => void;
}) {
  const groups = groupByStatus(applications, columns);
  const boardRef = useRef<HTMLDivElement>(null);
  const clickGuard = useMemo(() => createClickGuard(), []);

  // Columns the user expanded (remembered in this browser).
  const [expanded, setExpanded] = useState(() => readExpanded(browserStorage()));
  function setColumnExpanded(status: ApplicationStatus, open: boolean) {
    const next = new Set(expanded);
    if (open) next.add(status);
    else next.delete(status);
    setExpanded(next);
    writeExpanded(browserStorage(), next);
  }

  // Rails go to the far right, in the data (not CSS), so DOM and Tab order
  // match the screen. Tablet columns never fold.
  const ordered = orderColumns(
    columns,
    columns.map((status) => layout === "desktop" && isFolded(status, groups.get(status)?.length ?? 0, expanded)),
  );

  // The latest list and handler, for the long-lived drop monitor below.
  const latest = useRef({ applications, onMove });
  latest.current = { applications, onMove };

  // A card dropped on a tray or rail: the same move as the status control
  // (optimistic, rolled back on error, then the Undo toast).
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

  // After a keyboard move, follow the card to its new column. If that column
  // is a folded rail, focus the rail (its label has the new count).
  const followFocus = useRef<{ id: string; status: ApplicationStatus; until: number } | null>(null);
  useEffect(() => {
    const follow = followFocus.current;
    if (!follow) return;
    if (Date.now() > follow.until) {
      followFocus.current = null; // the move failed and rolled back, or never landed
      return;
    }
    const board = boardRef.current;
    const card = board?.querySelector<HTMLElement>(`[data-card-id="${follow.id}"]`);
    if (card) {
      if (card.dataset.status !== follow.status) return; // not moved yet: wait for the next render
      followFocus.current = null;
      card.querySelector<HTMLSelectElement>("select")?.focus();
      return;
    }
    // No card on the board: either its column is folded (the job is still in
    // the list), or it left the list (filtered out, or its column hidden).
    followFocus.current = null;
    const stillListed = latest.current.applications.some((a) => a.id === follow.id);
    const rail = board?.querySelector<HTMLButtonElement>(`[data-rail="${follow.status}"]`);
    if (stillListed && rail) rail.focus();
    else onLeftList();
  }, [applications, onLeftList]);

  function moveWithControl(application: ApplicationListItem, target: ApplicationStatus) {
    if (onMove(application, target)) {
      followFocus.current = { id: application.id, status: target, until: Date.now() + 5000 };
    }
  }

  if (layout === "phone") {
    return (
      <div ref={boardRef} className="stage-list" role="region" aria-label="Board">
        <StageList groups={groups} now={now} onMove={moveWithControl} clickGuard={clickGuard} />
      </div>
    );
  }

  const tablet = layout === "tablet";
  const board = (
    <div ref={boardRef} className={tablet ? "board board--scroll" : "board"} role="region" aria-label="Board">
      {ordered.map(({ status, folded }) => {
        const cards = groups.get(status) ?? [];
        return folded ? (
          <Rail key={status} status={status} count={cards.length} onExpand={() => setColumnExpanded(status, true)} />
        ) : (
          <Tray
            key={status}
            status={status}
            cards={cards}
            now={now}
            onMove={moveWithControl}
            clickGuard={clickGuard}
            onFold={!tablet && foldable(status, cards.length) ? () => setColumnExpanded(status, false) : undefined}
            emptyText={tablet ? "None yet" : undefined}
          />
        );
      })}
    </div>
  );
  // Tablet: the columns scroll sideways inside this frame, with a soft fade
  // on the right as a hint (the page itself never scrolls sideways).
  return tablet ? <div className="board-frame board-frame--scroll">{board}</div> : board;
}

// Phone: one quiet heading per stage that has jobs (a triangle, the name, a
// count pill), folding its list of full-width cards; folds are remembered.
function StageList({
  groups,
  now,
  onMove,
  clickGuard,
}: {
  groups: Map<ApplicationStatus, ApplicationListItem[]>;
  now: Date;
  onMove: (application: ApplicationListItem, target: ApplicationStatus) => void;
  clickGuard: ClickGuard;
}) {
  const [folded, setFolded] = useState(() => readPhoneFolds(browserStorage()));
  function toggle(status: ApplicationStatus) {
    const next = new Set(folded);
    if (next.has(status)) next.delete(status);
    else next.add(status);
    setFolded(next);
    writePhoneFolds(browserStorage(), next);
  }
  return (
    <>
      {phoneStages(groups).map(({ status, jobs: list }) => {
        const open = !folded.has(status);
        const listId = `stage-${status}`;
        return (
          <section key={status} className="stage" data-stage={status}>
            <h2 className="stage-heading">
              <button type="button" className="stage-toggle" aria-expanded={open} aria-controls={listId} onClick={() => toggle(status)}>
                <span className="stage-caret" aria-hidden="true" />
                <span className="stage-name">
                  {STATUS_LABELS[status]}
                  <span className="visually-hidden">, {jobs(list.length)}</span>
                </span>
                <span className="stage-count" aria-hidden="true">
                  {list.length}
                </span>
              </button>
            </h2>
            {open && (
              <ul id={listId} className="stage-cards">
                {list.map((application) => (
                  <li key={application.id}>
                    <BoardCard application={application} now={now} onMove={onMove} clickGuard={clickGuard} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </>
  );
}

// Registers an element as a drop target for cards, except cards already in
// this status (dropping a card on its own column does nothing).
function useDropTarget(status: ApplicationStatus) {
  const ref = useRef<HTMLElement>(null);
  const [isOver, setIsOver] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return dropTargetForElements({
      element,
      getData: () => ({ status }),
      canDrop: ({ source }) => source.data.type === CARD && source.data.status !== status,
      onDragEnter: () => setIsOver(true),
      onDragLeave: () => setIsOver(false),
      onDrop: () => setIsOver(false),
    });
  }, [status]);
  return { ref, isOver };
}

function StatusPill({ status }: { status: ApplicationStatus }) {
  return <span className={`status-pill status-pill--${status}`}>{STATUS_LABELS[status]}</span>;
}

function Tray({
  status,
  cards,
  now,
  onMove,
  clickGuard,
  onFold,
  emptyText = "Nothing yet. Soon.",
}: {
  status: ApplicationStatus;
  cards: ApplicationListItem[];
  now: Date;
  onMove: (application: ApplicationListItem, target: ApplicationStatus) => void;
  clickGuard: ClickGuard;
  onFold?: () => void;
  emptyText?: string;
}) {
  const { ref, isOver } = useDropTarget(status);
  return (
    <section
      ref={ref}
      className="tray"
      data-column={status}
      data-drop-over={isOver || undefined}
      aria-labelledby={`column-${status}`}
    >
      <header className="tray-header">
        <h2 id={`column-${status}`} className="tray-title">
          <StatusPill status={status} />
          <span className="visually-hidden">, {jobs(cards.length)}</span>
        </h2>
        <span className="tray-count" aria-hidden="true">
          {cards.length}
        </span>
        {onFold && (
          <button type="button" className="tray-fold" aria-label={`Fold ${STATUS_LABELS[status]} column`} onClick={onFold}>
            <Chevron direction="left" />
          </button>
        )}
      </header>

      {isOver && <p className="drop-slot">Drop to move to {STATUS_LABELS[status]}</p>}

      {cards.length === 0 ? (
        !isOver && <p className="tray-empty">{emptyText}</p>
      ) : (
        <ul className="tray-cards">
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

function Rail({ status, count, onExpand }: { status: ApplicationStatus; count: number; onExpand: () => void }) {
  const { ref, isOver } = useDropTarget(status);
  return (
    <section ref={ref} className="rail" data-column={status} data-drop-over={isOver || undefined}>
      <button
        type="button"
        className="rail-button"
        data-rail={status}
        // Starts with the visible text (the status and its count).
        aria-label={`${STATUS_LABELS[status]}, ${jobs(count)}, expand column`}
        onClick={onExpand}
      >
        <span className={`rail-bar status-bar--${status}`} aria-hidden="true" />
        {/* The name comes first in the source so the visible text reads in the
            same order as the accessible name; CSS order shows the count above it. */}
        <span className="rail-name" aria-hidden="true">
          {STATUS_LABELS[status]}
        </span>{" "}
        <span className="rail-count" aria-hidden="true">
          {count}
        </span>
        <Chevron direction="right" />
      </button>
    </section>
  );
}

function Chevron({ direction }: { direction: "down" | "right" | "left" }) {
  const rotate = { down: 0, right: -90, left: 90 }[direction];
  return (
    <svg className="chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
      <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" transform={`rotate(${rotate} 6 6)`} />
    </svg>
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
    return draggable({
      element,
      // Never from the status control, the role link, or another control.
      canDrag: ({ input }) => dragStartsFrom(document.elementFromPoint(input.clientX, input.clientY)),
      getInitialData: () => ({ type: CARD, id: a.id, status: a.currentStatus }),
      // No browser ghost image: the card itself lifts in its tray (Board D),
      // and the tray or rail it would land in lights up.
      onGenerateDragPreview: ({ nativeSetDragImage }) => disableNativeDragPreview({ nativeSetDragImage }),
      onDragStart: () => setDragging(true),
      onDrop: () => setDragging(false),
    });
  }, [a.id, a.currentStatus]);

  const days = daysSince(a.lastActivityAt, now);
  const next = upcomingNextInterview(a, now);
  const ago = days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
  // One muted line: activity, then a follow-up day if set. On Saved cards the
  // "Saved Nd ago" tag already says when, so the line skips activity.
  const meta = [
    a.currentStatus === "saved" ? null : `Updated ${ago}`,
    a.nextFollowUpOn ? `Follow up ${formatDay(a.nextFollowUpOn, now)}` : null,
  ].filter(Boolean);

  return (
    <article
      ref={ref}
      className={dragging ? "board-card board-card--dragging" : "board-card"}
      data-card-id={a.id}
      data-status={a.currentStatus}
    >
      <div className="board-card-head">
        <div className="board-card-titles">
          <Link
            to={{ pathname: `/tracker/${a.id}`, search }}
            className="board-card-role"
            data-focus-key={`card:${a.id}`}
            // The card is what drags; the link must not start its own URL drag.
            draggable={false}
            onClick={(event) => {
              // The click some browsers fire on release after a drop.
              if (clickGuard?.shouldBlockClick()) return event.preventDefault();
              rememberOpener(`card:${a.id}`);
            }}
          >
            {a.roleTitle}
          </Link>
          <p className="board-card-company">{a.company}</p>
        </div>
        {/* The keyboard and touch path: a native <select> over a 22px circle,
            with a 44px hit area. */}
        <span className="card-status-control">
          <select
            value={a.currentStatus}
            aria-label={`Change status for ${a.roleTitle} at ${a.company}`}
            onChange={(e) => onMove(a, e.target.value as ApplicationStatus)}
          >
            {APPLICATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          <span className="card-status-circle" aria-hidden="true">
            <Chevron direction="down" />
          </span>
        </span>
      </div>

      <p className="card-tags">
        {a.currentStatus === "saved" && <span className="card-tag card-tag--neutral">Saved {days === 0 ? "today" : `${days}d ago`}</span>}
        {a.source && <span className="card-tag card-tag--source">{SOURCE_LABELS[a.source]}</span>}
        {next && (
          <span className="card-tag card-tag--interview">
            <time dateTime={next.scheduledAt}>{formatInterviewTime(next.scheduledAt, now)}</time>
          </span>
        )}
        {a.closedReason && <span className="card-tag card-tag--neutral">{CLOSE_REASON_LABELS[a.closedReason]}</span>}
        {isNoReply(a, now) && <span className="card-tag card-tag--noreply">No reply</span>}
        {a.peopleCount > 0 && <span className="card-tag card-tag--neutral">{peopleCountLabel(a.peopleCount)}</span>}
      </p>

      {meta.length > 0 && (
        <p className="card-meta">
          {meta.map((part, i) => (
            <span key={part}>
              {part}
              {/* The separator ends a part, so a wrapped line never starts with it. */}
              {i < meta.length - 1 && <span aria-hidden="true"> ·</span>}
            </span>
          ))}
        </p>
      )}
    </article>
  );
}
