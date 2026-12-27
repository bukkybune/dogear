import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addDays,
  AGENDA_DAYS_AHEAD,
  authorizationDates,
  CALENDAR_RANGE_MAX_DAYS,
  isCalendarMonth,
  monthGridRange,
  monthOf,
  type CalendarCategory,
  type CalendarDay,
  type CalendarEvent,
  type CalendarMonth,
} from "@dogear/shared";
import { PageHeader } from "../layout/PageHeader";
import { api, type CalendarEventInput } from "../lib/api";
import { buildItems, type CalendarItem, type FollowUpItem } from "../lib/calendar-view";
import { useLayoutSize } from "../lib/breakpoints";
import { localDay } from "../lib/dates";
import { queryKeys } from "../lib/query";
import { useToast } from "../lib/toast";
import { useNow } from "../lib/use-now";
import { AgendaView } from "./calendar/AgendaView";
import { ColorsDialog, categoryName } from "./calendar/ColorsDialog";
import { EventDialog } from "./calendar/EventDialog";
import { BUILTIN_LEGEND } from "./calendar/ItemRow";
import { ItemCard } from "./calendar/ItemCard";
import { MonthView } from "./calendar/MonthView";

type View = "month" | "agenda";

// The agenda asks for one range: from far enough back for missed follow-ups
// (Overdue) to 60 days ahead, within the API's 400-day limit. A follow-up
// missed more than about 11 months ago is not listed (it is still in the
// Tracker).
function agendaQueryRange(today: CalendarDay) {
  const to = addDays(today, AGENDA_DAYS_AHEAD);
  return { from: addDays(to, -(CALENDAR_RANGE_MAX_DAYS - 1)), to };
}

