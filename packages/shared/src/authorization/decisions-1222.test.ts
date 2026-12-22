// The audit decisions of 2026-12-22 (items 1, 2, 4, 6, and the future-job
// rule). Every date written out.
import { describe, expect, it } from "vitest";
import { optMonthsLeft, optMonthsLeftNote } from "./cpt";
import { STEM_PAIR_MAX_GAP_DAYS } from "./rules";
import { requestedStartProblem } from "./setup";
import { explainJob, findBaseOpt, optNotPaired, optSummary, stemSummary, stemWarningLevel, warningLevel } from "./unemployment";

const opt = (startDate: string, endDate: string | null) => ({ type: "opt" as const, startDate, endDate, jobs: [], workSchedule: null });
const stem = (startDate: string, endDate: string | null) => ({ type: "stem_opt" as const, startDate, endDate, jobs: [], priorUnemploymentDays: null as number | null });
const pre = (startDate: string, endDate: string | null) => ({ type: "pre_completion_opt" as const, startDate, endDate, workSchedule: "full_time" as const });

describe("1. STEM pairs only with an OPT that ends at most 180 days before it", () => {
  // OPT ends Aug 1, 2026. Jan 28, 2027 is 180 days later; Jan 29 is 181.
  const o = opt("2025-08-02", "2026-08-01");

  it("the limit is an app choice of 180 days", () => {
    expect(STEM_PAIR_MAX_GAP_DAYS).toBe(180);
  });

  it("180 days: paired; 181 days: not paired, and the skipped OPT is named", () => {
    const near = stem("2027-01-28", "2029-01-27");
    expect(findBaseOpt(near, [o, near])).toBe(o);
    expect(optNotPaired(near, [o, near])).toBeNull();
    const far = stem("2027-01-29", "2029-01-28");
    expect(findBaseOpt(far, [o, far])).toBeNull();
    expect(optNotPaired(far, [o, far])).toBe(o);
    // Not paired: the typed number is used, or the days are unknown.
    expect(stemSummary(far, [o, far], "2027-03-01").before).toEqual({ source: "unknown", days: null });
    expect(stemSummary({ ...far, priorUnemploymentDays: 12 }, [o, far], "2027-03-01").before).toEqual({ source: "typed", days: 12 });
  });

  it("the reviewer's case: an OPT from 2020 and a STEM from 2026 are not paired", () => {
    const old = opt("2020-01-01", "2020-12-31");
    const s = stem("2026-06-01", "2028-05-31");
    expect(findBaseOpt(s, [old, s])).toBeNull();
    expect(optNotPaired(s, [old, s])).toBe(old);
  });

  it("back to back still pairs (the worked example)", () => {
    const m = opt("2026-02-01", "2027-01-31");
    const s = stem("2027-02-01", "2029-01-31");
    expect(findBaseOpt(s, [m, s])).toBe(m);
  });
});

describe("2. months left counts only pre-completion periods that end before that OPT starts", () => {
  const today = "2026-12-22";
  const before = pre("2025-06-01", "2026-03-31"); // about 10 months, ends before the OPT
  const after = pre("2027-06-01", "2028-03-31"); // after the OPT: a later degree

  it("with the OPT's start: the later one is left out", () => {
    expect(optMonthsLeft([before, after], today, "2026-06-01")).toMatchObject({ usedTenths: 100, leftTenths: 20 });
    expect(optMonthsLeft([after], today, "2026-06-01")).toBeNull();
  });

  it("the OPT card: a bachelor's OPT is not warned about a master's pre-completion OPT", () => {
    const bachelorsOpt = { type: "opt" as const, startDate: "2022-06-01", endDate: "2023-05-31", workSchedule: null };
    const mastersPre = pre("2025-06-01", "2026-03-31");
    expect(optMonthsLeftNote(bachelorsOpt, [bachelorsOpt, mastersPre], today)).toBeNull();
    const laterOpt = { type: "opt" as const, startDate: "2027-02-01", endDate: "2028-01-31", workSchedule: null };
    expect(optMonthsLeftNote(laterOpt, [laterOpt, mastersPre], today)).toMatchObject({ usedTenths: 100 });
  });

  it("a pre-completion period ending the day before the OPT counts; one ending on the OPT's first day does not", () => {
    expect(optMonthsLeft([pre("2026-01-01", "2026-05-31")], today, "2026-06-01")).not.toBeNull();
    expect(optMonthsLeft([pre("2026-01-01", "2026-06-01")], today, "2026-06-01")).toBeNull();
  });

  it("without a start (the dialog before one is typed) every pre-completion period counts", () => {
    expect(optMonthsLeft([before, after], today)).not.toBeNull();
  });
});

describe("3 and 4. an ended period: no warning except Over the limit", () => {
  it("OPT ended with 60 used: calm; with 122 used: over (and the summary says by how much)", () => {
    expect(warningLevel(optSummary(opt("2024-02-01", "2024-03-31"), "2026-12-22"), false, "ended")).toBe("calm");
    const over = optSummary(opt("2025-06-01", "2025-09-30"), "2026-12-22");
    expect(over).toMatchObject({ used: 122, over: 32 });
    expect(warningLevel(over, false, "ended")).toBe("over");
  });

  it("STEM ended: calm or over only", () => {
    // Jan 1 to Mar 31, 2023: 90 STEM days. 50 before: 140 of 150 (would be at risk), ended: calm.
    const s = { ...stem("2023-01-01", "2023-03-31"), priorUnemploymentDays: 50 };
    expect(stemWarningLevel(stemSummary(s, [s], "2026-12-22"))).toBe("calm");
    // 70 before: 160 of 150, over.
    const o = { ...s, priorUnemploymentDays: 70 };
    expect(stemWarningLevel(stemSummary(o, [o], "2026-12-22"))).toBe("over");
  });
});

describe("future jobs never say they count before they start", () => {
  it("a job starting tomorrow is 'starts_later', and counts nothing before its start", () => {
    const p = { ...opt("2026-10-01", "2027-09-30"), jobs: [{ startDate: "2026-12-23", endDate: null, hoursPerWeek: 40, paid: true, relatedToField: true }] };
    expect(explainJob(p.jobs[0]!, p, "2026-12-22")).toBe("starts_later");
    expect(optSummary(p, "2026-12-22").used).toBe(83);
    expect(explainJob(p.jobs[0]!, p, "2026-12-23")).toBe("counts");
  });
});

describe("6. the requested OPT start date against the program end date (SEVP)", () => {
  it("on the end date or up to 60 days after: fine; before: 'before'; past 60 days: 'over_60'", () => {
    expect(requestedStartProblem("2026-12-01", "2026-12-01")).toBeNull();
    expect(requestedStartProblem("2026-12-01", "2027-01-30")).toBeNull(); // day 60
    expect(requestedStartProblem("2026-12-01", "2026-11-30")).toBe("before_program_end");
    expect(requestedStartProblem("2026-12-01", "2027-01-31")).toBe("over_60_days");
    expect(requestedStartProblem(null, "2027-01-31")).toBeNull();
    expect(requestedStartProblem("2026-12-01", null)).toBeNull();
  });
});
