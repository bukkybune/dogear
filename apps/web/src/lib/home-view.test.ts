// The Home OPT bar: which state it shows, from the same counter the
// Authorization page uses (currentPeriod, optSummary / stemSummary,
// employedToday, warningLevel). Dates written out; today is Sun, Dec 27, 2026.
import { describe, expect, it } from "vitest";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse, EmploymentRecord } from "@dogear/shared";
import { greetingText, optBarModel, todayLine } from "./home-view";

const today = "2026-12-27";
const stamp = "2026-12-01T00:00:00.000Z";

const period = (over: Partial<AuthorizationPeriodWithJobs>): AuthorizationPeriodWithJobs => ({
  id: "p",
  type: "opt",
  startDate: "2026-12-16",
  endDate: "2027-12-15",
  note: null,
  priorUnemploymentDays: null,
  employer: null,
  workSchedule: null,
  createdAt: stamp,
  updatedAt: stamp,
  jobs: [],
  ...over,
});
const job = (over: Partial<EmploymentRecord>): EmploymentRecord => ({
  id: "j",
  employer: "Globex",
  jobTitle: null,
  startDate: "2026-12-20",
  endDate: null,
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  createdAt: stamp,
  updatedAt: stamp,
  ...over,
});
const auth = (periods: AuthorizationPeriodWithJobs[], enabled = true): AuthorizationResponse => ({ enabled, periods, setup: null });

describe("optBarModel", () => {
  it("not working: 12 of 90 used, 78 left, ticks at 60 and 80, the end date", () => {
    const bar = optBarModel(auth([period({})]), today)!;
    expect(bar).toMatchObject({ label: "OPT", working: false, limit: 90, used: 12, left: 78, endDate: "2027-12-15", level: "calm", employers: [] });
    expect(bar.ticks.map((t) => t.day)).toEqual([60, 80]);
    expect(bar.ticks.map((t) => Math.round(t.percent))).toEqual([67, 89]);
    expect(Math.round(bar.usedPercent)).toBe(13);
  });

  it("not working with few days left: the warning word comes from warningLevel", () => {
    // Started Sep 1: Sep 1 to Dec 27 is far past 90 days.
    expect(optBarModel(auth([period({ startDate: "2026-09-01" })]), today)).toMatchObject({ used: 118, left: 0, level: "over" });
    // Started Oct 7: 82 days used, 8 left.
    expect(optBarModel(auth([period({ startDate: "2026-10-07" })]), today)).toMatchObject({ used: 82, left: 8, level: "at_risk" });
  });

  it("working: the employer covering today, the period's days left, how much of it has passed", () => {
    const bar = optBarModel(auth([period({ jobs: [job({})] })]), today)!;
    expect(bar).toMatchObject({ working: true, employers: ["Globex"], used: 4, limit: 90, periodDaysLeft: 353, endDate: "2027-12-15" });
    // Dec 16 to Dec 27 is 12 of 365 days.
    expect(Math.round(bar.passedPercent! * 10) / 10).toBe(3.3);
  });

  it("working at several: the ones covering today, in start order; a job that ended or does not count is left out", () => {
    const bar = optBarModel(
      auth([
        period({
          jobs: [
            job({ id: "b", employer: "Initech", startDate: "2026-12-22", hoursPerWeek: 10 }),
            job({ id: "a", employer: "Globex", startDate: "2026-12-20", hoursPerWeek: 10 }),
            job({ id: "c", employer: "Ended Co", startDate: "2026-12-16", endDate: "2026-12-18" }),
            job({ id: "d", employer: "Unrelated Co", startDate: "2026-12-16", relatedToField: false }),
          ],
        }),
      ]),
      today,
    )!;
    expect(bar.working).toBe(true);
    expect(bar.employers).toEqual(["Globex", "Initech"]);
  });

  it("STEM OPT, days before it known: the 150 total, ticks at 120 and 140", () => {
    const stem = period({ id: "s", type: "stem_opt", startDate: "2026-12-16", endDate: "2028-12-15", priorUnemploymentDays: 43 });
    const bar = optBarModel(auth([stem]), today)!;
    expect(bar).toMatchObject({ label: "STEM OPT", limit: 150, used: 55, left: 95, stemUsed: 12, working: false });
    expect(bar.ticks.map((t) => t.day)).toEqual([120, 140]);
  });

  it("STEM OPT, days before it unknown: no total, no ticks, a link to Authorization", () => {
    const stem = period({ id: "s", type: "stem_opt", startDate: "2026-12-16", endDate: "2028-12-15" });
    const bar = optBarModel(auth([stem]), today)!;
    expect(bar).toMatchObject({ used: null, left: null, stemUsed: 12, ticks: [], level: "unknown", needsAuthorizationLink: true });
  });

  it("no end date saved: what is known, plus a link to Authorization", () => {
    const bar = optBarModel(auth([period({ endDate: null })]), today)!;
    expect(bar).toMatchObject({ endDate: null, periodDaysLeft: null, used: 12, needsAuthorizationLink: true });
    const working = optBarModel(auth([period({ endDate: null, jobs: [job({})] })]), today)!;
    expect(working).toMatchObject({ working: true, passedPercent: null, needsAuthorizationLink: true });
  });

  it("hidden: when the module is hidden, outside any running period, or with only CPT or Other", () => {
    expect(optBarModel(auth([period({})], false), today)).toBeNull();
    expect(optBarModel(auth([period({ startDate: "2027-01-04", endDate: "2028-01-03" })]), today)).toBeNull(); // not started
    expect(optBarModel(auth([period({ startDate: "2025-06-01", endDate: "2026-05-31" })]), today)).toBeNull(); // ended
    expect(optBarModel(auth([period({ type: "cpt", employer: "Acme", workSchedule: "part_time" })]), today)).toBeNull();
    expect(optBarModel(auth([]), today)).toBeNull();
  });
});

describe("greetingText", () => {
  it("uses the first word of Your name, or no name", () => {
    expect(greetingText("morning", "Sam Rivera")).toBe("Good morning, Sam");
    expect(greetingText("evening", "  Sam  ")).toBe("Good evening, Sam");
    expect(greetingText("afternoon", "Oluwaseun")).toBe("Good afternoon, Oluwaseun");
    expect(greetingText("morning", null)).toBe("Good morning");
    expect(greetingText("morning", "   ")).toBe("Good morning");
  });
});

// Fix round 1: a Waiting row's closing date in the right tense.
describe("todayLine: the closing date's tense", () => {
  const now = new Date(2026, 11, 27, 9, 0);
  const waiting = (closesOn: string | null) =>
    ({ kind: "waiting", key: "w", applicationId: "a", company: "Acme", roleTitle: "Analyst", since: "2026-12-20", days: 7, closesOn }) as const;
  it("closes / closed / closes today", () => {
    expect(todayLine(waiting("2026-12-30"), today, now)).toBe("Saved 7 days ago · closes Dec 30");
    expect(todayLine(waiting("2026-12-26"), today, now)).toBe("Saved 7 days ago · closed Dec 26");
    expect(todayLine(waiting(today), today, now)).toBe("Saved 7 days ago · closes today");
  });
});
