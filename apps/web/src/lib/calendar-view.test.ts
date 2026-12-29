// The Calendar page's view logic: items from the API and the authorization
// dates, their days, order, colors and labels. Every date written out.
import { describe, expect, it } from "vitest";
import type { AuthorizationDate, CalendarCategory, CalendarResponse } from "@dogear/shared";
import {
  agendaDayLabel,
  cardDayLabel,
  interviewWhen,
  authorizationLabel,
  buildItems,
  chipLabel,
  dayPanelTitle,
  formatWallTime,
  groupAgenda,
  itemsByDay,
  monthTitle,
  overdueDayLabel,
  rangeLabel,
} from "./calendar-view";

const cat = (id: string, builtin: CalendarCategory["builtin"], name: string | null, color: CalendarCategory["color"]): CalendarCategory => ({
  id,
  builtin,
  name,
  color,
  eventCount: 0,
  createdAt: "2026-12-01T00:00:00.000Z",
});
const CATEGORIES = [
  cat("i", "interviews", null, "clay"),
  cat("f", "follow_ups", null, "straw"),
  cat("a", "authorization", null, "sage"),
  cat("n", null, "Networking", "blue"),
];

// An instant at a local wall-clock time, so the tests hold in any time zone.
const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

const EMPTY: CalendarResponse = { interviews: [], followUps: [], personFollowUps: [], events: [] };
const interview = (id: string, scheduledAt: string, company = "Umbrella") => ({
  id,
  applicationId: `app-${id}`,
  company,
  roleTitle: "Software engineer",
  scheduledAt,
  type: "technical",
  durationMinutes: 45,
  linkOrLocation: null,
  notes: null,
});
const event = (id: string, date: string, time: string | null, categoryId: string | null = null) => ({
  id,
  title: `Event ${id}`,
  date,
  time,
  categoryId,
  note: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

describe("times and days", () => {
  it("a wall-clock time reads the same everywhere: 14:00 is 2:00 PM; the chip drops :00", () => {
    expect(formatWallTime("14:00")).toBe("2:00 PM");
    expect(formatWallTime("00:05")).toBe("12:05 AM");
    expect(formatWallTime("12:30")).toBe("12:30 PM");
    expect(formatWallTime("14:00", "short")).toBe("2 PM");
    expect(formatWallTime("10:30", "short")).toBe("10:30 AM");
  });
  it("labels from the mockups", () => {
    expect(monthTitle("2026-12")).toBe("December 2026");
    expect(dayPanelTitle("2026-12-24")).toBe("Thu, Dec 24");
    expect(agendaDayLabel("2026-12-23", "2026-12-22")).toBe("Wed 23");
    expect(agendaDayLabel("2027-01-01", "2026-12-22")).toBe("Fri Jan 1");
    expect(overdueDayLabel("2026-12-18")).toBe("Dec 18");
    expect(rangeLabel("2026-12-23", "2026-12-27")).toBe("Dec 23 – 27");
    expect(rangeLabel("2026-12-28", "2027-01-03")).toBe("Dec 28 – Jan 3");
  });
});

describe("items", () => {
  it("an interview's day is its local day; outside the range it is dropped", () => {
    const items = buildItems({
      calendar: { ...EMPTY, interviews: [interview("in", at(2026, 12, 24, 14)), interview("out", at(2027, 1, 3, 10))] },
      authorizationDates: [],
      categories: CATEGORIES,
      from: "2026-11-29",
      to: "2027-01-02",
    });
    expect(items.map((i) => [i.key, i.day, i.time])).toEqual([["interview:in", "2026-12-24", "14:00"]]);
  });

  it("colors: built-ins from their category, own events from theirs, no category (or a deleted one) is stone", () => {
    const items = buildItems({
      calendar: {
        personFollowUps: [],
        interviews: [interview("x", at(2026, 12, 24, 14))],
        followUps: [{ applicationId: "g", company: "Globex", roleTitle: "Product engineer", nextFollowUpOn: "2026-12-24", currentStatus: "applied" as const, notes: null }],
        events: [event("own", "2026-12-24", null, "n"), event("none", "2026-12-24", null), event("gone", "2026-12-24", null, "deleted-id")],
      },
      authorizationDates: [{ key: "p:end", day: "2026-12-24", kind: "period_end", periodType: "opt" }],
      categories: CATEGORIES,
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(Object.fromEntries(items.map((i) => [i.key, i.color]))).toEqual({
      "interview:x": "clay",
      "follow_up:g": "straw",
      "event:own": "blue",
      "event:none": "stone",
      "event:gone": "stone",
      "authorization:p:end": "sage",
    });
  });

  it("order on a day: timed items by time, then follow-ups, events (all day) and authorization dates", () => {
    const items = buildItems({
      calendar: {
        personFollowUps: [],
        interviews: [interview("pm", at(2026, 12, 24, 14))],
        followUps: [{ applicationId: "g", company: "Globex", roleTitle: "Product engineer", nextFollowUpOn: "2026-12-24", currentStatus: "applied" as const, notes: null }],
        events: [event("allday", "2026-12-24", null), event("am", "2026-12-24", "09:30")],
      },
      authorizationDates: [{ key: "p:end", day: "2026-12-24", kind: "period_end", periodType: "opt" }],
      categories: CATEGORIES,
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(itemsByDay(items).get("2026-12-24")!.map((i) => i.key)).toEqual([
      "event:am",
      "interview:pm",
      "follow_up:g",
      "event:allday",
      "authorization:p:end",
    ]);
  });

  it("chips (the mockup): '2 PM Umbrella', 'Globex', '10 AM Coffee chat', 'OPT ends', 'Filing opened'", () => {
    const items = buildItems({
      calendar: {
        personFollowUps: [],
        interviews: [interview("u", at(2026, 12, 24, 14))],
        followUps: [{ applicationId: "g", company: "Globex", roleTitle: "Product engineer", nextFollowUpOn: "2026-12-24", currentStatus: "applied" as const, notes: null }],
        events: [{ ...event("c", "2026-12-29", "10:00"), title: "Coffee chat" }],
      },
      authorizationDates: [
        { key: "p:end", day: "2027-01-01", kind: "period_end", periodType: "opt" },
        { key: "filing_opens", day: "2026-12-15", kind: "filing_opens" },
      ],
      categories: CATEGORIES,
      from: "2026-11-29",
      to: "2027-01-02",
    });
    // Filing opened Dec 15, before today (Dec 22): past tense (fix round 1).
    expect(items.map((i) => chipLabel(i, "2026-12-22"))).toEqual(["Filing opened", "2 PM Umbrella", "Globex", "10 AM Coffee chat", "OPT ends"]);
  });
});

describe("authorization labels (never 'deadline', never a limit date)", () => {
  const label = (d: Omit<AuthorizationDate, "key" | "day">, length: "short" | "long") =>
    authorizationLabel({ key: "k", day: "2026-12-24", ...d }, length, "2026-12-22");
  it("short (month chips) and long (agenda, day panel)", () => {
    expect(label({ kind: "period_end", periodType: "opt" }, "short")).toBe("OPT ends");
    expect(label({ kind: "period_end", periodType: "opt" }, "long")).toBe("OPT period ends");
    expect(label({ kind: "period_start", periodType: "stem_opt" }, "long")).toBe("STEM OPT period starts");
    expect(label({ kind: "period_start", periodType: "pre_completion_opt" }, "short")).toBe("Pre-completion OPT starts");
    expect(label({ kind: "filing_opens" }, "short")).toBe("Filing opens");
    expect(label({ kind: "filing_opens" }, "long")).toBe("OPT filing window opens");
    expect(label({ kind: "filing_closes" }, "long")).toBe("Usual last day to apply for OPT");
    expect(label({ kind: "stem_window_opens" }, "long")).toBe("STEM OPT window opens");
    expect(label({ kind: "program_end" }, "short")).toBe("Program ends");
    for (const kind of ["period_start", "period_end", "filing_opens", "filing_closes", "stem_window_opens", "program_end"] as const) {
      for (const length of ["short", "long"] as const) expect(label({ kind, periodType: "opt" }, length)).not.toMatch(/deadline/i);
    }
  });
});

describe("agenda grouping (today Tue, Dec 22, 2026)", () => {
  it("Overdue: missed follow-ups only, oldest first; Today; This week; Later; past interviews and events dropped", () => {
    const items = buildItems({
      calendar: {
        personFollowUps: [],
        interviews: [interview("past", at(2026, 12, 20, 15)), interview("thu", at(2026, 12, 24, 14))],
        followUps: [
          { applicationId: "acme", company: "Acme", roleTitle: "Backend engineer", nextFollowUpOn: "2026-12-18", currentStatus: "applied" as const, notes: null },
          { applicationId: "old", company: "Old", roleTitle: "x", nextFollowUpOn: "2026-11-02", currentStatus: "applied" as const, notes: null },
          { applicationId: "wayne", company: "Wayne", roleTitle: "Platform engineer", nextFollowUpOn: "2026-12-28", currentStatus: "applied" as const, notes: null },
        ],
        events: [event("past-event", "2026-12-21", null), event("today", "2026-12-22", "18:00")],
      },
      authorizationDates: [
        { key: "p:end", day: "2027-01-01", kind: "period_end", periodType: "opt" },
        { key: "p:start", day: "2026-02-02", kind: "period_start", periodType: "opt" },
      ],
      categories: CATEGORIES,
      from: "2026-01-17",
      to: "2027-02-20",
    });
    const groups = groupAgenda(items, "2026-12-22");
    const keys = (g: keyof typeof groups) => groups[g].map((i) => i.key);
    expect(keys("overdue")).toEqual(["follow_up:old", "follow_up:acme"]);
    expect(keys("today")).toEqual(["event:today"]);
    expect(keys("thisWeek")).toEqual(["interview:thu"]);
    expect(keys("later")).toEqual(["follow_up:wayne", "authorization:p:end"]);
  });
});

describe("card dates (browser-local time)", () => {
  it("a full day: 'Thursday, Dec 24, 2026'", () => {
    expect(cardDayLabel("2026-12-24")).toBe("Thursday, Dec 24, 2026");
    expect(cardDayLabel("2027-01-01")).toBe("Friday, Jan 1, 2027");
  });
  it("an interview's range from its start and duration: '2:00 – 2:45 PM'; across noon both halves; no duration, the start only", () => {
    expect(interviewWhen(at(2026, 12, 24, 14), 45)).toBe("Thursday, Dec 24, 2026 · 2:00 – 2:45 PM");
    expect(interviewWhen(at(2026, 12, 24, 11, 30), 45)).toBe("Thursday, Dec 24, 2026 · 11:30 AM – 12:15 PM");
    expect(interviewWhen(at(2026, 12, 24, 9), null)).toBe("Thursday, Dec 24, 2026 · 9:00 AM");
    expect(interviewWhen(at(2026, 12, 24, 23, 30), 60)).toBe("Thursday, Dec 24, 2026 · 11:30 PM – 12:30 AM");
  });
});

describe("person follow-ups (Outreach)", () => {
  const personFollowUp = (over: Partial<CalendarResponse["personFollowUps"][number]> = {}) => ({
    personId: "p1",
    name: "Dana Whitfield",
    status: "messaged" as const,
    followUpOn: "2026-12-24",
    applicationId: "job1",
    company: "Acme",
    roleTitle: "Backend Engineer",
    ...over,
  });

  it("one item per person, keyed by the person, in the Follow-ups color, labeled with the name", () => {
    const items = buildItems({
      calendar: { interviews: [], followUps: [], personFollowUps: [personFollowUp(), personFollowUp({ personId: "p2", name: "Sam Ortiz", followUpOn: "2026-12-28" })], events: [] },
      authorizationDates: [],
      categories: [cat("f", "follow_ups", null, "straw")],
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(items.map((i) => [i.key, i.kind, i.day, i.color, chipLabel(i, "2026-12-22")])).toEqual([
      ["person_follow_up:p1", "person_follow_up", "2026-12-24", "straw", "Dana Whitfield"],
      ["person_follow_up:p2", "person_follow_up", "2026-12-28", "straw", "Sam Ortiz"],
    ]);
  });

  it("a missed one is in the Agenda's Overdue group, next to job follow-ups", () => {
    const items = buildItems({
      calendar: { ...EMPTY, personFollowUps: [personFollowUp({ followUpOn: "2026-12-18" })] },
      authorizationDates: [],
      categories: undefined,
      from: "2026-01-01",
      to: "2027-02-20",
    });
    const groups = groupAgenda(items, "2026-12-22");
    expect(groups.overdue.map((i) => i.key)).toEqual(["person_follow_up:p1"]);
  });
});

// Fix round 1: the tense follows the user's own day; today counts as present.
describe("authorization labels in the right tense", () => {
  const today = "2026-12-29";
  const at = (day: string, kind: AuthorizationDate["kind"], periodType?: AuthorizationDate["periodType"]) =>
    ({ key: "k", day, kind, ...(periodType && { periodType }) }) as AuthorizationDate;
  it("past dates: ended, started, opened", () => {
    const past = "2026-12-28";
    expect(authorizationLabel(at(past, "period_end", "opt"), "short", today)).toBe("OPT ended");
    expect(authorizationLabel(at(past, "period_end", "opt"), "long", today)).toBe("OPT period ended");
    expect(authorizationLabel(at(past, "period_start", "stem_opt"), "short", today)).toBe("STEM OPT started");
    expect(authorizationLabel(at(past, "period_start", "stem_opt"), "long", today)).toBe("STEM OPT period started");
    expect(authorizationLabel(at(past, "filing_opens"), "short", today)).toBe("Filing opened");
    expect(authorizationLabel(at(past, "filing_opens"), "long", today)).toBe("OPT filing window opened");
    expect(authorizationLabel(at(past, "stem_window_opens"), "short", today)).toBe("STEM window opened");
    expect(authorizationLabel(at(past, "stem_window_opens"), "long", today)).toBe("STEM OPT window opened");
    expect(authorizationLabel(at(past, "program_end"), "short", today)).toBe("Program ended");
    // Nouns keep their wording.
    expect(authorizationLabel(at(past, "program_end"), "long", today)).toBe("Program end date");
    expect(authorizationLabel(at(past, "filing_closes"), "short", today)).toBe("Last day to apply");
  });
  it("today and later stay in the present", () => {
    expect(authorizationLabel(at(today, "period_end", "opt"), "short", today)).toBe("OPT ends");
    expect(authorizationLabel(at(today, "program_end"), "short", today)).toBe("Program ends");
    expect(authorizationLabel(at("2027-01-05", "filing_opens"), "long", today)).toBe("OPT filing window opens");
  });
});
