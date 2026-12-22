// The scenario matrix (docs/edge-case-matrix.md), the rows about dates and
// jobs that no other test pins exactly. Every date written out.
import { describe, expect, it } from "vitest";
import { createJobSchema, createPeriodSchema } from "./schemas";
import { countUnemployment, findBaseOpt, optSummary, stemSummary, type CounterJob } from "./unemployment";

const job = (startDate: string, endDate: string | null, hoursPerWeek = 40, extra: Partial<CounterJob> = {}): CounterJob => ({
  startDate,
  endDate,
  hoursPerWeek,
  paid: true,
  relatedToField: true,
  ...extra,
});
const opt = (startDate: string, endDate: string | null, jobs: CounterJob[] = []) => ({ type: "opt" as const, startDate, endDate, jobs });
const stem = (startDate: string, endDate: string | null, jobs: CounterJob[] = []) => ({
  type: "stem_opt" as const,
  startDate,
  endDate,
  jobs,
  priorUnemploymentDays: null,
});

describe("DATES", () => {
  it("a one-day period (start = end) counts one day", () => {
    expect(optSummary(opt("2026-05-04", "2026-05-04"), "2026-12-22").used).toBe(1);
  });

  it("leap day: Feb 1 to Mar 31, 2028 is 60 days; Feb 28 to Mar 1, 2028 is 3", () => {
    expect(optSummary(opt("2028-02-01", "2028-03-31"), "2028-12-31").used).toBe(60);
    expect(optSummary(opt("2028-02-28", "2028-03-01"), "2028-12-31").used).toBe(3);
  });

  it("year boundary: Dec 31, 2026 to Jan 1, 2027 is 2 days; a job from Jan 1 leaves Dec 31 only", () => {
    expect(optSummary(opt("2026-12-31", "2027-01-01"), "2027-02-01").used).toBe(2);
    expect(optSummary(opt("2026-12-31", "2027-01-01", [job("2027-01-01", null)]), "2027-02-01").used).toBe(1);
  });

  it("today = the first day counts 1; today = the last day counts the whole period; the day after changes nothing", () => {
    const p = opt("2026-06-01", "2026-06-30");
    expect(countUnemployment(p, [], "2026-06-01")).toMatchObject({ status: "running", used: 1 });
    expect(countUnemployment(p, [], "2026-06-30")).toMatchObject({ status: "running", used: 30 });
    expect(countUnemployment(p, [], "2026-07-01")).toMatchObject({ status: "ended", used: 30 });
    expect(countUnemployment(p, [], "2026-05-31")).toMatchObject({ status: "not_started", used: 0 });
  });

  it("the 2000 and 2100 limits are accepted; one day beyond is refused; a wrong format is refused", () => {
    expect(createPeriodSchema.safeParse({ type: "other", startDate: "2000-01-01", endDate: "2100-12-31" }).success).toBe(true);
    expect(createPeriodSchema.safeParse({ type: "other", startDate: "1999-12-31" }).success).toBe(false);
    expect(createPeriodSchema.safeParse({ type: "other", startDate: "2026-01-01", endDate: "2101-01-01" }).success).toBe(false);
    for (const bad of ["12/22/2026", "2026-2-3", "2026-02-30", "2026-12-22T00:00:00Z", "", "yesterday"]) {
      expect(createPeriodSchema.safeParse({ type: "other", startDate: bad }).success, bad).toBe(false);
    }
  });

  it("an end before the start is refused, for periods and jobs", () => {
    expect(createPeriodSchema.safeParse({ type: "opt", startDate: "2026-06-02", endDate: "2026-06-01" }).success).toBe(false);
    const base = { employer: "Acme", hoursPerWeek: 40, paid: true, relatedToField: true };
    expect(createJobSchema.safeParse({ ...base, startDate: "2026-06-02", endDate: "2026-06-01" }).success).toBe(false);
  });
});

