// The Calendar: own events, categories and their colors, and the pure date
// logic the page uses (month grid, agenda groups, authorization dates).
// Interviews and follow-ups are not stored here: they come from the Tracker's
// tables. Authorization dates are derived on the client and never stored.
import { z } from "zod";
import type { ApplicationStatus } from "./applications";
import { AUTHORIZATION_DATE_MAX, AUTHORIZATION_DATE_MIN, type AuthorizationType } from "./authorization/constants";
import { addDays, dayNumber, fromDayNumber, isCalendarDay, type CalendarDay } from "./authorization/days";
import { stemWindowOpens } from "./authorization/periods";
import type { AuthorizationResponse } from "./authorization/schemas";
import { optFilingWindow } from "./authorization/setup";
import type { OutreachStatus } from "./outreach";

// --- Colors and categories ----------------------------------------------------

// The 8 paper-journal colors. Only these keys are ever stored (a Postgres
// enum built from this list); the web app maps each key to a class, so no
// hex value and no inline style ever comes from data.
export const CALENDAR_COLORS = ["clay", "straw", "sage", "blue", "lilac", "peach", "rose", "stone"] as const;
export const calendarColorSchema = z.enum(CALENDAR_COLORS);
export type CalendarColor = z.infer<typeof calendarColorSchema>;

// Built-in categories: they cannot be renamed or deleted, only recolored.
export const BUILTIN_CATEGORIES = ["interviews", "follow_ups", "authorization"] as const;
export type BuiltinCategory = (typeof BUILTIN_CATEGORIES)[number];
export const BUILTIN_DEFAULT_COLORS: Record<BuiltinCategory, CalendarColor> = {
  interviews: "clay",
  follow_ups: "straw",
  authorization: "sage",
};
// Their names, in the UI and for "that name is taken" (ignoring case).
export const BUILTIN_CATEGORY_NAMES: Record<BuiltinCategory, string> = {
  interviews: "Interviews",
  follow_ups: "Follow-ups",
  authorization: "Authorization dates",
};
// Events with no category (and events whose category was deleted).
export const NO_CATEGORY_COLOR: CalendarColor = "stone";

export const MAX_CUSTOM_CATEGORIES = 10;
export const MAX_EVENTS_PER_USER = 500;
export const CATEGORY_NAME_MAX = 40;
export const EVENT_TITLE_MAX = 200;
export const EVENT_NOTE_MAX = 1000;
// GET /calendar answers at most this many days at once (both ends counted).
export const CALENDAR_RANGE_MAX_DAYS = 400;
// The agenda looks this many days ahead of today.
export const AGENDA_DAYS_AHEAD = 60;

// --- Request schemas ------------------------------------------------------------

export const calendarDaySchema = z
  .string()
  .refine(isCalendarDay, "Use a date like 2026-10-01.")
  .refine(
    (day) => day >= AUTHORIZATION_DATE_MIN && day <= AUTHORIZATION_DATE_MAX,
    `Use a date between ${AUTHORIZATION_DATE_MIN.slice(0, 4)} and ${AUTHORIZATION_DATE_MAX.slice(0, 4)}.`,
  );

// A wall-clock time, "HH:MM" (24-hour). Never a timestamp and never
// converted: 10:00 stays 10:00 in every time zone.
export const wallTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 14:30.");

const titleSchema = z.string().trim().min(1, "Enter a title.").max(EVENT_TITLE_MAX, `At most ${EVENT_TITLE_MAX} characters.`);
const noteSchema = z
  .string()
  .trim()
  .max(EVENT_NOTE_MAX, `At most ${EVENT_NOTE_MAX} characters.`)
  .transform((value) => (value === "" ? null : value));
const categoryNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a name.")
  .max(CATEGORY_NAME_MAX, `At most ${CATEGORY_NAME_MAX} characters.`);

const AT_LEAST_ONE_FIELD = {
  message: "Send at least one field to change.",
  when: (payload: { issues: readonly unknown[] }) => payload.issues.length === 0,
};

export const createCalendarEventSchema = z.strictObject({
  title: titleSchema,
  date: calendarDaySchema,
  time: wallTimeSchema.nullable().optional(),
  // One of the caller's own (custom) categories, or none.
  categoryId: z.uuid().nullable().optional(),
  note: noteSchema.nullable().optional(),
});

