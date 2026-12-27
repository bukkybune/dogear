// Home: the greeting, the Today rows, Closing soon and the OPT bar's ticks.
// Days are the user's calendar days: every test turns instants into days in
// a fixed time zone (Chicago), so midnight cases are real.
import { describe, expect, it } from "vitest";
import {
  CLOSING_SOON_DAYS,
  closingSoon,
  greetingPart,
  homeCalendarRange,
  INTERVIEW_DAYS_AHEAD,
  optTicks,
  TODAY_MAX_ROWS,
  TODAY_MAX_WAITING,
  todayRows,
  WAITING_AFTER_DAYS,
  type HomeInterview,
  type HomeJob,
  type HomePersonFollowUp,
} from "./home";

const CHICAGO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" });
const toDay = (iso: string) => CHICAGO.format(new Date(iso));
// Sunday, Dec 27, 2026, 9:00 AM in Chicago.
const now = new Date("2026-12-27T15:00:00.000Z");
const today = "2026-12-27";
const ctx = { now, today, toDay };

const job = (over: Partial<HomeJob> = {}): HomeJob => ({
  id: "j1",
  company: "Acme",
  roleTitle: "Data Analyst",
  currentStatus: "applied",
  nextFollowUpOn: null,
  closesOn: null,
  lastActivityAt: "2026-12-26T15:00:00.000Z",
  nextInterview: null,
  ...over,
});
const interview = (id: string, scheduledAt: string, over: Partial<HomeInterview> = {}): HomeInterview => ({
  id,
  applicationId: `job-${id}`,
  company: "Northwind Health",
  roleTitle: "Analyst",
  scheduledAt,
  type: "phone_screen",
  ...over,
});
const person = (id: string, followUpOn: string): HomePersonFollowUp => ({
  personId: id,
  name: `Person ${id}`,
  followUpOn,
  applicationId: `job-${id}`,
  company: "Acme",
  roleTitle: "Data Analyst",
});
const rows = (input: Partial<Parameters<typeof todayRows>[0]>) =>
  todayRows({ jobs: [], interviews: [], personFollowUps: [], ...input }, ctx);
const keys = (input: Partial<Parameters<typeof todayRows>[0]>) => rows(input).rows.map((r) => r.key);

describe("the constants", () => {
  it("match the approved rules", () => {
    expect(WAITING_AFTER_DAYS).toBe(5);
    expect(TODAY_MAX_ROWS).toBe(6);
    expect(TODAY_MAX_WAITING).toBe(3);
    expect(INTERVIEW_DAYS_AHEAD).toBe(2);
    expect(CLOSING_SOON_DAYS).toBe(7);
  });
});

describe("greetingPart", () => {
  it.each([
    [0, "evening"],
    [4, "evening"],
    [5, "morning"],
    [11, "morning"],
    [12, "afternoon"],
    [17, "afternoon"],
    [18, "evening"],
    [23, "evening"],
  ] as const)("%i:00 is %s", (hour, part) => {
    expect(greetingPart(hour)).toBe(part);
  });
});

describe("Today: follow-ups", () => {
  it("a job's follow-up date today or earlier is a row; tomorrow is not", () => {
    const result = rows({
      jobs: [
        job({ id: "late", nextFollowUpOn: "2026-12-24" }),
        job({ id: "due", nextFollowUpOn: today }),
        job({ id: "soon", nextFollowUpOn: "2026-12-28" }),
      ],
    });
    expect(result.rows.map((r) => r.key)).toEqual(["follow_up:late", "follow_up:due"]);
    expect(result.rows[0]).toMatchObject({ kind: "follow_up", day: "2026-12-24", overdue: true, applicationId: "late", person: null });
    expect(result.rows[1]).toMatchObject({ day: today, overdue: false });
  });

  it("a person's follow-up date today or earlier is a row with their name and job", () => {
    const result = rows({ personFollowUps: [person("p1", "2026-12-20"), person("p2", "2026-12-30")] });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ key: "person_follow_up:p1", kind: "follow_up", applicationId: "job-p1", person: { id: "p1", name: "Person p1" }, overdue: true });
  });

  it("oldest first, whatever their kind", () => {
    expect(
      keys({
        jobs: [job({ id: "a", nextFollowUpOn: "2026-12-26" })],
        personFollowUps: [person("b", "2026-12-21"), person("c", today)],
      }),
    ).toEqual(["person_follow_up:b", "follow_up:a", "person_follow_up:c"]);
  });
});

