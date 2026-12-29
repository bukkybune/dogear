import { agendaRange, type CalendarDay } from "@dogear/shared";
import {
  agendaDayLabel,
  authorizationLabel,
  dayPanelTitle,
  formatWallTime,
  groupAgenda,
  overdueDayLabel,
  rangeLabel,
  isFollowUpItem,
  markDoneLabel,
  type CalendarItem,
  type FollowUpItem,
} from "../../lib/calendar-view";
import { ItemTag, itemTitle, itemDetail } from "./ItemRow";

// Agenda (mockups "Calendar · agenda view", updated: no title row, space
// only; and "Calendar · agenda rows open a card beside the row"). Overdue
// (missed follow-ups only), Today, This week (through Sunday), Later (through
// 60 days). Past interviews, events and dates are not listed; they stay on
// the Month view. Each row is a soft tile and one button that opens the
// item's card; follow-up rows also keep Mark done, which never opens it.
export function AgendaView({
  today,
  items,
  openKey,
  onOpen,
  onMarkDone,
  markingDone,
}: {
  today: CalendarDay;
  items: CalendarItem[];
  openKey: string | null;
  onOpen: (item: CalendarItem, anchor: HTMLElement) => void;
  onMarkDone: (item: FollowUpItem) => void;
  markingDone: string | null;
}) {
  const groups = groupAgenda(items, today);
  const range = agendaRange(today);

  const section = (id: string, name: string, sub: string, list: CalendarItem[], empty: string | null, overdue = false) => (
    <section className="cal-agenda-group" aria-labelledby={id}>
      <div className="cal-agenda-head">
        {/* h2: the groups sit directly under the page's h1. */}
        <h2 id={id}>{name}</h2>
        <span className="cal-agenda-sub">{sub}</span>
      </div>
      {list.length === 0 ? (
        empty && <p className="muted cal-empty">{empty}</p>
      ) : (
        <ul className="cal-agenda-list">
          {list.map((item) => (
            <AgendaTile
              key={item.key}
              item={item}
              today={today}
              overdue={overdue}
              dateLabel={overdue ? overdueDayLabel(item.day) : agendaDayLabel(item.day, today)}
              open={openKey === item.key}
              onOpen={onOpen}
              onMarkDone={onMarkDone}
              markingDone={markingDone === item.key}
            />
          ))}
        </ul>
      )}
    </section>
  );

  return (
    // No visible title (updated mockup): the card starts with its first
    // group; the region is named for screen readers. The range stays 60 days.
    <section className="panel cal-agenda" aria-label="Agenda">
      {groups.overdue.length > 0 && section("cal-g-overdue", "Overdue", "Missed follow-ups", groups.overdue, null, true)}
      {section("cal-g-today", "Today", dayPanelTitle(today), groups.today, "Nothing today.")}
      {range.thisWeek &&
        section("cal-g-week", "This week", rangeLabel(range.thisWeek.start, range.thisWeek.end), groups.thisWeek, "Nothing this week.")}
      {section("cal-g-later", "Later", `${overdueDayLabel(range.later.start)} onward`, groups.later, "Nothing later.")}
    </section>
  );
}

// One agenda tile: a soft tile that is one button (it opens the item's card),
// and Mark done on follow-ups (which never opens it). Also used for the day's
// list under the Month grid on phone and tablet (responsive slice 3), where
// the date column shows only the time.
export function AgendaTile({
  item,
  today,
  overdue,
  dateLabel,
  open,
  onOpen,
  onMarkDone,
  markingDone,
}: {
  item: CalendarItem;
  today: CalendarDay;
  overdue: boolean;
  // The date column's first line ("Wed 23", "Dec 18"), or null for none.
  dateLabel: string | null;
  open: boolean;
  onOpen: (item: CalendarItem, anchor: HTMLElement) => void;
  onMarkDone: (item: FollowUpItem) => void;
  markingDone: boolean;
}) {
  const detail = itemDetail(item, "agenda", today, overdue);
  return (
    <li className={`cal-tile${open ? " cal-tile-open" : ""}`}>
      <button
        type="button"
        className="cal-tile-main"
        data-cal-anchor=""
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => onOpen(item, e.currentTarget)}
      >
        <span className="cal-agenda-date">
          {dateLabel}
          {item.time && <span className="cal-agenda-time">{formatWallTime(item.time)}</span>}
        </span>
        <span className="cal-tile-body">
          <span className="cal-item-tagline">
            <ItemTag item={item} overdue={overdue} />
            <span className="cal-item-title">{item.kind === "authorization" ? authorizationLabel(item.date, "short", today) : itemTitle(item, today)}</span>
          </span>
          {detail && <span className="cal-item-detail">{detail}</span>}
        </span>
      </button>
      {isFollowUpItem(item) && (
        <button
          type="button"
          className="button-secondary cal-tile-done"
          aria-label={markDoneLabel(item)}
          disabled={markingDone}
          onClick={() => onMarkDone(item)}
        >
          Mark done
        </button>
      )}
    </li>
  );
}
