import { describe, expect, it } from "vitest";
import {
  countUnemployment,
  explainJob,
  findBaseOpt,
  jobPlacement,
  jobVerdict,
  leftWithStem,
  optSummary,
  stemSummary,
  stemWarningLevel,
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
    const stemPeriod = { ...stem("2027-02-01", "2029-01-31"), priorUnemploymentDays: null };
    const result = stemSummary(stemPeriod, [period, stemPeriod], "2026-07-18");
    expect(result.before).toMatchObject({ source: "paired_opt", days: 43, opt: period });
    expect(result).toMatchObject({ stemUsed: 0, total: 43, left: 107, limit: 150, notes: [] });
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

describe("STEM OPT: days used before STEM come from, in order, a paired OPT, a typed number, or nowhere (unknown)", () => {
  // The job ends with the period: an open end would now count on the later
  // periods too (shared jobs), which these chain tests are not about.
  const bachelors = opt("2023-06-01", "2024-05-31", [job("2023-07-01", "2024-05-31")]); // 30 used
  // The worked example: 43 used by Jul 18, 2026.
  const masters = opt("2026-02-01", "2027-01-31", [job("2026-03-02", "2026-06-30"), job("2026-07-15", null, 25)]);
  const stemAfter = (prior: number | null = null) => ({ ...stem("2027-02-01", "2029-01-31"), priorUnemploymentDays: prior });

  it("(1) paired OPT, the worked example: 43 used, 47 left on OPT, 107 left once STEM is added", () => {
    expect(optSummary(masters, "2026-07-18")).toMatchObject({ used: 43, left: 47 });
    const s = stemAfter();
    const result = stemSummary(s, [masters, s], "2026-07-18");
    expect(result.before).toMatchObject({ source: "paired_opt", days: 43 });
    expect(result).toMatchObject({ stemUsed: 0, total: 43, left: 107, limit: 150, over: 0, notes: [] });
  });

  it("(1) wins over a typed number, with a note when they differ", () => {
    const s = stemAfter(40);
    const result = stemSummary(s, [masters, s], "2026-07-18");
    expect(result.before).toMatchObject({ source: "paired_opt", days: 43, typedDays: 40 });
    expect(result).toMatchObject({ total: 43, left: 107, notes: ["typed_differs"] });
    const same = stemAfter(43);
    expect(stemSummary(same, [masters, same], "2026-07-18").notes).toEqual([]);
  });

  it("(2) typed number, no OPT: STEM from Feb 1, 2027, today Mar 1, 2027: 29 STEM days, 72 used, 78 left", () => {
    const s = stemAfter(43);
    const result = stemSummary(s, [s], "2027-03-01");
    expect(result.before).toEqual({ source: "typed", days: 43 });
    expect(result).toMatchObject({ stemUsed: 29, total: 72, left: 78, over: 0 });
  });

  it("(3) unknown is never 0: no total, no remaining number", () => {
    const s = stemAfter(null);
    const result = stemSummary(s, [s], "2027-03-01");
    expect(result.before).toEqual({ source: "unknown", days: null });
    expect(result).toMatchObject({ stemUsed: 29, total: null, left: null, over: null });
  });

  it("the latest earlier OPT pairs, never an older one (two chains)", () => {
    const s = stemAfter();
    const result = stemSummary(s, [bachelors, masters, s], "2026-07-18");
    expect(result.before).toMatchObject({ source: "paired_opt", days: 43 });
    expect(findBaseOpt(s, [bachelors, masters, s])).toBe(masters);
    expect(count(bachelors, "2026-07-18").used).toBe(30); // its own count, never added in
  });

  it("OPT, STEM, STEM with no OPT between: the second STEM has no pair (typed, or unknown)", () => {
    const first = { ...stem("2024-06-01", "2026-05-31"), priorUnemploymentDays: null };
    const second = { ...stem("2026-06-01", "2028-05-31"), priorUnemploymentDays: null };
    const periods = [bachelors, first, second];
    expect(findBaseOpt(first, periods)).toBe(bachelors);
    expect(stemSummary(second, periods, "2026-06-10").before).toEqual({ source: "unknown", days: null });
    const typed = { ...second, priorUnemploymentDays: 12 };
    expect(stemSummary(typed, [bachelors, first, typed], "2026-06-10")).toMatchObject({ total: 22, left: 128 });
  });

  it("a gap between the OPT end and the STEM start: carried over, gap days not counted, counted for the note", () => {
    // OPT ends Jan 31, 2027; STEM starts Mar 1, 2027: the 28 days of February are a gap.
    const late = { ...stem("2027-03-01", "2029-02-28"), priorUnemploymentDays: null };
    const result = stemSummary(late, [masters, late], "2026-07-18");
    expect(result).toMatchObject({ total: 43, left: 107, notes: ["gap"], gapDays: 28 });
  });

  it("back-to-back OPT and STEM: no gap", () => {
    const s = stemAfter();
    expect(stemSummary(s, [masters, s], "2026-07-18")).toMatchObject({ notes: [], gapDays: 0 });
  });

  it("each part keeps its own rules: an unpaid job counts on the OPT part only", () => {
    const optPart = opt("2026-10-01", "2026-10-31", [job("2026-10-01", null, 20, { paid: false })]);
    const stemPart = { ...stem("2026-11-01", "2028-10-31", [job("2026-10-01", null, 20, { paid: false })]), priorUnemploymentDays: null };
    expect(stemSummary(stemPart, [optPart, stemPart], "2026-11-10")).toMatchObject({ before: { days: 0 }, stemUsed: 10, total: 10 });
  });

  it("works for any period list shape (generic)", () => {
    const withId: (CounterPeriod & { id: string; jobs: CounterJob[] })[] = [{ id: "m", ...masters }];
    expect(findBaseOpt(stemAfter(), withId)?.id).toBe("m");
  });
});

describe("STEM warning level: certain warnings only while the days before are unknown", () => {
  const unknownStem = { ...stem("2027-02-01", "2029-01-31"), priorUnemploymentDays: null };

  it("unknown with few STEM days: 'unknown', never 'calm'", () => {
    const result = stemSummary(unknownStem, [unknownStem], "2027-03-01"); // 29 STEM days
    expect(stemWarningLevel(result)).toBe("unknown");
  });

  it("unknown, 141 STEM days by Jun 21, 2027: certainly at risk (9 left at most)", () => {
    const result = stemSummary(unknownStem, [unknownStem], "2027-06-21");
    expect(result.stemUsed).toBe(141);
    expect(stemWarningLevel(result)).toBe("at_risk");
  });

  it("unknown, 151 STEM days: certainly over", () => {
    const result = stemSummary(unknownStem, [unknownStem], "2027-07-01");
    expect(result.stemUsed).toBe(151);
    expect(stemWarningLevel(result)).toBe("over");
  });

  it("known: the usual levels on the 150 total", () => {
    const typed = { ...unknownStem, priorUnemploymentDays: 43 };
    expect(stemWarningLevel(stemSummary(typed, [typed], "2027-03-01"))).toBe("calm"); // 78 left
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
    // An ended period gets no warning except "Over the limit" (decided 2026-12-22).
    expect(warningLevel(s(30), false, "ended")).toBe("calm");
  });
});

describe("explainJob: whether a saved job stops the count, and why not", () => {
  // OPT Oct 1, 2026 to Sep 30, 2027; today Oct 31, 2026.
  const TODAY = "2026-10-31";
  const optWith = (jobs: CounterJob[]) => opt("2026-10-01", "2027-09-30", jobs);

  it("a related 40-hour job: counts", () => {
    const a = job("2026-10-01", null, 40);
    expect(explainJob(a, optWith([a]), TODAY)).toBe("counts");
  });

  it("not related to the field", () => {
    const a = job("2026-10-01", null, 40, { relatedToField: false });
    expect(explainJob(a, optWith([a]), TODAY)).toBe("not_related");
  });

  it("OPT, a 10-hour job alone: under 20 hours (nothing to add up with)", () => {
    const a = job("2026-10-01", null, 10);
    expect(explainJob(a, optWith([a]), TODAY)).toBe("under_hours");
  });

  it("OPT, two overlapping 10-hour jobs: each adds up with the other", () => {
    const a = job("2026-10-01", null, 10);
    const b = job("2026-10-01", null, 10);
    expect(explainJob(a, optWith([a, b]), TODAY)).toBe("combines");
  });

  it("OPT, a 10-hour job that only runs alongside a 40-hour job: under 20 (the 40-hour job does the work)", () => {
    const small = job("2026-10-01", "2026-10-15", 10);
    const big = job("2026-10-01", null, 40);
    expect(explainJob(small, optWith([small, big]), TODAY)).toBe("under_hours");
  });

  it("STEM, a 10-hour job: under 20 hours with this employer; unpaid: the unpaid reason", () => {
    const a = job("2027-10-01", null, 10);
    expect(explainJob(a, stem("2027-10-01", "2029-09-30", [a]), "2027-10-31")).toBe("under_hours");
    const unpaid = job("2027-10-01", null, 20, { paid: false });
    expect(explainJob(unpaid, stem("2027-10-01", "2029-09-30", [unpaid]), "2027-10-31")).toBe("unpaid_on_stem");
  });

  it("a job entirely outside its period's dates", () => {
    const old = job("2026-01-01", "2026-06-30", 40);
    expect(explainJob(old, optWith([old]), TODAY)).toBe("outside_period");
  });
});

describe("stage 3: pre-completion OPT is never paired with STEM", () => {
  it("a pre-completion period ending the day before STEM is not the base OPT", () => {
    const preOpt = { type: "pre_completion_opt" as const, startDate: "2026-06-01", endDate: "2027-01-31" };
    const stem = { type: "stem_opt" as const, startDate: "2027-02-01", endDate: "2029-01-31" };
    expect(findBaseOpt(stem, [preOpt, stem])).toBeNull();
  });
});

// --- A job is a fact about dates, not about one period ------------------------
import { countingJobs } from "./unemployment";

describe("shared jobs: every OPT/STEM job counts on every OPT/STEM period it overlaps, by that period's rules", () => {
  const TODAY = "2026-12-22";

  it("the reported case: STEM first (Feb 2, 2026 to Feb 1, 2028), job 'mm' from Feb 3, 2025, logged under STEM, still working", () => {
    const mm = job("2025-02-03", null, 40);
    const s = stem("2026-02-02", "2028-02-01", [mm]);
    const o = opt("2025-02-03", "2026-02-01");
    const periods = [s, o];
    // Before: the job counted only inside STEM, so the OPT showed 364 of 90.
    expect(optSummary(o, TODAY).used).toBe(364);
    // Now: the OPT uses every OPT/STEM job, clipped to its dates.
    expect(countingJobs(o, periods)).toEqual([mm]);
    expect(optSummary(o, TODAY, periods)).toMatchObject({ used: 0, left: 90 });
    const summary = stemSummary(s, periods, TODAY);
    expect(summary.before).toMatchObject({ source: "paired_opt", days: 0 });
    expect(summary).toMatchObject({ stemUsed: 0, total: 0, left: 150, over: 0 });
    expect(stemWarningLevel(summary)).toBe("calm");
  });

  it("a job logged under OPT that runs into STEM counts on the STEM period", () => {
    const o = opt("2025-02-03", "2026-02-01", [job("2025-02-03", null, 40)]);
    const s = stem("2026-02-02", "2028-02-01");
    expect(stemSummary(s, [o, s], TODAY)).toMatchObject({ stemUsed: 0, total: 0 });
  });

  it("each period applies its own rules: an unpaid job logged under STEM counts on OPT but not on STEM", () => {
    const unpaid = job("2025-02-03", null, 40, { paid: false });
    const s = stem("2026-02-02", "2028-02-01", [unpaid]);
    const o = opt("2025-02-03", "2026-02-01");
    expect(optSummary(o, TODAY, [s, o]).used).toBe(0);
    // STEM: Feb 2 to Dec 22, 2026 is 324 days without a job that counts there.
    expect(stemSummary(s, [s, o], TODAY).stemUsed).toBe(324);
  });

  it("a job that fails the OPT rules (part-time under 20 hours, or unrelated) does not count on the OPT period", () => {
    const o = opt("2025-02-03", "2026-02-01");
    for (const bad of [job("2025-02-03", null, 15), job("2025-02-03", null, 40, { relatedToField: false })]) {
      const s = stem("2026-02-02", "2028-02-01", [bad]);
      expect(optSummary(o, TODAY, [s, o]).used).toBe(364);
    }
  });

  it("editing the job moves the effect; deleting it removes it from both periods", () => {
    const o = opt("2025-02-03", "2026-02-01");
    // Moved to start Jan 1, 2026: the OPT counts Feb 3, 2025 to Dec 31, 2025 (332 days).
    const moved = stem("2026-02-02", "2028-02-01", [job("2026-01-01", null, 40)]);
    expect(optSummary(o, TODAY, [moved, o]).used).toBe(332);
    const deleted = stem("2026-02-02", "2028-02-01", []);
    expect(optSummary(o, TODAY, [deleted, o]).used).toBe(364);
    expect(stemSummary(deleted, [deleted, o], TODAY)).toMatchObject({ stemUsed: 324, before: { days: 364 }, total: 688 });
  });

  it("only OPT and STEM jobs: a job on a CPT or Other period never counts; a job wholly outside a period is not listed for it", () => {
    const legacy = { type: "cpt" as const, startDate: "2025-01-01", endDate: "2026-12-31", jobs: [job("2025-02-03", null, 40)] };
    const o = opt("2025-02-03", "2026-02-01");
    expect(countingJobs(o, [legacy, o])).toEqual([]);
    expect(optSummary(o, TODAY, [legacy, o]).used).toBe(364);
    const later = stem("2027-03-01", "2029-02-28", [job("2027-03-01", null, 40)]);
    expect(countingJobs(o, [later, o])).toEqual([]);
  });

  it("without the periods list (old callers) it counts only the period's own jobs", () => {
    const o = opt("2025-02-03", "2026-02-01", [job("2025-02-03", null, 40)]);
    expect(optSummary(o, TODAY).used).toBe(0);
  });
});

import { alsoCountedOn } from "./unemployment";

describe("alsoCountedOn: the other OPT/STEM period that counts a job's days before this period", () => {
  const o = opt("2025-02-03", "2026-02-01");
  const s = stem("2026-02-02", "2028-02-01");

  it("a STEM job starting a year before STEM is counted on the OPT too", () => {
    expect(alsoCountedOn({ startDate: "2025-02-03", endDate: null }, s, [o, s])).toBe(o);
  });

  it("none when the job starts inside the period, or no other period covers those days", () => {
    expect(alsoCountedOn({ startDate: "2026-03-01", endDate: null }, s, [o, s])).toBeNull();
    expect(alsoCountedOn({ startDate: "2025-02-03", endDate: null }, s, [s])).toBeNull();
    expect(alsoCountedOn({ startDate: "2025-02-03", endDate: null }, { ...s }, [s])).toBeNull(); // a fresh copy of itself
    const cpt = { type: "cpt" as const, startDate: "2025-01-01", endDate: "2026-01-31", jobs: [] };
    expect(alsoCountedOn({ startDate: "2025-02-03", endDate: null }, s, [cpt, s])).toBeNull();
  });
});