describe("Today: interviews", () => {
  it("from now through the end of the day after tomorrow, in the user's days", () => {
    const result = rows({
      interviews: [
        interview("past-today", "2026-12-27T14:00:00.000Z"), // 8:00 AM today, already over
        interview("later-today", "2026-12-27T20:00:00.000Z"), // 2:00 PM today
        interview("late-tonight", "2026-12-28T05:30:00.000Z"), // 11:30 PM today (Dec 28 in UTC)
        interview("two-days", "2026-12-30T05:00:00.000Z"), // 11:00 PM Tue Dec 29
        interview("three-days", "2026-12-30T07:00:00.000Z"), // 1:00 AM Wed Dec 30
      ],
    });
    expect(result.rows.map((r) => r.key)).toEqual(["interview:later-today", "interview:late-tonight", "interview:two-days"]);
    expect(result.rows[0]).toMatchObject({ kind: "interview", day: today, applicationId: "job-later-today", company: "Northwind Health" });
    expect(result.rows[2]).toMatchObject({ day: "2026-12-29" });
  });

  it("today's interviews come first (by time), then follow-ups, then the next two days", () => {
    expect(
      keys({
        interviews: [interview("tomorrow", "2026-12-28T16:00:00.000Z"), interview("today-b", "2026-12-27T22:00:00.000Z"), interview("today-a", "2026-12-27T18:00:00.000Z")],
        jobs: [job({ id: "f", nextFollowUpOn: "2026-12-25" })],
      }),
    ).toEqual(["interview:today-a", "interview:today-b", "follow_up:f", "interview:tomorrow"]);
  });
});

describe("Today: waiting", () => {
  const saved = (id: string, lastActivityAt: string, over: Partial<HomeJob> = {}) =>
    job({ id, currentStatus: "saved", lastActivityAt, ...over });

  it("still at Saved for 5 days or more; 4 days is not enough", () => {
    expect(keys({ jobs: [saved("four", "2026-12-23T18:00:00.000Z"), saved("five", "2026-12-22T18:00:00.000Z")] })).toEqual(["waiting:five"]);
    expect(rows({ jobs: [saved("five", "2026-12-22T18:00:00.000Z")] }).rows[0]).toMatchObject({ kind: "waiting", since: "2026-12-22", days: 5 });
  });

  it("counts the user's days: 11:30 PM local the night before is a day earlier than its UTC date", () => {
    // Dec 22, 05:30 UTC is Dec 21, 11:30 PM in Chicago: 6 days, not 5.
    expect(rows({ jobs: [saved("late", "2026-12-22T05:30:00.000Z")] }).rows[0]).toMatchObject({ since: "2026-12-21", days: 6 });
    // Dec 23, 04:00 UTC is Dec 22, 10:00 PM in Chicago: already 5 days.
    expect(keys({ jobs: [saved("edge", "2026-12-23T04:00:00.000Z")] })).toEqual(["waiting:edge"]);
  });

  it("not when another status, or when an interview is coming up", () => {
    expect(
      keys({
        jobs: [
          job({ id: "applied", lastActivityAt: "2026-12-01T18:00:00.000Z" }),
          saved("interview", "2026-12-01T18:00:00.000Z", { nextInterview: { scheduledAt: "2027-01-05T18:00:00.000Z", type: "technical" } }),
        ],
      }),
    ).toEqual([]);
  });

  it("jobs with a closing date first (soonest first), then the oldest", () => {
    expect(
      keys({
        jobs: [
          saved("old", "2026-11-01T18:00:00.000Z"),
          saved("closes-late", "2026-12-20T18:00:00.000Z", { closesOn: "2027-01-10" }),
          saved("newer", "2026-12-15T18:00:00.000Z"),
          saved("closes-soon", "2026-12-21T18:00:00.000Z", { closesOn: "2026-12-31" }),
        ],
      }),
    ).toEqual(["waiting:closes-soon", "waiting:closes-late", "waiting:old"]);
  });

  it("come last, after interviews in the next two days", () => {
    expect(
      keys({ jobs: [saved("w", "2026-12-01T18:00:00.000Z")], interviews: [interview("tue", "2026-12-29T16:00:00.000Z")] }),
    ).toEqual(["interview:tue", "waiting:w"]);
  });
});

