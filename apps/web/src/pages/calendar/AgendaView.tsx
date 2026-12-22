import { agendaRange, type CalendarDay } from "@dogear/shared";
import {
  agendaDayLabel,
  dayPanelTitle,
  formatWallTime,
  groupAgenda,
  overdueDayLabel,
  rangeLabel,
  type CalendarItem,
} from "../../lib/calendar-view";
import { ItemRow } from "./ItemRow";

// Agenda (mockup "Calendar · agenda view", updated: no title row, no
// dividers, space only): Overdue (missed follow-ups only),
// Today, This week (through Sunday), Later (through 60 days). Past interviews,
// events and dates are not listed; they stay on the Month view.
export function AgendaView({
  today,
  items,
  onMarkDone,
  onEdit,
  markingDone,
}: {
  today: CalendarDay;
  items: CalendarItem[];
  onMarkDone: (item: Extract<CalendarItem, { kind: "follow_up" }>) => void;
  onEdit: (item: Extract<CalendarItem, { kind: "event" }>) => void;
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
          {list.map((item) => (
            <li key={item.key} className="cal-agenda-row">
              <span className="cal-agenda-date">
                {overdue ? overdueDayLabel(item.day) : agendaDayLabel(item.day, today)}
                {item.time && (
                  <>
                    {" · "}
                    <br />
                    {formatWallTime(item.time)}
                  </>
                )}
              </span>
              <ItemRow
                item={item}
                variant="agenda"
                today={today}
                overdue={overdue}
                onMarkDone={onMarkDone}
                onEdit={onEdit}
                markingDone={markingDone === item.key}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    // No visible title (updated mockup): the card starts with its first
    // group; the region is named for screen readers. The range stays 60 days.
    <section className="panel cal-agenda" aria-label="Agenda">
      {groups.overdue.length > 0 && section("cal-g-overdue", "Overdue", "Follow-ups you missed", groups.overdue, null, true)}
      {section("cal-g-today", "Today", dayPanelTitle(today), groups.today, "Nothing today.")}
      {range.thisWeek &&
        section("cal-g-week", "This week", rangeLabel(range.thisWeek.start, range.thisWeek.end), groups.thisWeek, "Nothing this week.")}
      {section("cal-g-later", "Later", `${overdueDayLabel(range.later.start)} onward`, groups.later, "Nothing later.")}
    </section>
  );
}
