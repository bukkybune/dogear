import { addMonthsToMonth, monthGrid, monthOf, type CalendarDay, type CalendarMonth } from "@dogear/shared";
import { chipLabel, dayPanelTitle, itemsByDay, monthTitle, type CalendarItem } from "../../lib/calendar-view";
import { usePhone } from "./ItemCard";
import { ItemRow } from "./ItemRow";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CHIPS_SHOWN = 3;

const longDay = (day: CalendarDay) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const shortMonthDay = (day: CalendarDay) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

// Month view (mockup "Calendar · month view"): a Sunday-first grid with the
// days of the months around it, today outlined, past days shaded, and a panel
// for the selected day. Each day has a button that selects it; each chip is a
// button that opens the item's card (on a phone, dots: the panel lists all).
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
  openKey,
  onOpen,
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
  openKey: string | null;
  onOpen: (item: CalendarItem, anchor: HTMLElement) => void;
}) {
  const phone = usePhone();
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
                      {/* The day's button covers the whole cell (it selects
                          the day); the chips sit on top as their own buttons
                          and open the item's card. Buttons cannot nest. */}
                      <div className={classes}>
                        <button
                          type="button"
                          className="cal-day-select"
                          aria-label={`${longDay(day)}${count ? `, ${count} ${count === 1 ? "item" : "items"}` : ""}`}
                          aria-pressed={day === selected}
                          aria-current={isToday ? "date" : undefined}
                          onClick={() => onSelect(day)}
                        />
                        <span className="cal-day-head" aria-hidden="true">
                          <span className="cal-day-number">{outside && day.endsWith("-01") ? shortMonthDay(day) : Number(day.slice(8))}</span>
                          {isToday && <span className="cal-today-badge">Today</span>}
                        </span>
                        <span className="cal-chips">
                          {dayItems.slice(0, CHIPS_SHOWN).map((item) => {
                            const chipClass = `cal-chip cal-c-${item.color}${item.kind === "authorization" ? " cal-chip-estimate cal-estimate" : ""}${openKey === item.key ? " cal-chip-open" : ""}`;
                            // On a phone the chips are dots: too small to tap, so
                            // not buttons (the day panel lists every item).
                            return phone ? (
                              <span key={item.key} className={chipClass} aria-hidden="true">
                                {chipLabel(item)}
                              </span>
                            ) : (
                              <button
                                key={item.key}
                                type="button"
                                className={chipClass}
                                data-cal-anchor=""
                                aria-haspopup="dialog"
                                aria-expanded={openKey === item.key}
                                onClick={(e) => {
                                  onSelect(day);
                                  onOpen(item, e.currentTarget);
                                }}
                              >
                                {chipLabel(item)}
                              </button>
                            );
                          })}
                          {count > CHIPS_SHOWN && (
                            <span className="cal-more" aria-hidden="true">
                              +{count - CHIPS_SHOWN} more
                            </span>
                          )}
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
