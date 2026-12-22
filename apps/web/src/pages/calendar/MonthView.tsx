import { addMonthsToMonth, monthGrid, monthOf, type CalendarDay, type CalendarMonth } from "@dogear/shared";
import { chipLabel, dayPanelTitle, itemsByDay, monthTitle, type CalendarItem } from "../../lib/calendar-view";
import { ItemRow } from "./ItemRow";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CHIPS_SHOWN = 3;

const longDay = (day: CalendarDay) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const shortMonthDay = (day: CalendarDay) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

// Month view (mockup "Calendar · month view"): a Sunday-first grid with the
// days of the months around it, today outlined, past days shaded, and a panel
// for the selected day. Each day has one button that selects it; the chips
// are only a picture (aria-hidden): the panel lists the same items in full.
export function MonthView({
  month,
  today,
  selected,
  items,
  onMonth,
  onSelect,
  onToday,
  onAddEvent,
  onMarkDone,
  onEdit,
  markingDone,
}: {
  month: CalendarMonth;
  today: CalendarDay;
  selected: CalendarDay;
  items: CalendarItem[];
  onMonth: (month: CalendarMonth) => void;
  onSelect: (day: CalendarDay) => void;
  onToday: () => void;
  onAddEvent: (day: CalendarDay) => void;
  onMarkDone: (item: Extract<CalendarItem, { kind: "follow_up" }>) => void;
  onEdit: (item: Extract<CalendarItem, { kind: "event" }>) => void;
  markingDone: string | null;
}) {
  const weeks = monthGrid(month);
  const byDay = itemsByDay(items);
  const title = monthTitle(month);
  const selectedItems = byDay.get(selected) ?? [];

  return (
    <div className="cal-layout">
      <section className="panel cal-month" aria-labelledby="cal-month-title">
        <div className="cal-month-head">
          <button type="button" className="cal-nav" aria-label="Previous month" onClick={() => onMonth(addMonthsToMonth(month, -1))}>
            ‹
          </button>
          <h2 id="cal-month-title">{title}</h2>
          <button type="button" className="cal-nav" aria-label="Next month" onClick={() => onMonth(addMonthsToMonth(month, 1))}>
            ›
          </button>
          <button type="button" className="button-secondary cal-today-button" onClick={onToday}>
            Today
          </button>
        </div>
        <table className="cal-grid" aria-label={title}>
          <thead>
            <tr>
              {WEEKDAYS.map((d) => (
                <th key={d} scope="col">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((day) => {
                  const dayItems = byDay.get(day) ?? [];
                  const outside = monthOf(day) !== month;
                  const isToday = day === today;
                  const classes = [
                    "cal-day",
                    outside && "cal-day-outside",
                    day < today && "cal-day-past",
                    isToday && "cal-day-today",
                    day === selected && "cal-day-selected",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  const count = dayItems.length;
                  return (
                    <td key={day}>
                      {/* A click anywhere in the cell, chips included, selects
                          the day; the day's button (covering the cell) is the
                          one keyboard stop. Chips are only a picture. */}
                      <div className={classes} onClick={() => onSelect(day)}>
                        <button
                          type="button"
                          className="cal-day-select"
                          aria-label={`${longDay(day)}${count ? `, ${count} ${count === 1 ? "item" : "items"}` : ""}`}
                          aria-pressed={day === selected}
                          aria-current={isToday ? "date" : undefined}
                        />
                        <span className="cal-day-head" aria-hidden="true">
                          <span className="cal-day-number">{outside && day.endsWith("-01") ? shortMonthDay(day) : Number(day.slice(8))}</span>
                          {isToday && <span className="cal-today-badge">Today</span>}
                        </span>
                        <span className="cal-chips" aria-hidden="true">
                          {dayItems.slice(0, CHIPS_SHOWN).map((item) => (
                            <span
                              key={item.key}
                              className={`cal-chip cal-c-${item.color}${item.kind === "authorization" ? " cal-chip-estimate cal-estimate" : ""}`}
                            >
                              {chipLabel(item)}
                            </span>
                          ))}
                          {count > CHIPS_SHOWN && <span className="cal-more">+{count - CHIPS_SHOWN} more</span>}
                        </span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel cal-day-panel" aria-label={dayPanelTitle(selected)}>
        <h2>{dayPanelTitle(selected)}</h2>
        {selectedItems.length === 0 ? (
          <p className="muted cal-empty">Nothing on this day.</p>
        ) : (
          <ul className="cal-panel-list">
            {selectedItems.map((item) => (
              <li key={item.key}>
                <ItemRow
                  item={item}
                  variant="panel"
                  today={today}
                  overdue={item.kind === "follow_up" && item.day < today}
                  onMarkDone={onMarkDone}
                  onEdit={onEdit}
                  markingDone={markingDone === item.key}
                />
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="link-button cal-add-on-day" onClick={() => onAddEvent(selected)}>
          + Add event on this day
        </button>
      </section>
    </div>
  );
}
