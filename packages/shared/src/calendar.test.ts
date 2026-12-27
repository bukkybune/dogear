// The Calendar's shared rules. Every date written out; "today" is Tue,
// Dec 22, 2026 (the mockups' date) unless a test says otherwise.
import { describe, expect, it } from "vitest";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse } from "./authorization/schemas";
import {
  agendaGroup,
  agendaRange,
  authorizationDates,
  calendarColorSchema,
  calendarQuerySchema,
  CALENDAR_COLORS,
  createCalendarEventSchema,
  createCategorySchema,
  endOfWeek,
  monthGrid,
  monthGridRange,
  addMonthsToMonth,
  updateCalendarEventSchema,
  updateCategorySchema,
  weekday,
} from "./calendar";

const TODAY = "2026-12-22";

describe("colors: one of 8 fixed keys, nothing else", () => {
  it("accepts the 8 keys", () => {
    expect(CALENDAR_COLORS).toEqual(["clay", "straw", "sage", "blue", "lilac", "peach", "rose", "stone"]);
    for (const c of CALENDAR_COLORS) expect(calendarColorSchema.safeParse(c).success).toBe(true);
  });
  it("rejects hex values, CSS, other names, case changes and blanks", () => {
    for (const bad of ["#A64B30", "A64B30", "red", "Clay", "clay ", "", "rgb(1,2,3)", "url(x)", null, 3]) {
      expect(calendarColorSchema.safeParse(bad).success, String(bad)).toBe(false);
    }
    expect(createCategorySchema.safeParse({ name: "Networking", color: "#ff0000" }).success).toBe(false);
    expect(updateCategorySchema.safeParse({ color: "teal" }).success).toBe(false);
  });
});

describe("categories: name rules", () => {
  it("trims, needs 1 to 40 characters, and an edit needs a field", () => {
    expect(createCategorySchema.parse({ name: "  Career fair ", color: "lilac" }).name).toBe("Career fair");
    expect(createCategorySchema.safeParse({ name: "   ", color: "lilac" }).success).toBe(false);
    expect(createCategorySchema.safeParse({ name: "x".repeat(41), color: "lilac" }).success).toBe(false);
    expect(updateCategorySchema.safeParse({}).success).toBe(false);
    expect(createCategorySchema.safeParse({ name: "A", color: "sage", builtin: "interviews" }).success).toBe(false);
  });
});

describe("events: title, date-only day, optional wall-clock time", () => {
  it("accepts an all-day event and a timed one", () => {
    expect(createCalendarEventSchema.parse({ title: "Career fair", date: "2026-12-30" })).toMatchObject({ title: "Career fair" });
    expect(createCalendarEventSchema.parse({ title: "Coffee chat", date: "2026-12-29", time: "10:00", note: " " }).note).toBeNull();
  });
  it("rejects a timestamp as the date, a 12-hour or out-of-range time, a userId", () => {
    expect(createCalendarEventSchema.safeParse({ title: "A", date: "2026-12-29T10:00:00Z" }).success).toBe(false);
    for (const t of ["10:00 AM", "24:00", "9:00", "10:60", "10:00:00"]) {
      expect(createCalendarEventSchema.safeParse({ title: "A", date: "2026-12-29", time: t }).success, t).toBe(false);
    }
    expect(createCalendarEventSchema.safeParse({ title: "A", date: "2026-12-29", userId: "x" }).success).toBe(false);
    expect(updateCalendarEventSchema.safeParse({}).success).toBe(false);
  });
});

describe("GET /calendar range", () => {
  it("from and to are days, to on or after from, at most 400 days", () => {
    expect(calendarQuerySchema.safeParse({ from: "2026-11-29", to: "2027-01-02" }).success).toBe(true);
    expect(calendarQuerySchema.safeParse({ from: "2026-12-22", to: "2026-12-22" }).success).toBe(true);
    expect(calendarQuerySchema.safeParse({ from: "2026-12-23", to: "2026-12-22" }).success).toBe(false);
    expect(calendarQuerySchema.safeParse({ from: "2026-01-01", to: "2027-02-04" }).success).toBe(true); // 400 days
    expect(calendarQuerySchema.safeParse({ from: "2026-01-01", to: "2027-02-05" }).success).toBe(false); // 401
    expect(calendarQuerySchema.safeParse({ from: "2026-12-22" }).success).toBe(false);
    expect(calendarQuerySchema.safeParse({ from: "12/22/2026", to: "2026-12-30" }).success).toBe(false);
  });
});

