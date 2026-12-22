import { agendaRange, type CalendarDay } from "@dogear/shared";
import {
  agendaDayLabel,
  authorizationLabel,
  dayPanelTitle,
  formatWallTime,
  groupAgenda,
  overdueDayLabel,
  rangeLabel,
  type CalendarItem,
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
  onMarkDone: (item: Extract<CalendarItem, { kind: "follow_up" }>) => void;
  markingDone: string | null;
}) {
  const groups = groupAgenda(items, today);
  const range = agendaRange(today);

  const section = (id: string, name: string, sub: string, list: CalendarItem[], empty: string | null, overdue = false) => (
    <section className="cal-agenda-group" aria-labelledby={id}>
      <div className="cal-agenda-head">
        <h3 id={id}>{name}</h3>
        <span className="cal-agenda-sub">{sub}</span>
      </div>
      {list.length === 0 ? (
        empty && <p className="muted cal-empty">{empty}</p>
      ) : (
        <ul className="cal-agenda-list">
          {list.map((item) => {
            const open = openKey === item.key;
            const detail = itemDetail(item, "agenda", today, overdue);
            return (
              <li key={item.key} className={`cal-tile${open ? " cal-tile-open" : ""}`}>
                <button
                  type="button"
                  className="cal-tile-main"
                  data-cal-anchor=""
                  aria-haspopup="dialog"
                  aria-expanded={open}
                  onClick={(e) => onOpen(item, e.currentTarget)}
                >
                  <span className="cal-agenda-date">
                    {overdue ? overdueDayLabel(item.day) : agendaDayLabel(item.day, today)}
                    {item.time && <span className="cal-agenda-time">{formatWallTime(item.time)}</span>}
                  </span>
                  <span className="cal-tile-body">
                    <span className="cal-item-tagline">
                      <ItemTag item={item} overdue={overdue} />
                      <span className="cal-item-title">
                        {item.kind === "authorization" ? authorizationLabel(item.date, "short") : itemTitle(item)}
                      </span>
                    </span>
                    {detail && <span className="cal-item-detail">{detail}</span>}
                  </span>
                </button>
                {item.kind === "follow_up" && (
                  <button
                    type="button"
                    className="button-secondary cal-tile-done"
                    aria-label={`Mark done: ${item.followUp.company} follow-up`}
                    disabled={markingDone === item.key}
                    onClick={() => onMarkDone(item)}
                  >
                    Mark done
                  </button>
                )}
              </li>
            );
          })}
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