describe("Today: limits and the count", () => {
  const saved = (n: number) => job({ id: `s${n}`, currentStatus: "saved", lastActivityAt: `2026-11-${String(10 + n).padStart(2, "0")}T18:00:00.000Z` });

  it("at most 3 waiting rows; the rest are counted as more saved jobs", () => {
    const result = rows({ jobs: [1, 2, 3, 4, 5].map(saved) });
    expect(result.rows.map((r) => r.key)).toEqual(["waiting:s1", "waiting:s2", "waiting:s3"]);
    expect(result).toMatchObject({ total: 5, moreSaved: 2, moreOther: 0 });
  });

  it("at most 6 rows in all; every row counts toward the total", () => {
    const followUps = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => job({ id: `f${n}`, nextFollowUpOn: `2026-12-${String(10 + n)}` }));
    const result = rows({ jobs: followUps });
    expect(result.rows).toHaveLength(6);
    expect(result).toMatchObject({ total: 8, moreSaved: 0, moreOther: 2 });
  });

  it("waiting rows give way to the others when the card is full", () => {
    const followUps = [1, 2, 3, 4].map((n) => job({ id: `f${n}`, nextFollowUpOn: `2026-12-2${n}` }));
    const result = rows({ jobs: [...followUps, ...[1, 2, 3, 4].map(saved)] });
    expect(result.rows.map((r) => r.kind)).toEqual(["follow_up", "follow_up", "follow_up", "follow_up", "waiting", "waiting"]);
    expect(result).toMatchObject({ total: 8, moreSaved: 2, moreOther: 0 });
  });

  it("nothing at all is zero", () => {
    expect(rows({})).toEqual({ rows: [], total: 0, moreSaved: 0, moreOther: 0 });
  });
});

describe("closingSoon", () => {
  const saved = (id: string, closesOn: string | null, over: Partial<HomeJob> = {}) => job({ id, currentStatus: "saved", closesOn, ...over });

  it("Saved jobs closing from today through today + 7, soonest first", () => {
    const list = closingSoon(
      [
        saved("yesterday", "2026-12-26"),
        saved("week", "2027-01-03"),
        saved("today", today),
        saved("eight", "2027-01-04"),
        saved("none", null),
        saved("applied", "2026-12-29", { currentStatus: "applied" }),
      ],
      today,
    );
    expect(list.map((j) => j.id)).toEqual(["today", "week"]);
  });

  it("at most 5", () => {
    const list = closingSoon([1, 2, 3, 4, 5, 6].map((n) => saved(`c${n}`, `2026-12-${27 + (n % 4)}`)), today);
    expect(list).toHaveLength(5);
    expect(list.map((j) => j.closesOn)).toEqual([...list.map((j) => j.closesOn)].sort());
  });
});

describe("optTicks", () => {
  it("sit at the warning thresholds: 30 and 10 days left", () => {
    expect(optTicks(90)).toEqual([60, 80]);
    expect(optTicks(150)).toEqual([120, 140]);
  });
});

describe("homeCalendarRange", () => {
  it("ends the day after tomorrow and spans the calendar's 400-day maximum, both ends included", () => {
    expect(homeCalendarRange(today)).toEqual({ from: "2025-11-25", to: "2026-12-29" });
  });
});