export const updateCalendarEventSchema = z
  .strictObject({
    title: titleSchema.optional(),
    date: calendarDaySchema.optional(),
    time: wallTimeSchema.nullable().optional(),
    categoryId: z.uuid().nullable().optional(),
    note: noteSchema.nullable().optional(),
  })
  .refine((input) => Object.keys(input).length > 0, AT_LEAST_ONE_FIELD);

export const createCategorySchema = z.strictObject({ name: categoryNameSchema, color: calendarColorSchema });

export const updateCategorySchema = z
  .strictObject({ name: categoryNameSchema.optional(), color: calendarColorSchema.optional() })
  .refine((input) => Object.keys(input).length > 0, AT_LEAST_ONE_FIELD);

const bothDays = (q: { from: string; to: string }) => isCalendarDay(q.from) && isCalendarDay(q.to);

export const calendarQuerySchema = z
  .strictObject({ from: calendarDaySchema, to: calendarDaySchema })
  // Zod still runs these when a day above failed, so each checks its input.
  .refine((q) => !bothDays(q) || q.to >= q.from, { path: ["to"], message: "The end of the range cannot be before its start." })
  .refine((q) => !bothDays(q) || q.to < q.from || dayNumber(q.to) - dayNumber(q.from) + 1 <= CALENDAR_RANGE_MAX_DAYS, {
    path: ["to"],
    message: `Ask for at most ${CALENDAR_RANGE_MAX_DAYS} days at once.`,
  });

export const calendarItemParamsSchema = z.strictObject({ id: z.uuid() });

// --- Responses -------------------------------------------------------------------

