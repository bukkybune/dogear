import { describe, expect, it } from "vitest";
import {
  countUnemployment,
  findBaseOpt,
  jobPlacement,
  jobVerdict,
  leftWithStem,
  optSummary,
  stemSummary,
  warningLevel,
  type CounterJob,
  type CounterPeriod,
  type PeriodWithJobs,
} from "./unemployment";

// Every date is written out. "today" is always passed in, so these never
// depend on the real date or the machine's time zone.

const job = (startDate: string, endDate: string | null, hoursPerWeek = 40, extra: Partial<CounterJob> = {}): CounterJob => ({
  startDate,
  endDate,
  hoursPerWeek,
  paid: true,
  relatedToField: true,
  ...extra,
});
const opt = (startDate: string, endDate: string | null, jobs: CounterJob[] = []) =>
  ({ type: "opt" as const, startDate, endDate, jobs });
const stem = (startDate: string, endDate: string | null, jobs: CounterJob[] = []) =>
  ({ type: "stem_opt" as const, startDate, endDate, jobs });
const count = (p: PeriodWithJobs & { type: "opt" | "stem_opt" }, today: string) => countUnemployment(p, p.jobs, today);

describe("the mockup: OPT from Oct 1, 2026, first job on Nov 17, 2026", () => {
  const period = opt("2026-10-01", "2027-09-30", [job("2026-11-17", null)]);

  it("counts Oct 1 through Nov 16 = 47 days (Oct 1 is day 1)", () => {
    const result = optSummary(period, "2026-12-20");
    expect(result).toMatchObject({ used: 47, left: 43, limit: 90, over: 0 });
    expect(result.count.unemployedRanges).toEqual([{ start: "2026-10-01", end: "2026-11-16", days: 47 }]);
    expect(result.count).toMatchObject({ status: "running", employedToday: true, employedSince: "2026-11-17" });
  });

  it("with STEM OPT the limit becomes 150 in total, which would leave 103", () => {
    expect(leftWithStem(47)).toBe(103);
  });
});

describe("the worked example: OPT Feb 1, 2026 to Jan 31, 2027, today Sat, Jul 18, 2026", () => {
  const period = opt("2026-02-01", "2027-01-31", [
    job("2026-03-02", "2026-06-30", 40), // Job A
    job("2026-07-15", null, 25), // Job B, still working there
  ]);

  it("43 used (Feb 1 to Mar 1 = 29, Jul 1 to Jul 14 = 14), 47 left", () => {
    const result = optSummary(period, "2026-07-18");
    expect(result).toMatchObject({ used: 43, left: 47 });
    expect(result.count.unemployedRanges).toEqual([
      { start: "2026-02-01", end: "2026-03-01", days: 29 },
      { start: "2026-07-01", end: "2026-07-14", days: 14 },
    ]);
    expect(result.count.employedRanges).toEqual([
      { start: "2026-03-02", end: "2026-06-30", days: 121 },
      { start: "2026-07-15", end: "2026-07-18", days: 4 },
    ]);
  });

  it("107 left once STEM OPT (from Feb 1, 2027) is added: 150 - 43", () => {
    const stemPeriod = stem("2027-02-01", "2029-01-31");
    const result = stemSummary(stemPeriod, [period, stemPeriod], "2026-07-18");
    expect(result).toMatchObject({ optUsed: 43, stemUsed: 0, used: 43, left: 107, limit: 150, notes: [] });
    expect(result.base).toBe(period);
    expect(result.count.status).toBe("not_started");
  });
});

describe("today", () => {
  it("counts when there is no qualifying job today", () => {
    // Dec 1 to Dec 20, 2026, both included: 20 days.
    expect(count(opt("2026-12-01", "2027-11-30"), "2026-12-20").used).toBe(20);
    // A job that ended yesterday (Dec 19): only today counts.
    const result = count(opt("2026-12-01", "2027-11-30", [job("2026-12-01", "2026-12-19")]), "2026-12-20");
    expect(result.used).toBe(1);
    expect(result.unemployedRanges).toEqual([{ start: "2026-12-20", end: "2026-12-20", days: 1 }]);
    expect(result.employedToday).toBe(false);
  });

  it("the start date alone is day 1", () => {
    expect(count(opt("2026-12-20", "2027-12-19"), "2026-12-20").used).toBe(1);
  });
});

