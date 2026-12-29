import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Link } from "react-router";
import {
  BOARD_COLUMN_LABELS,
  BOARD_COLUMNS,
  columnCounts,
  columnOf,
  FUNNEL,
  funnelReadout,
  INITIAL_BOARD,
  LIFTED_CARD,
  moveAnnouncement,
  moveCard,
  moveToNext,
  OPT_SAMPLE,
  SAMPLE_CARDS,
  toggle,
  type BoardColumn,
  type BoardState,
  type OptMode,
} from "../../lib/landing";
import { DEFAULT_DESCRIPTION, usePageMeta } from "../../lib/page-title";
import { PublicFooter, PublicHeader } from "./PublicChrome";

// The public home page for signed-out visitors ("/"). Static apart from the
// small interactive previews, whose data is made up and never leaves the page.
// No API calls: it renders with the API down.
export function LandingPage() {
  usePageMeta("Dogear: your job search in one calm place", DEFAULT_DESCRIPTION);
  return (
    <div className="landing">
      <PublicHeader />
      <main id="main" className="landing-main" tabIndex={-1}>
        <section className="landing-hero" aria-labelledby="landing-title">
          <p className="landing-kicker">Less chaos,</p>
          <h1 id="landing-title" className="landing-title">
            More interviews.
          </h1>
          <p className="landing-lede">Dogear keeps your applications, interviews, contacts and work authorization in one calm place.</p>
          <Link to="/signup" className="landing-cta landing-cta--large">
            Get started
          </Link>
        </section>

        <div className="landing-preview">
          <div className="landing-window">
            <div className="landing-window-bar" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <PreviewBoard />
          </div>
        </div>

        <FeatureRow label="Work authorization" title="Keep your OPT clock next to your job search." tone="sage"
          body="See your unemployment days used while you search, or your permit end date once you start working. Mark each job as open to OPT and whether it sponsors visas.">
          <OptPreview />
        </FeatureRow>
        <FeatureRow label="Calendar" title="Every interview and follow-up, on one calendar." tone="straw" reverse
          body="Add your own events too, and color each category the way you like.">
          <CalendarPreview />
        </FeatureRow>
        <FeatureRow label="Outreach" title="Know who to message, and when to follow up." tone="blue"
          body="Keep a list of recruiters and contacts with a history of every touch. Dogear suggests people at the company you applied to, and one tap adds them.">
          <OutreachPreview />
        </FeatureRow>
        <FeatureRow label="Analytics" title="See what is working." tone="peach" reverse
          body="Simple charts show how far your applications get, so you know where to put your time.">
          <AnalyticsPreview />
        </FeatureRow>

        <section className="landing-closing" aria-labelledby="landing-closing-title">
          <h2 id="landing-closing-title">Start keeping track.</h2>
          <Link to="/signup" className="landing-cta landing-cta--large">
            Get started
          </Link>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}

function FeatureRow({
  label,
  title,
  body,
  tone,
  reverse = false,
  children,
}: {
  label: string;
  title: string;
  body: string;
  tone: "sage" | "straw" | "blue" | "peach";
  reverse?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  // The text comes first in the page, so stacked it reads heading, then visual.
  return (
    <section className={`landing-row${reverse ? " landing-row--reverse" : ""}`} aria-labelledby={id}>
      <div className="landing-copy">
        <p className="landing-label">{label}</p>
        <h2 id={id}>{title}</h2>
        <p>{body}</p>
      </div>
      <div className={`landing-visual landing-visual--${tone}`}>{children}</div>
    </section>
  );
}

// --- The board ----------------------------------------------------------------------
// Drag with a mouse or a finger (pointer events: HTML5 drag does not work on
// touch), or press Enter or Space (or tap) to move a card to the next column.
// The card does not follow the pointer (that would need style attributes, which
// the CSP forbids): it lifts, the column under the pointer lights up, and the
// card moves there on release.

const DRAG_THRESHOLD = 6;

function PreviewBoard() {
  const [board, setBoard] = useState<BoardState>(INITIAL_BOARD);
  const [announcement, setAnnouncement] = useState("");
  const [drag, setDrag] = useState<{ id: string; over: BoardColumn | null } | null>(null);
  const start = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  // A moved card is a new element in its new column: give it focus back.
  const refocus = useRef<string | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const counts = columnCounts(board);

  const commit = (next: BoardState, id: string) => {
    setBoard(next);
    setAnnouncement(moveAnnouncement(next, id));
  };
  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    boardRef.current?.querySelector<HTMLButtonElement>(`[data-landing-card="${id}"]`)?.focus();
  }, [board]);
  const columnAt = (x: number, y: number): BoardColumn | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-landing-column]");
    return (el?.dataset.landingColumn as BoardColumn | undefined) ?? null;
  };

  function onPointerDown(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return;
    start.current = { id, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const s = start.current;
    if (!s) return;
    if (!s.moved && Math.hypot(event.clientX - s.x, event.clientY - s.y) < DRAG_THRESHOLD) return;
    s.moved = true;
    setDrag({ id: s.id, over: columnAt(event.clientX, event.clientY) });
  }
  function onPointerUp(event: PointerEvent<HTMLButtonElement>) {
    const s = start.current;
    start.current = null;
    if (!s?.moved) return;
    suppressClick.current = true;
    const to = columnAt(event.clientX, event.clientY);
    setDrag(null);
    if (to && to !== columnOf(board, s.id)) {
      refocus.current = s.id;
      commit(moveCard(board, s.id, to), s.id);
    }
  }
  function onPointerCancel() {
    start.current = null;
    setDrag(null);
  }
  // A click, a tap, Enter or Space: the next column (a drag's own click is skipped).
  function onClick(id: string) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    refocus.current = id;
    commit(moveToNext(board, id), id);
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape" && drag) setDrag(null);
  }

  return (
    <div ref={boardRef} className="landing-board" role="group" aria-label="Sample job board">
      <p id={helpId} className="visually-hidden">
        Sample data. Press Enter or Space on a card to move it to the next column.
      </p>
      {BOARD_COLUMNS.map((column) => (
        <section
          key={column}
          className={`landing-column${drag && drag.over === column && columnOf(board, drag.id) !== column ? " landing-column--target" : ""}`}
          data-landing-column={column}
          aria-label={`${BOARD_COLUMN_LABELS[column]}, ${counts[column]} ${counts[column] === 1 ? "card" : "cards"}`}
        >
          <h3 className="landing-column-head" aria-hidden="true">
            <span className={`landing-pill landing-pill--${column}`}>{BOARD_COLUMN_LABELS[column]}</span>
            <span className="landing-count">{counts[column]}</span>
          </h3>
          <ul className="landing-cards">
            {board[column].map((id) => {
              const card = SAMPLE_CARDS[id]!;
              const lifted = id === LIFTED_CARD || drag?.id === id;
              return (
                <li key={id}>
                  <button
                    type="button"
                    className={`landing-card${lifted ? " landing-card--lifted" : ""}`}
                    data-landing-card={id}
                    aria-describedby={helpId}
                    onPointerDown={(e) => onPointerDown(e, id)}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerCancel}
                    onKeyDown={onKeyDown}
                    onClick={() => onClick(id)}
                  >
                    <span className="landing-card-role">{card.role}</span>
                    <span className="visually-hidden">, </span>
                    <span className="landing-card-company">{card.company}</span>
                    <span className="visually-hidden">, in {BOARD_COLUMN_LABELS[column]}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </div>
    </div>
  );
}

// --- Work authorization -------------------------------------------------------------

function OptPreview() {
  const [mode, setMode] = useState<OptMode>("between");
  const sample = OPT_SAMPLE[mode];
  return (
    <div className="landing-panel landing-opt">
      <div className="landing-switch" role="group" aria-label="Sample status">
        {(["between", "working"] as const).map((m) => (
          <button key={m} type="button" className="landing-switch-option" aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m === "between" ? "Between jobs" : "Working"}
          </button>
        ))}
      </div>
      <p className="landing-opt-line" aria-live="polite">
        <span className="landing-opt-label">{sample.label}</span> <strong className="landing-opt-value">{sample.value}</strong>
      </p>
      <div className="landing-meter" aria-hidden="true">
        <span className={`landing-meter-fill landing-meter-fill--${mode}`} />
      </div>
      <p className="landing-note">Estimate. Confirm with your DSO.</p>
      <div className="landing-job">
        <p className="landing-job-title">
          Data Analyst <span className="landing-muted">· Northwind Labs</span>
        </p>
        <p className="landing-chips">
          <span className="landing-chip">Open to OPT: Yes</span>
          <span className="landing-chip landing-chip--quiet">Sponsors: Unknown</span>
        </p>
      </div>
    </div>
  );
}

// --- Calendar -----------------------------------------------------------------------

const WEEK = [
  { id: "tue", day: "Tue", what: "Interview", who: "Northwind Labs" },
  { id: "thu", day: "Thu", what: "Phone screen", who: "Contoso" },
  { id: "fri", day: "Fri", what: "Follow up with Maya", who: "Tailspin" },
];

function CalendarPreview() {
  const [done, setDone] = useState<Set<string>>(new Set());
  return (
    <div className="landing-panel">
      <h3 className="landing-panel-title">This week</h3>
      <ul className="landing-list">
        {WEEK.map((item) => {
          const isDone = done.has(item.id);
          return (
            <li key={item.id} className={`landing-list-row${isDone ? " landing-list-row--done" : ""}`}>
              <span className="landing-day">{item.day}</span>
              <span className="landing-list-text">
                <span className="landing-list-what">{item.what}</span>
                <span className="landing-muted">{item.who}</span>
              </span>
              <button type="button" className="landing-toggle" aria-pressed={isDone} onClick={() => setDone((d) => toggle(d, item.id))}>
                Done<span className="visually-hidden"> {item.what}, {item.who}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// --- Outreach -----------------------------------------------------------------------

const SUGGESTED = [
  { id: "maya", name: "Maya Chen", title: "University recruiter", initials: "MC" },
  { id: "daniel", name: "Daniel Okafor", title: "Engineering manager", initials: "DO" },
  { id: "priya", name: "Priya Nair", title: "Technical recruiter", initials: "PN" },
];

function OutreachPreview() {
  const [added, setAdded] = useState<Set<string>>(new Set());
  return (
    <div className="landing-panel">
      <h3 className="landing-panel-title">Suggested at Northwind Labs</h3>
      <ul className="landing-list">
        {SUGGESTED.map((p) => {
          const isAdded = added.has(p.id);
          return (
            <li key={p.id} className="landing-list-row">
              <span className="landing-initials" aria-hidden="true">
                {p.initials}
              </span>
              <span className="landing-list-text">
                <span className="landing-list-what">{p.name}</span>
                <span className="landing-muted">{p.title}</span>
              </span>
              <button type="button" className="landing-toggle" aria-pressed={isAdded} onClick={() => setAdded((a) => toggle(a, p.id))}>
                {isAdded ? "Added" : "Add to Outreach"}
                <span className="visually-hidden"> {p.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// --- Analytics ----------------------------------------------------------------------

function AnalyticsPreview() {
  const [readout, setReadout] = useState(funnelReadout(FUNNEL[0].label, FUNNEL[0].count));
  return (
    <div className="landing-panel">
      <h3 className="landing-panel-title">How far applications get</h3>
      <div className="landing-bars">
        {FUNNEL.map((bar) => {
          const show = () => setReadout(funnelReadout(bar.label, bar.count));
          return (
            <button key={bar.key} type="button" className="landing-bar-button" onMouseEnter={show} onFocus={show} onClick={show}>
              <span className={`landing-bar landing-bar--${bar.key}`} aria-hidden="true" />
              <span className="landing-bar-label">{bar.label}</span>
              <span className="visually-hidden">, {bar.count}</span>
            </button>
          );
        })}
      </div>
      <p className="landing-readout" role="status" aria-live="polite">
        {readout}
      </p>
    </div>
  );
}