export type CalendarEvent = {
  id: string;
  title: string;
  date: CalendarDay;
  time: string | null; // "HH:MM", wall clock
  categoryId: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CalendarCategory = {
  id: string;
  builtin: BuiltinCategory | null; // null for the user's own categories
  name: string | null; // null for built-ins (the app names them)
  color: CalendarColor;
  eventCount: number;
  createdAt: string;
};

export type CalendarInterview = {
  id: string;
  applicationId: string;
  company: string;
  roleTitle: string;
  scheduledAt: string; // instant (ISO, UTC)
  type: string;
  durationMinutes: number | null;
  linkOrLocation: string | null; // free text; a link only when it is http(s)
  notes: string | null;
};

export type CalendarFollowUp = {
  applicationId: string;
  company: string;
  roleTitle: string;
  nextFollowUpOn: CalendarDay;
  currentStatus: ApplicationStatus;
  notes: string | null; // the application's notes
};

// A person's follow-up (Outreach): one per person, naming the job they were
// most recently linked to.
export type CalendarPersonFollowUp = {
  personId: string;
  name: string;
  status: OutreachStatus;
  followUpOn: CalendarDay;
  applicationId: string;
  company: string;
  roleTitle: string;
};

export type CalendarResponse = {
  interviews: CalendarInterview[];
  followUps: CalendarFollowUp[];
  personFollowUps: CalendarPersonFollowUp[];
  events: CalendarEvent[];
};

// --- Month grid --------------------------------------------------------------------

export type CalendarMonth = string; // "YYYY-MM"

export const isCalendarMonth = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
export const monthOf = (day: CalendarDay): CalendarMonth => day.slice(0, 7);

export function addMonthsToMonth(month: CalendarMonth, n: number): CalendarMonth {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) + n;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

// 0 = Sunday ... 6 = Saturday. Day 0 (1970-01-01) was a Thursday.
export const weekday = (day: CalendarDay) => (((dayNumber(day) + 4) % 7) + 7) % 7;

// The weeks shown for a month: Sunday to Saturday, from the week holding the
// 1st to the week holding the last day (4 to 6 rows), with the days of the
// months around it filling the first and last rows.
export function monthGrid(month: CalendarMonth): CalendarDay[][] {
  const first = `${month}-01`;
  const last = addDays(`${addMonthsToMonth(month, 1)}-01`, -1);
  const start = addDays(first, -weekday(first));
  const end = addDays(last, 6 - weekday(last));
  const weeks: CalendarDay[][] = [];
  for (let n = dayNumber(start); n <= dayNumber(end); n += 7) {
    weeks.push(Array.from({ length: 7 }, (_, i) => fromDayNumber(n + i)));
  }
  return weeks;
}

export function monthGridRange(month: CalendarMonth): { from: CalendarDay; to: CalendarDay } {
  const weeks = monthGrid(month);
  return { from: weeks[0]![0]!, to: weeks[weeks.length - 1]![6]! };
}

// --- Agenda ---------------------------------------------------------------------------

export type AgendaKind = "interview" | "follow_up" | "person_follow_up" | "event" | "authorization";
export type AgendaGroupName = "overdue" | "today" | "thisWeek" | "later";

// "This week" runs through the coming Sunday (the mockup: on Tue, Dec 22 it
// is Dec 23 to 27). On a Sunday it is empty: tomorrow is already "Later".
export function endOfWeek(today: CalendarDay): CalendarDay {
  return addDays(today, (7 - weekday(today)) % 7);
}

export function agendaRange(today: CalendarDay) {
  const weekEnd = endOfWeek(today);
  return {
    thisWeek: weekEnd > today ? { start: addDays(today, 1), end: weekEnd } : null,
    later: { start: addDays(weekEnd, 1), end: addDays(today, AGENDA_DAYS_AHEAD) },
  };
}

// Which group an item goes in, or null when the agenda does not list it.
// Overdue holds missed follow-ups only: past interviews, events and dates
// are not listed (they stay on the Month view).
export function agendaGroup(kind: AgendaKind, day: CalendarDay, today: CalendarDay): AgendaGroupName | null {
  if (day < today) return kind === "follow_up" || kind === "person_follow_up" ? "overdue" : null;
  if (day === today) return "today";
  if (day > addDays(today, AGENDA_DAYS_AHEAD)) return null;
  return day <= endOfWeek(today) ? "thisWeek" : "later";
}

// --- Authorization dates ----------------------------------------------------------------

export type AuthorizationDateKind =
  | "period_start"
  | "period_end"
  | "filing_opens"
  | "filing_closes"
  | "stem_window_opens"
  | "program_end";

export type AuthorizationDate = {
  key: string;
  day: CalendarDay;
  kind: AuthorizationDateKind;
  periodType?: AuthorizationType;
};

// Dates the Authorization module already knows, for the calendar. Estimates:
// never stored. Nothing while the module is hidden. No "limit reached" dates.
// - Every period's start and (known) end.
// - The program end date from the setup answers.
// - The OPT filing window (opens, usual last day), only before applying: the
//   answer is "student" or "graduated, not applied", and no OPT or STEM OPT
//   period is on file yet.
// - The STEM OPT window's first day for each OPT with an end date, only while
//   no STEM OPT period exists (as on the Authorization page).
export function authorizationDates(auth: AuthorizationResponse): AuthorizationDate[] {
  if (!auth.enabled) return [];
  const out: AuthorizationDate[] = [];
  for (const p of auth.periods) {
    out.push({ key: `${p.id}:start`, day: p.startDate, kind: "period_start", periodType: p.type });
    if (p.endDate) out.push({ key: `${p.id}:end`, day: p.endDate, kind: "period_end", periodType: p.type });
  }
  const hasCounted = auth.periods.some((p) => p.type === "opt" || p.type === "stem_opt");
  const programEnd = auth.setup?.programEndDate ?? null;
  if (programEnd) {
    out.push({ key: "program_end", day: programEnd, kind: "program_end" });
    const beforeApplying = auth.setup?.situation === "student" || auth.setup?.situation === "graduated_not_applied";
    const window = optFilingWindow(programEnd);
    if (beforeApplying && !hasCounted && window) {
      out.push({ key: "filing_opens", day: window.opens, kind: "filing_opens" });
      out.push({ key: "filing_closes", day: window.closes, kind: "filing_closes" });
    }
  }
  if (!auth.periods.some((p) => p.type === "stem_opt")) {
    for (const p of auth.periods) {
      if (p.type === "opt" && p.endDate) {
        out.push({ key: `${p.id}:stem_window`, day: stemWindowOpens(p.endDate, p.startDate), kind: "stem_window_opens" });
      }
    }
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.key < b.key ? -1 : 1));
}