describe("hours: OPT from Oct 1, 2026, today Oct 31, 2026 (31 days)", () => {
  it("a 19-hour job does not stop the count; a 20-hour job does", () => {
    expect(count(opt("2026-10-01", "2027-09-30", [job("2026-10-01", null, 19)]), "2026-10-31").used).toBe(31);
    expect(count(opt("2026-10-01", "2027-09-30", [job("2026-10-01", null, 20)]), "2026-10-31").used).toBe(0);
  });

  it("OPT: two 10-hour related jobs combine to 20 and stop the count", () => {
    expect(count(opt("2026-10-01", "2027-09-30", [job("2026-10-01", null, 10), job("2026-10-01", null, 10)]), "2026-10-31").used).toBe(0);
    // Only while both run: the second starts Oct 11, so Oct 1 to Oct 10 counts.
    const staggered = count(opt("2026-10-01", "2027-09-30", [job("2026-10-01", null, 10), job("2026-10-11", null, 10)]), "2026-10-31");
    expect(staggered.unemployedRanges).toEqual([{ start: "2026-10-01", end: "2026-10-10", days: 10 }]);
    expect(jobVerdict(job("2026-10-01", null, 10), "opt")).toBe("combines");
  });

  it("STEM: two 10-hour jobs do NOT stop the count (20 hours per employer); one 20-hour job does", () => {
    const twoSmall = stem("2027-10-01", "2029-09-30", [job("2027-10-01", null, 10), job("2027-10-01", null, 10)]);
    expect(count(twoSmall, "2027-10-31").used).toBe(31);
    expect(jobVerdict(job("2027-10-01", null, 10), "stem_opt")).toBe("under_hours");
    expect(count(stem("2027-10-01", "2029-09-30", [job("2027-10-01", null, 20)]), "2027-10-31").used).toBe(0);
  });

  it("an unpaid related 20-hour job stops the count on OPT but not on STEM", () => {
    const unpaid = job("2026-10-01", null, 20, { paid: false });
    expect(count(opt("2026-10-01", "2027-09-30", [unpaid]), "2026-10-31").used).toBe(0);
    const unpaidStem = job("2027-10-01", null, 20, { paid: false });
    expect(count(stem("2027-10-01", "2029-09-30", [unpaidStem]), "2027-10-31").used).toBe(31);
    expect(jobVerdict(unpaidStem, "stem_opt")).toBe("unpaid_on_stem");
  });

  it("an unrelated 40-hour job does not stop the count", () => {
    const unrelated = job("2026-10-01", null, 40, { relatedToField: false });
    expect(count(opt("2026-10-01", "2027-09-30", [unrelated]), "2026-10-31").used).toBe(31);
    expect(jobVerdict(unrelated, "opt")).toBe("not_related");
  });

  it("overlapping jobs are never counted twice", () => {
    const overlapping = [job("2026-10-01", "2026-10-20", 40), job("2026-10-10", "2026-10-31", 40)];
    const result = count(opt("2026-10-01", "2027-09-30", overlapping), "2026-10-31");
    expect(result.used).toBe(0);
    expect(result.employedRanges).toEqual([{ start: "2026-10-01", end: "2026-10-31", days: 31 }]);
  });
});

describe("job dates against the period: OPT Oct 1, 2026 to Sep 30, 2027", () => {
  const period = (jobs: CounterJob[]) => opt("2026-10-01", "2027-09-30", jobs);

  it("a job outside the period is ignored", () => {
    const before = job("2026-01-01", "2026-06-30");
    const after = job("2027-10-01", null);
    expect(count(period([before, after]), "2026-10-31").used).toBe(31);
    expect(jobPlacement(before, period([]))).toBe("outside");
    expect(jobPlacement(after, period([]))).toBe("outside");
  });

  it("a job that starts before the period covers the period from its first day", () => {
    const early = job("2026-08-01", null);
    expect(count(period([early]), "2026-10-31").used).toBe(0);
    expect(jobPlacement(early, period([]))).toBe("starts_before");
  });

  it("a job with no end date runs through today, whenever today is", () => {
    const ongoing = job("2026-10-11", null);
    expect(count(period([ongoing]), "2026-10-31").used).toBe(10); // Oct 1 to Oct 10
    expect(count(period([ongoing]), "2027-03-01").used).toBe(10);
    expect(jobPlacement(ongoing, period([]))).toBe("ends_after"); // runs past Sep 30, 2027
  });

  it("a future-dated job changes nothing until it starts", () => {
    const offer = job("2027-01-04", null);
    const result = count(period([offer]), "2026-12-20");
    expect(result.used).toBe(81); // Oct 1 to Dec 20
    expect(result.employedToday).toBe(false);
  });

  it("a job inside the period is placed as inside", () => {
    expect(jobPlacement(job("2026-11-17", "2027-06-30"), period([]))).toBe("inside");
  });
});

describe("leap years", () => {
  it("Feb 1 to Mar 1, 2028 is 30 days (Feb 29 exists); in 2027 it is 29", () => {
    expect(count(opt("2028-02-01", "2029-01-31"), "2028-03-01").used).toBe(30);
    expect(count(opt("2027-02-01", "2028-01-31"), "2027-03-01").used).toBe(29);
  });

  it("a job ending Feb 28, 2028 leaves Feb 29 counted", () => {
    const result = count(opt("2028-02-01", "2029-01-31", [job("2028-02-01", "2028-02-28")]), "2028-03-01");
    expect(result.unemployedRanges).toEqual([{ start: "2028-02-29", end: "2028-03-01", days: 2 }]);
  });
});

