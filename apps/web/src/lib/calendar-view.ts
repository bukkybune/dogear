// View logic for the Calendar page: one list of dated items built from
// GET /calendar (interviews, follow-ups, own events) and the authorization
// dates (derived from GET /authorization, never stored), with their days,
// order, colors and labels.
import {
  agendaGroup,
  BUILTIN_DEFAULT_COLORS,
  NO_CATEGORY_COLOR,
  tense,
  type AgendaGroupName,
  type AuthorizationDate,
  type BuiltinCategory,
  type CalendarCategory,
  type CalendarColor,
  type CalendarDay,
  type CalendarEvent,
  type CalendarFollowUp,
  type CalendarInterview,
  type CalendarMonth,
  type CalendarPersonFollowUp,
  type CalendarResponse,
  type TenseVerb,
} from "@dogear/shared";
import { TYPE_LABELS } from "./authorization-view";
import { localDay } from "./dates";

export type CalendarItem = { key: string; day: CalendarDay; time: string | null; color: CalendarColor } & (
  | { kind: "interview"; interview: CalendarInterview }
  | { kind: "follow_up"; followUp: CalendarFollowUp }
  | { kind: "person_follow_up"; personFollowUp: CalendarPersonFollowUp }
  | { kind: "event"; event: CalendarEvent; category: CalendarCategory | null }
  | { kind: "authorization"; date: AuthorizationDate }
);

// A job's follow-up or a person's (Outreach): both have Mark done and Open in
// Tracker, and are Overdue once missed.
export type FollowUpItem = Extract<CalendarItem, { kind: "follow_up" | "person_follow_up" }>;
export const isFollowUpItem = (item: CalendarItem): item is FollowUpItem => item.kind === "follow_up" || item.kind === "person_follow_up";
// The job "Open in Tracker" goes to.
export const followUpJobId = (item: FollowUpItem) => (item.kind === "follow_up" ? item.followUp.applicationId : item.personFollowUp.applicationId);
// "Mark done: Globex follow-up" / "Mark done: follow-up with Dana Whitfield".
export const markDoneLabel = (item: FollowUpItem) =>
  item.kind === "follow_up" ? `Mark done: ${item.followUp.company} follow-up` : `Mark done: follow-up with ${item.personFollowUp.name}`;

const pad = (n: number) => String(n).padStart(2, "0");

// The local wall-clock time of an instant, "HH:MM".
export function localTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "14:00" → "2:00 PM" ("short": "2 PM", minutes only when not :00). A wall
// clock time: no time zone is involved, so it never shifts.
export function formatWallTime(time: string, length: "long" | "short" = "long"): string {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const suffix = h < 12 ? "AM" : "PM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return length === "short" && m === 0 ? `${hour} ${suffix}` : `${hour}:${pad(m)} ${suffix}`;
}

// --- Day labels (built in UTC from the day string, so nothing shifts) -------------

const asDate = (day: CalendarDay) => new Date(`${day}T00:00:00.000Z`);
const fmt = (day: CalendarDay, options: Intl.DateTimeFormatOptions) =>
  asDate(day).toLocaleDateString("en-US", { timeZone: "UTC", ...options });

export const monthTitle = (month: CalendarMonth) => fmt(`${month}-01`, { month: "long", year: "numeric" });
export const dayPanelTitle = (day: CalendarDay) => fmt(day, { weekday: "short", month: "short", day: "numeric" });
export const overdueDayLabel = (day: CalendarDay) => fmt(day, { month: "short", day: "numeric" });
export const dayLabelLong = (day: CalendarDay) => fmt(day, { weekday: "long", month: "long", day: "numeric", year: "numeric" });

// The cards' full day: "Thursday, Dec 24, 2026".
export const cardDayLabel = (day: CalendarDay) => fmt(day, { weekday: "long", month: "short", day: "numeric", year: "numeric" });

// An interview's day and time range in the browser's time zone:
// "Thursday, Dec 24, 2026 · 2:00 – 2:45 PM" (one AM/PM when both share it),
// or just the start without a duration.
export function interviewWhen(scheduledAt: string, durationMinutes: number | null): string {
  const start = new Date(scheduledAt);
  const day = cardDayLabel(localDay(start));
  const startTime = localTime(scheduledAt);
  if (!durationMinutes) return `${day} · ${formatWallTime(startTime)}`;
  const endTime = localTime(new Date(start.getTime() + durationMinutes * 60_000).toISOString());
  const [a, b] = [formatWallTime(startTime), formatWallTime(endTime)];
  const samePeriod = a.slice(-2) === b.slice(-2);
  return `${day} · ${samePeriod ? a.slice(0, -3) : a} – ${b}`;
}

// "Wed 23" in the current month, "Fri Jan 1" in another (the agenda mockup).
export function agendaDayLabel(day: CalendarDay, today: CalendarDay): string {
  const weekday = fmt(day, { weekday: "short" });
  const date = day.slice(0, 7) === today.slice(0, 7) ? String(Number(day.slice(8))) : fmt(day, { month: "short", day: "numeric" });
  return `${weekday} ${date}`;
}

// "Dec 23 – 27", or "Dec 28 – Jan 3" across months.
export function rangeLabel(start: CalendarDay, end: CalendarDay): string {
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return `${overdueDayLabel(start)} – ${sameMonth ? String(Number(end.slice(8))) : overdueDayLabel(end)}`;
}

// --- Authorization labels: never "deadline", never a "limit reached" date ------------