describe("JOBS", () => {
  const p = opt("2026-01-01", "2026-12-31");
  const used = (jobs: CounterJob[]) => countUnemployment(p, jobs, "2027-01-15").used;

  it("entirely before, entirely after: nothing counted; inside: its days; spanning the start or the end: only the days inside", () => {
    expect(used([job("2025-01-01", "2025-12-31")])).toBe(365);
    expect(used([job("2027-01-01", null)])).toBe(365);
    expect(used([job("2026-03-01", "2026-03-31")])).toBe(365 - 31);
    expect(used([job("2025-06-01", "2026-01-31")])).toBe(365 - 31);
    expect(used([job("2026-12-01", "2027-06-30")])).toBe(365 - 31);
  });

  it("two overlapping jobs count each day once; back to back leaves no gap; a one-day gap counts one day", () => {
    expect(used([job("2026-01-01", "2026-06-30"), job("2026-03-01", "2026-12-31")])).toBe(0);
    expect(used([job("2026-01-01", "2026-06-30"), job("2026-07-01", "2026-12-31")])).toBe(0);
    expect(used([job("2026-01-01", "2026-06-29"), job("2026-07-01", "2026-12-31")])).toBe(1);
  });

  it("exactly 20 hours counts, 19 does not; on OPT two related part-time jobs of 10 add up", () => {
    expect(used([job("2026-01-01", null, 20)])).toBe(0);
    expect(used([job("2026-01-01", null, 19)])).toBe(365);
    expect(used([job("2026-01-01", null, 10), job("2026-01-01", null, 10)])).toBe(0);
    // STEM: per employer, no adding up.
    const s = stem("2026-01-01", "2026-12-31", [job("2026-01-01", null, 10), job("2026-01-01", null, 10)]);
    expect(stemSummary(s, [s], "2027-01-15").stemUsed).toBe(365);
  });

  it("unpaid counts on OPT, not on STEM; unrelated counts on neither; an open-ended job runs on", () => {
    expect(used([job("2026-01-01", null, 40, { paid: false })])).toBe(0);
    const s = stem("2026-01-01", "2026-12-31", [job("2026-01-01", null, 40, { paid: false })]);
    expect(stemSummary(s, [s], "2027-01-15").stemUsed).toBe(365);
    expect(used([job("2026-01-01", null, 40, { relatedToField: false })])).toBe(365);
  });

  it("a job on a period that is later deleted stops counting everywhere (it went with its period)", () => {
    const o = opt("2025-02-03", "2026-02-01");
    const s = stem("2026-02-02", "2028-02-01", [job("2025-02-03", null)]);
    expect(optSummary(o, "2026-12-22", [o, s]).used).toBe(0);
    expect(optSummary(o, "2026-12-22", [o]).used).toBe(364); // the STEM (and its job) deleted
  });
});

describe("PERIODS: deleting the middle period", () => {
  it("bachelor's OPT, master's OPT, STEM: deleting the master's OPT pairs the STEM with the bachelor's OPT (the latest OPT before it)", () => {
    const bachelors = opt("2021-06-01", "2022-05-31");
    const masters = opt("2026-02-01", "2027-01-31");
    const s = stem("2027-02-01", "2029-01-31");
    expect(findBaseOpt(s, [bachelors, masters, s])).toBe(masters);
    expect(findBaseOpt(s, [bachelors, s])).toBe(bachelors);
    // ...with a gap note for the years between (see the report's question).
    expect(stemSummary(s, [bachelors, s], "2027-03-01").notes).toContain("gap");
  });
});

import { optMonthsLeftNote } from "./cpt";

describe("PERIODS: months left reads every pre-completion period, whatever its date (today's behavior, see the report)", () => {
  it("a pre-completion period that starts after a bachelor's OPT ended still shortens that OPT", () => {
    const bachelorsOpt = { type: "opt" as const, startDate: "2022-06-01", endDate: "2023-05-31", workSchedule: null };
    const mastersPre = { type: "pre_completion_opt" as const, startDate: "2025-06-01", endDate: "2026-03-31", workSchedule: "full_time" as const };
    expect(optMonthsLeftNote(bachelorsOpt, [bachelorsOpt, mastersPre], "2026-12-22")).toMatchObject({ usedTenths: 100, leftTenths: 20 });
  });
});
