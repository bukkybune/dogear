import { addMonthsToMonth, monthGrid, monthOf, type CalendarDay, type CalendarMonth } from "@dogear/shared";
import type { LayoutSize } from "../../lib/breakpoints";
import { chipLabel, dayPanelTitle, itemsByDay, monthTitle, type CalendarItem } from "../../lib/calendar-view";
import { AgendaTile } from "./AgendaView";
import { ItemRow } from "./ItemRow";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const CHIPS_SHOWN = 3;
// Phone dots: one per kind of item on the day, in this order.
const DOT_ORDER = ["interview", "follow_up", "authorization", "event"] as const;

const longDay = (day: CalendarDay) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const shortMonthDay = (day: CalendarDay) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

// Month view (mockups "Calendar · month view" and "Responsive · Calendar on
// phone and tablet"): a Sunday-first grid with the days of the months around
// it and the selected day's list. Each day has one button that selects it;
// what is drawn in the cell is only a picture (aria-hidden), the list says it
// in full. By width:
// - desktop: chips with the time, a "Today" badge, the list beside the grid
//   (as before);
// - tablet: chips with the name only, today as a filled red circle, the list
//   under the grid as Agenda tiles;
// - phone: a compact grid with a dot per kind of item, today outlined, the
//   selected day filled dark, the list under the grid as Agenda tiles.
// Agenda tiles open the item's card; tapping a day never does.
export function MonthView({
  month,
  today,
  selected,
  items,
  size,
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
  size: LayoutSize;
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
  const weeks = monthGrid(month);
  const byDay = itemsByDay(items);
  const title = monthTitle(month);
  const selectedItems = byDay.get(selected) ?? [];
  const desktop = size === "desktop";
  const phone = size === "phone";

  const prev = (
    <button type="button" className="cal-nav" aria-label="Previous month" onClick={() => onMonth(addMonthsToMonth(month, -1))}>
      ‹
    </button>
  );
  const next = (
    <button type="button" className="cal-nav" aria-label="Next month" onClick={() => onMonth(addMonthsToMonth(month, 1))}>
      ›
    </button>
  );
  const todayButton = (
    <button type="button" className="button-secondary cal-today-button" onClick={onToday}>
      Today
    </button>
  );
  const heading = <h2 id="cal-month-title">{title}</h2>;

  return (
    <div className={`cal-layout cal-layout--${size}`}>
      <section className={`panel cal-month cal-month--${size}`} aria-labelledby="cal-month-title">
        {/* Desktop: ‹ month › … Today (as before). Phone and tablet: ‹ month Today ›. */}
        <div className="cal-month-head">
          {desktop ? (
            <>
              {prev}
              {heading}
              {next}
              {todayButton}
            </>
          ) : (
            <>
              {prev}
              {heading}
              {todayButton}
              {next}
            </>
          )}
        </div>
        <table className="cal-grid" aria-label={title}>
          <thead>
            <tr>
              {WEEKDAYS.map((d) =>
                phone ? (
                  <th key={d} scope="col" aria-label={d}>
                    {d[0]}
                  </th>
                ) : (
                  <th key={d} scope="col">
                    {d.slice(0, 3)}
                  </th>
                ),
              )}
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
                  const number = outside && day.endsWith("-01") && !phone ? shortMonthDay(day) : String(Number(day.slice(8)));
                  return (
                    <td key={day}>
                      {/* A click anywhere in the cell selects the day; the day's
                          button (covering the cell) is the one keyboard stop. */}
                      <div className={classes} onClick={() => onSelect(day)}>
                        <button
                          type="button"
                          className="cal-day-select"
                          aria-label={`${longDay(day)}${count ? `, ${count} ${count === 1 ? "item" : "items"}` : ""}`}
                          aria-pressed={day === selected}
                          aria-current={isToday ? "date" : undefined}
                        />
                        <span className="cal-day-head" aria-hidden="true">
                          <span className={`cal-day-number${isToday && size === "tablet" ? " cal-day-number--today" : ""}`}>{number}</span>
                          {isToday && desktop && <span className="cal-today-badge">Today</span>}
                        </span>
                        {phone ? (
                          <span className="cal-dots" aria-hidden="true">
                            {DOT_ORDER.map((kind) => {
                              const first = dayItems.find((i) => i.kind === kind);
                              return first ? (
                                <span key={kind} className={`cal-dot cal-c-${first.color}${kind === "authorization" ? " cal-estimate" : ""}`} />
                              ) : null;
                            })}
                          </span>
                        ) : (
                          <span className="cal-chips" aria-hidden="true">
                            {dayItems.slice(0, CHIPS_SHOWN).map((item) => (
                              <span
                                key={item.key}
                                className={`cal-chip cal-c-${item.color}${item.kind === "authorization" ? " cal-chip-estimate cal-estimate" : ""}`}
                              >
                                {chipLabel(item, { time: desktop })}
                              </span>
                            ))}
                            {count > CHIPS_SHOWN && <span className="cal-more">+{count - CHIPS_SHOWN} more</span>}
                          </span>
                        )}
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
        ) : desktop ? (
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
        ) : (
          // Phone and tablet: the same tiles as the Agenda; the date column shows the time.
          <ul className="cal-agenda-list cal-day-tiles">
            {selectedItems.map((item) => (
              <AgendaTile
                key={item.key}
                item={item}
                today={today}
                overdue={item.kind === "follow_up" && item.day < today}
                dateLabel={null}
                open={openKey === item.key}
                onOpen={onOpen}
                onMarkDone={onMarkDone}
                markingDone={markingDone === item.key}
              />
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