// `today` is the user's own day: a date before it reads in the past tense
// ("OPT ended"); today and later in the present. Nouns ("Program end date",
// "Last day to apply") stay as they are.
export function authorizationLabel(date: AuthorizationDate, length: "short" | "long", today: CalendarDay): string {
  const type = date.periodType ? TYPE_LABELS[date.periodType] : "";
  const verb = (v: TenseVerb) => tense(v, date.day, today);
  switch (date.kind) {
    case "period_start":
      return length === "short" ? `${type} ${verb("starts")}` : `${type} period ${verb("starts")}`;
    case "period_end":
      return length === "short" ? `${type} ${verb("ends")}` : `${type} period ${verb("ends")}`;
    case "filing_opens":
      return length === "short" ? `Filing ${verb("opens")}` : `OPT filing window ${verb("opens")}`;
    case "filing_closes":
      return length === "short" ? "Last day to apply" : "Usual last day to apply for OPT";
    case "stem_window_opens":
      return length === "short" ? `STEM window ${verb("opens")}` : `STEM OPT window ${verb("opens")}`;
    case "program_end":
      return length === "short" ? `Program ${verb("ends")}` : "Program end date";
  }
}

// --- Items ---------------------------------------------------------------------------

export function colorOfBuiltin(categories: readonly CalendarCategory[] | undefined, builtin: BuiltinCategory): CalendarColor {
  return categories?.find((c) => c.builtin === builtin)?.color ?? BUILTIN_DEFAULT_COLORS[builtin];
}

// Within a day: timed items by time, then the all-day ones (follow-ups,
// events, authorization dates). The key breaks every tie.
const KIND_ORDER = { interview: 0, follow_up: 1, person_follow_up: 2, event: 3, authorization: 4 } as const;
function compareItems(a: CalendarItem, b: CalendarItem): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  if ((a.time === null) !== (b.time === null)) return a.time === null ? 1 : -1;
  if (a.time !== null && b.time !== null && a.time !== b.time) return a.time < b.time ? -1 : 1;
  if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

export function buildItems({
  calendar,
  authorizationDates,
  categories,
  from,
  to,
}: {
  calendar: CalendarResponse;
  authorizationDates: readonly AuthorizationDate[];
  categories: readonly CalendarCategory[] | undefined;
  from: CalendarDay;
  to: CalendarDay;
}): CalendarItem[] {
  const inRange = (day: CalendarDay) => day >= from && day <= to;
  const items: CalendarItem[] = [];
  for (const interview of calendar.interviews) {
    // The API sends a day of slack on each side; keep the local days in range.
    const day = localDay(new Date(interview.scheduledAt));
    if (!inRange(day)) continue;
    const color = colorOfBuiltin(categories, "interviews");
    items.push({ key: `interview:${interview.id}`, kind: "interview", day, time: localTime(interview.scheduledAt), color, interview });
  }
  for (const followUp of calendar.followUps) {
    const color = colorOfBuiltin(categories, "follow_ups");
    items.push({ key: `follow_up:${followUp.applicationId}`, kind: "follow_up", day: followUp.nextFollowUpOn, time: null, color, followUp });
  }
  // Outreach: one per person (the API already names their most recent job).
  for (const personFollowUp of calendar.personFollowUps) {
    const color = colorOfBuiltin(categories, "follow_ups");
    items.push({ key: `person_follow_up:${personFollowUp.personId}`, kind: "person_follow_up", day: personFollowUp.followUpOn, time: null, color, personFollowUp });
  }
  for (const event of calendar.events) {
    const category = categories?.find((c) => c.id === event.categoryId && c.builtin === null) ?? null;
    items.push({ key: `event:${event.id}`, kind: "event", day: event.date, time: event.time, color: category?.color ?? NO_CATEGORY_COLOR, event, category });
  }
  for (const date of authorizationDates) {
    if (!inRange(date.day)) continue;
    items.push({ key: `authorization:${date.key}`, kind: "authorization", day: date.day, time: null, color: colorOfBuiltin(categories, "authorization"), date });
  }
  return items.sort(compareItems);
}

export function itemsByDay(items: readonly CalendarItem[]): Map<CalendarDay, CalendarItem[]> {
  const map = new Map<CalendarDay, CalendarItem[]>();
  for (const item of items) map.set(item.day, [...(map.get(item.day) ?? []), item]);
  return map;
}

// "2 PM Umbrella", "Globex", "10 AM Coffee chat", "OPT ends". Tablet chips
// leave the time out ({ time: false }): "Umbrella".
export function chipLabel(item: CalendarItem, today: CalendarDay, { time = true }: { time?: boolean } = {}): string {
  const at = time && item.time ? `${formatWallTime(item.time, "short")} ` : "";
  switch (item.kind) {
    case "interview":
      return `${at}${item.interview.company}`;
    case "follow_up":
      return item.followUp.company;
    case "person_follow_up":
      return item.personFollowUp.name;
    case "event":
      return `${at}${item.event.title}`;
    case "authorization":
      return authorizationLabel(item.date, "short", today);
  }
}

export function groupAgenda(items: readonly CalendarItem[], today: CalendarDay): Record<AgendaGroupName, CalendarItem[]> {
  const groups: Record<AgendaGroupName, CalendarItem[]> = { overdue: [], today: [], thisWeek: [], later: [] };
  for (const item of items) {
    const group = agendaGroup(item.kind, item.day, today);
    if (group) groups[group].push(item);
  }
  return groups;
}