describe("period status", () => {
  it("an ended period stops at its end date: Feb 1 to Feb 28, 2026 with no job = 28", () => {
    const result = count(opt("2026-02-01", "2026-02-28"), "2026-12-20");
    expect(result).toMatchObject({ status: "ended", used: 28, employedToday: false });
  });

  it("a period that has not started yet counts nothing", () => {
    expect(count(opt("2027-01-05", "2028-01-04"), "2026-12-20")).toMatchObject({ status: "not_started", used: 0, window: null });
  });

  it("an open end date counts through today", () => {
    expect(count(opt("2026-12-01", null), "2026-12-20")).toMatchObject({ status: "running", used: 20 });
  });

  it("goes past the limit and says by how much", () => {
    expect(optSummary(opt("2026-01-01", "2026-12-31"), "2026-04-07")).toMatchObject({ used: 97, left: 0, over: 7 });
  });
});

describe("which OPT a STEM period carries over from", () => {
  const bachelors = opt("2023-06-01", "2024-05-31", [job("2023-07-01", null)]); // 30 used
  const masters = opt("2026-02-01", "2027-01-31", [job("2026-03-02", "2026-06-30"), job("2026-07-15", null, 25)]); // 43 by Jul 18
  const mastersStem = stem("2027-02-01", "2029-01-31");

  it("the latest OPT before it, never an older one", () => {
    const periods = [bachelors, masters, mastersStem];
    expect(findBaseOpt(mastersStem, periods)).toBe(masters);
    expect(count(bachelors, "2026-07-18").used).toBe(30);
    expect(stemSummary(mastersStem, periods, "2026-07-18")).toMatchObject({ optUsed: 43, left: 107 });
  });

  it("OPT, STEM, STEM with no OPT between: the second STEM counts alone", () => {
    const first = stem("2024-06-01", "2026-05-31");
    const second = stem("2026-06-01", "2028-05-31");
    const periods: (PeriodWithJobs & { type: "opt" | "stem_opt" })[] = [bachelors, first, second];
    expect(findBaseOpt(first, periods)).toBe(bachelors);
    expect(findBaseOpt(second, periods)).toBeNull();
    expect(stemSummary(second, periods, "2026-06-10")).toMatchObject({ optUsed: 0, used: 10, notes: ["no_opt"] });
  });

  it("no OPT on file: STEM counts alone, with a note", () => {
    const alone = stem("2027-02-01", "2029-01-31");
    expect(stemSummary(alone, [alone], "2027-02-10")).toMatchObject({ optUsed: 0, stemUsed: 10, used: 10, left: 140, notes: ["no_opt"] });
  });

  it("a gap between OPT end and STEM start: carried over, with a note", () => {
    const late = stem("2027-03-01", "2029-02-28");
    expect(stemSummary(late, [masters, late], "2026-07-18")).toMatchObject({ optUsed: 43, notes: ["dates_not_consecutive"] });
  });

  it("each part keeps its own rules: an unpaid job counts on the OPT part only", () => {
    const optPart = opt("2026-10-01", "2026-10-31", [job("2026-10-01", null, 20, { paid: false })]);
    const stemPart = stem("2026-11-01", "2028-10-31", [job("2026-10-01", null, 20, { paid: false })]);
    expect(stemSummary(stemPart, [optPart, stemPart], "2026-11-10")).toMatchObject({ optUsed: 0, stemUsed: 10, used: 10 });
  });

  it("works for any period list shape (generic)", () => {
    const withId: (CounterPeriod & { id: string; jobs: CounterJob[] })[] = [{ id: "m", ...masters }];
    expect(findBaseOpt(mastersStem, withId)?.id).toBe("m");
  });
});

describe("warning level (the app's thresholds)", () => {
  const s = (left: number, over = 0) => ({ limit: 90, used: 90 - left + over, left, over });

  it("calm above 30 left, getting close at 30, at risk at 10, over past the limit", () => {
    expect(warningLevel(s(31), true, "running")).toBe("calm");
    expect(warningLevel(s(30), true, "running")).toBe("getting_close");
    expect(warningLevel(s(11), true, "running")).toBe("getting_close");
    expect(warningLevel(s(10), true, "running")).toBe("at_risk");
    expect(warningLevel(s(0, 3), false, "running")).toBe("over");
  });

  it("at risk with 30 or fewer left while not employed, only while running", () => {
    expect(warningLevel(s(30), false, "running")).toBe("at_risk");
    expect(warningLevel(s(31), false, "running")).toBe("calm");
    expect(warningLevel(s(30), false, "ended")).toBe("getting_close");
  });
});