describe("month grid", () => {
  it("December 2026 (the mockup): Sun Nov 29 to Sat Jan 2, 5 weeks", () => {
    const weeks = monthGrid("2026-12");
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(weeks[3]![2]).toBe("2026-12-22");
    expect(weeks[4]).toEqual(["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(monthGridRange("2026-12")).toEqual({ from: "2026-11-29", to: "2027-01-02" });
  });
  it("February 2026 starts on a Sunday and fits 4 weeks; August 2026 needs 6", () => {
    expect(monthGrid("2026-02")).toHaveLength(4);
    expect(monthGrid("2026-02")[0]![0]).toBe("2026-02-01");
    expect(monthGrid("2026-08")).toHaveLength(6);
    expect(monthGrid("2026-08")[0]![6]).toBe("2026-08-01");
  });
  it("leap year: February 2028 ends on the 29th", () => {
    expect(monthGrid("2028-02").flat()).toContain("2028-02-29");
    expect(monthGrid("2028-02").flat()).toContain("2028-03-01"); // trailing day of the last row
  });
  it("months move across years; weekdays are right", () => {
    expect(addMonthsToMonth("2026-12", 1)).toBe("2027-01");
    expect(addMonthsToMonth("2027-01", -1)).toBe("2026-12");
    expect(addMonthsToMonth("2026-12", -12)).toBe("2025-12");
    expect(weekday("2026-12-22")).toBe(2); // Tuesday
    expect(weekday("2026-12-27")).toBe(0); // Sunday
  });
});

describe("agenda groups (the mockup: today Tue Dec 22, 2026)", () => {
  it("Overdue holds missed follow-ups only; past interviews, events and dates are not listed", () => {
    expect(agendaGroup("follow_up", "2026-12-18", TODAY)).toBe("overdue");
    expect(agendaGroup("follow_up", "2024-01-01", TODAY)).toBe("overdue");
    expect(agendaGroup("interview", "2026-12-18", TODAY)).toBeNull();
    expect(agendaGroup("event", "2026-12-21", TODAY)).toBeNull();
    expect(agendaGroup("authorization", "2026-12-15", TODAY)).toBeNull();
  });
  it("Today, This week (Dec 23 to 27), Later (Dec 28 onward, through 60 days)", () => {
    expect(agendaGroup("follow_up", TODAY, TODAY)).toBe("today");
    expect(agendaGroup("interview", TODAY, TODAY)).toBe("today");
    expect(agendaGroup("follow_up", "2026-12-23", TODAY)).toBe("thisWeek");
    expect(agendaGroup("interview", "2026-12-27", TODAY)).toBe("thisWeek");
    expect(agendaGroup("follow_up", "2026-12-28", TODAY)).toBe("later");
    expect(agendaGroup("authorization", "2027-01-01", TODAY)).toBe("later");
    expect(agendaGroup("event", "2027-02-20", TODAY)).toBe("later"); // today + 60
    expect(agendaGroup("event", "2027-02-21", TODAY)).toBeNull(); // today + 61
    expect(agendaRange(TODAY)).toEqual({
      thisWeek: { start: "2026-12-23", end: "2026-12-27" },
      later: { start: "2026-12-28", end: "2027-02-20" },
    });
  });
  it("on a Sunday there is no This week; on a Saturday it is one day", () => {
    expect(endOfWeek("2026-12-27")).toBe("2026-12-27");
    expect(agendaRange("2026-12-27").thisWeek).toBeNull();
    expect(agendaGroup("follow_up", "2026-12-28", "2026-12-27")).toBe("later");
    expect(agendaRange("2026-12-26").thisWeek).toEqual({ start: "2026-12-27", end: "2026-12-27" });
  });
});

const period = (id: string, type: AuthorizationPeriodWithJobs["type"], startDate: string, endDate: string | null): AuthorizationPeriodWithJobs => ({
  id,
  type,
  startDate,
  endDate,
  note: null,
  priorUnemploymentDays: null,
  employer: null,
  workSchedule: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  jobs: [],
});
const auth = (over: Partial<AuthorizationResponse>): AuthorizationResponse => ({ enabled: true, setup: null, periods: [], ...over });
const setup = (situation: NonNullable<AuthorizationResponse["setup"]>["situation"], programEndDate: string | null) => ({
  situation,
  programEndDate,
  requestedStartDate: null,
  skippedAt: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
});

describe("authorization dates (estimates, never stored)", () => {
  it("period starts and ends, and the STEM window's first day while no STEM period exists", () => {
    const dates = authorizationDates(auth({ periods: [period("o", "opt", "2026-02-02", "2027-01-01")] }));
    expect(dates.map((d) => [d.day, d.kind])).toEqual([
      ["2026-02-02", "period_start"],
      ["2026-10-03", "stem_window_opens"], // Jan 1, 2027 - 90 days
      ["2027-01-01", "period_end"],
    ]);
  });
  it("no STEM window once a STEM OPT period exists; an open end has no end date", () => {
    const dates = authorizationDates(
      auth({ periods: [period("o", "opt", "2025-02-03", "2026-02-01"), period("s", "stem_opt", "2026-02-02", null)] }),
    );
    expect(dates.map((d) => d.kind)).toEqual(["period_start", "period_end", "period_start"]);
  });
  it("a short OPT: the STEM window never opens before the OPT started", () => {
    const dates = authorizationDates(auth({ periods: [period("o", "opt", "2026-12-01", "2027-01-15")] }));
    expect(dates.find((d) => d.kind === "stem_window_opens")?.day).toBe("2026-12-01");
  });
  it("graduated, not applied: program end, filing window opens (90 days before) and its usual last day (60 after)", () => {
    const dates = authorizationDates(auth({ setup: setup("graduated_not_applied", "2027-05-14") }));
    expect(dates.map((d) => [d.day, d.kind])).toEqual([
      ["2027-02-13", "filing_opens"],
      ["2027-05-14", "program_end"],
      ["2027-07-13", "filing_closes"],
    ]);
  });
  it("no filing window after applying, or once an OPT period is on file; the program end stays", () => {
    expect(authorizationDates(auth({ setup: setup("applied_waiting", "2027-05-14") })).map((d) => d.kind)).toEqual(["program_end"]);
    const withOpt = authorizationDates(auth({ setup: setup("student", "2027-05-14"), periods: [period("o", "opt", "2027-06-01", null)] }));
    expect(withOpt.map((d) => d.kind)).toEqual(["program_end", "period_start"]);
  });
  it("nothing while the module is hidden; never a 'limit reached' date", () => {
    expect(authorizationDates(auth({ enabled: false, periods: [period("o", "opt", "2026-02-02", "2027-01-01")] }))).toEqual([]);
    const kinds = new Set(authorizationDates(auth({ periods: [period("o", "opt", "2026-02-02", "2027-01-01")] })).map((d) => d.kind));
    expect([...kinds].some((k) => /limit|reach/.test(k))).toBe(false);
  });
});

describe("agendaGroup for person follow-ups (Outreach)", () => {
  it("a missed one is Overdue, like a job's follow-up; otherwise grouped by day", () => {
    expect(agendaGroup("person_follow_up", "2026-12-20", "2026-12-22")).toBe("overdue");
    expect(agendaGroup("person_follow_up", "2026-12-22", "2026-12-22")).toBe("today");
    expect(agendaGroup("person_follow_up", "2026-12-24", "2026-12-22")).toBe("thisWeek");
  });
});