// Calendar (mockups "Calendar · month view", "· agenda view", "· add event
// and colors"). Interviews and follow-ups come from the Tracker, own events
// and colors from the calendar tables, authorization dates are derived on
// this page from GET /authorization (estimates, never stored).
export function CalendarPage() {
  const now = useNow();
  // Phone, tablet or desktop (lib/breakpoints.ts): the header and the Month
  // view have a layout per size (responsive slice 3).
  const size = useLayoutSize();
  const today = localDay(now);
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "agenda" ? "agenda" : "month";
  const monthParam = params.get("month");
  const month: CalendarMonth = monthParam && isCalendarMonth(monthParam) ? monthParam : monthOf(today);
  const [selectedDay, setSelectedDay] = useState<CalendarDay | null>(null);
  // Any day shown in the grid can be selected, including the days of the
  // months around it; otherwise today (in its month) or the 1st.
  const grid = monthGridRange(month);
  const selected =
    selectedDay && selectedDay >= grid.from && selectedDay <= grid.to ? selectedDay : monthOf(today) === month ? today : `${month}-01`;

  const [eventDialog, setEventDialog] = useState<{ event: CalendarEvent | null; day: CalendarDay } | null>(null);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [markingDone, setMarkingDone] = useState<string | null>(null);
  // One card at a time (Agenda rows only): the item and the row that opened it.
  const [card, setCard] = useState<{ key: string; anchor: HTMLElement } | null>(null);
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  function setParam(changes: Record<string, string | null>) {
    setParams(
      (p) => {
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) p.delete(k);
          else p.set(k, v);
        }
        return p;
      },
      { replace: true },
    );
  }

  const range = view === "month" ? grid : agendaQueryRange(today);
  const calendar = useQuery({
    queryKey: queryKeys.calendarRange(range.from, range.to),
    queryFn: () => api.getCalendar(range.from, range.to),
    placeholderData: keepPreviousData,
  });
  const categoriesQuery = useQuery({ queryKey: queryKeys.calendarCategories, queryFn: api.listCalendarCategories });
  const authorization = useQuery({ queryKey: queryKeys.authorization, queryFn: api.getAuthorization });
  const categories: CalendarCategory[] = useMemo(() => categoriesQuery.data?.categories ?? [], [categoriesQuery.data]);
  const showAuthorization = authorization.data?.enabled ?? false;

  const items = useMemo(
    () =>
      calendar.data
        ? buildItems({
            calendar: calendar.data,
            authorizationDates: authorization.data ? authorizationDates(authorization.data) : [],
            categories: categoriesQuery.data?.categories,
            from: range.from,
            to: range.to,
          })
        : [],
    [calendar.data, authorization.data, categoriesQuery.data, range.from, range.to],
  );

  // The open card's item, looked up fresh (it closes when the item is gone,
  // e.g. after Mark done). Switching view or month closes it.
  const cardItem = card ? (items.find((i) => i.key === card.key) ?? null) : null;
  function openCard(item: CalendarItem, anchor: HTMLElement) {
    setCard((current) => (current?.key === item.key ? null : { key: item.key, anchor }));
  }

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.calendar });

  // Mark done clears the follow-up date: a job's, or a person's (Outreach).
  const clearFollowUp = async (item: FollowUpItem, day: string | null): Promise<void> => {
    if (item.kind === "follow_up") await api.updateApplication(item.followUp.applicationId, { nextFollowUpOn: day });
    else await api.updatePerson(item.personFollowUp.personId, { followUpOn: day });
  };
  const followUpName = (item: FollowUpItem) => (item.kind === "follow_up" ? `${item.followUp.company} follow-up` : `follow-up with ${item.personFollowUp.name}`);
  const markDone = useMutation({
    mutationFn: (item: FollowUpItem) => clearFollowUp(item, null),
    onMutate: (item) => setMarkingDone(item.key),
    onSuccess: async (_data, item) => {
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: queryKeys.applications })]);
      const name = followUpName(item);
      showToast({
        message: `${name.charAt(0).toUpperCase()}${name.slice(1)} marked done.`,
        actions: [
          {
            label: "Undo",
            onClick: () =>
              void clearFollowUp(item, item.day).then(() => Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: queryKeys.applications })])),
          },
        ],
      });
    },
    onError: (err, item) => showToast({ message: `Could not mark the ${followUpName(item)} done. ${err.message}`, tone: "error" }),
    onSettled: () => setMarkingDone(null),
  });

  async function saveEvent(input: CalendarEventInput) {
    if (eventDialog?.event) await api.updateCalendarEvent(eventDialog.event.id, input);
    else await api.createCalendarEvent(input);
    await Promise.all([refresh()]);
  }
  async function deleteEvent() {
    if (!eventDialog?.event) return;
    await api.deleteCalendarEvent(eventDialog.event.id);
    await refresh();
  }

  const categoryActions = {
    create: async (input: Parameters<typeof api.createCalendarCategory>[0]) => {
      await api.createCalendarCategory(input);
      await refresh();
    },
    update: async (id: string, input: Parameters<typeof api.updateCalendarCategory>[1]) => {
      await api.updateCalendarCategory(id, input);
      await refresh();
    },
    remove: async (id: string) => {
      await api.deleteCalendarCategory(id);
      await refresh();
    },
  };

  const legend = categories.filter((c) => showAuthorization || c.builtin !== "authorization");

  const viewToggle = (
    <div className="view-toggle" role="group" aria-label="View">
      {(["month", "agenda"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => {
            setCard(null);
            setParam({ view: v === "month" ? null : v });
          }}
        >
          {v === "month" ? "Month" : "Agenda"}
        </button>
      ))}
    </div>
  );
  const addEvent = (
    <button type="button" className="button-primary" onClick={() => setEventDialog({ event: null, day: view === "month" ? selected : today })}>
      + Add event
    </button>
  );
  const colorsButton = (
    <button type="button" className="link-button" onClick={() => setColorsOpen(true)}>
      Calendar colors
    </button>
  );

  return (
    <div className={`calendar-page calendar-page--${size}`}>
      {size === "phone" ? (
        // Phone (mockup "Responsive · Calendar on phone and tablet"): the title
        // and + Add event, then Calendar colors and Month | Agenda. No legend.
        <>
          <PageHeader title="Calendar" actions={addEvent} />
          <div className="cal-subbar">
            {colorsButton}
            {viewToggle}
          </div>
        </>
      ) : (
        <>
          <PageHeader
            title="Calendar"
            actions={
              <>
                {viewToggle}
                {addEvent}
              </>
            }
          />
          <div className="cal-legend-row">
            <ul className="cal-legend" aria-label="Colors">
              {legend.map((c) => (
                <li key={c.id}>
                  <span className={`cal-swatch cal-swatch-small cal-c-${c.color}${c.builtin === "authorization" ? " cal-estimate" : ""}`} aria-hidden="true" />
                  {c.builtin ? BUILTIN_LEGEND[c.builtin] : categoryName(c)}
                </li>
              ))}
            </ul>
            {colorsButton}
          </div>
        </>
      )}

      {calendar.isError && !calendar.data ? (
        <div className="panel" role="alert">
          <p>Could not load the calendar. {calendar.error.message}</p>
          <button type="button" className="button-secondary" onClick={() => calendar.refetch()}>
            Try again
          </button>
        </div>
      ) : view === "month" ? (
        <MonthView
          month={month}
          today={today}
          selected={selected}
          items={items}
          onMonth={(m) => {
            setCard(null);
            setSelectedDay(null);
            setParam({ month: m === monthOf(today) ? null : m });
          }}
          onSelect={setSelectedDay}
          onToday={() => {
            setSelectedDay(today);
            setParam({ month: null });
          }}
          onAddEvent={(day) => setEventDialog({ event: null, day })}
          onMarkDone={(item) => markDone.mutate(item)}
          onEdit={(item) => setEventDialog({ event: item.event, day: item.day })}
          markingDone={markingDone}
          size={size}
          openKey={cardItem?.key ?? null}
          onOpen={openCard}
        />
      ) : (
        <AgendaView
          today={today}
          items={items}
          openKey={cardItem?.key ?? null}
          onOpen={openCard}
          onMarkDone={(item) => markDone.mutate(item)}
          markingDone={markingDone}
        />
      )}
      {cardItem && card && (
        <ItemCard
          item={cardItem}
          anchor={card.anchor}
          today={today}
          onClose={() => setCard(null)}
          onMarkDone={(item) => markDone.mutate(item)}
          onEdit={(item) => setEventDialog({ event: item.event, day: item.day })}
          onDelete={async (item) => {
            await api.deleteCalendarEvent(item.event.id);
            await refresh();
          }}
          markingDone={markingDone === cardItem.key}
        />
      )}
      {calendar.isPending && (
        <p className="muted" role="status">
          Loading the calendar…
        </p>
      )}

      <EventDialog
        open={eventDialog !== null}
        event={eventDialog?.event ?? null}
        day={eventDialog?.day ?? today}
        categories={categories}
        onClose={() => setEventDialog(null)}
        onSave={saveEvent}
        onDelete={deleteEvent}
      />
      <ColorsDialog
        open={colorsOpen}
        onClose={() => setColorsOpen(false)}
        categories={categories}
        showAuthorization={showAuthorization}
        actions={categoryActions}
      />
    </div>
  );
}
