// Stage 3: the full-time CPT total and pre-completion OPT months. Every date
// written out. Both are unions of calendar days, never sums.
import { describe, expect, it } from "vitest";
import {
  cptLevel,
  cptNotes,
  formatMonths,
  fullTimeCpt,
  monthsTenths,
  preCompletionNotes,
  preCompletionUsed,
  type SchedulePeriod,
} from "./cpt";
import { CPT_GETTING_CLOSE_DAYS, CPT_YEAR_DAYS } from "./rules";

const cpt = (startDate: string, endDate: string | null, workSchedule: SchedulePeriod["workSchedule"] = "full_time"): SchedulePeriod => ({
  type: "cpt",
  startDate,
  endDate,
  workSchedule,
});
const pre = (startDate: string, endDate: string | null, workSchedule: SchedulePeriod["workSchedule"] = "full_time"): SchedulePeriod => ({
  type: "pre_completion_opt",
  startDate,
  endDate,
  workSchedule,
});
const opt = (startDate: string, endDate: string | null): SchedulePeriod => ({ type: "opt", startDate, endDate, workSchedule: null });

describe("the lines are app choices from rules.ts", () => {
  it("365 days is a year, 274 is getting close", () => {
    expect(CPT_YEAR_DAYS).toBe(365);
    expect(CPT_GETTING_CLOSE_DAYS).toBe(274);
  });

  it.each([
    [0, "none"],
    [273, "none"],
    [274, "getting_close"],
    [364, "getting_close"],
    [365, "one_year"], // not 366
    [500, "one_year"],
  ] as const)("%i days: %s", (days, level) => {
    expect(cptLevel(days)).toBe(level);
  });
});

describe("fullTimeCpt: each calendar day once, full-time only, through today", () => {
  const today = "2026-12-21";

  it("Sep 1, 2025 to Aug 31, 2026 is 365 days: one year reached", () => {
    const result = fullTimeCpt([cpt("2025-09-01", "2026-08-31")], today);
    expect(result).toMatchObject({ days: 365, level: "one_year", tenths: 120, notIncluded: 0, hasPartTime: false });
  });

  it("Sep 1, 2025 to Aug 30, 2026 is 364 days: getting close", () => {
    expect(fullTimeCpt([cpt("2025-09-01", "2026-08-30")], today)).toMatchObject({ days: 364, level: "getting_close" });
  });

  it("274 and 273 days", () => {
    // Jan 1 to Oct 1, 2026 is 274 days; to Sep 30 is 273.
    expect(fullTimeCpt([cpt("2026-01-01", "2026-10-01")], today)).toMatchObject({ days: 274, level: "getting_close" });
    expect(fullTimeCpt([cpt("2026-01-01", "2026-09-30")], today)).toMatchObject({ days: 273, level: "none" });
  });

  it("two overlapping full-time CPT periods count the overlap once", () => {
    // Jan 1 to Mar 31 (90 days) and Mar 1 to May 31 (92 days), 2026: 151 days, not 182.
    const result = fullTimeCpt([cpt("2026-01-01", "2026-03-31"), cpt("2026-03-01", "2026-05-31")], today);
    expect(result.days).toBe(151);
  });

  it("a part-time period never changes the total, but is noted", () => {
    const base = [cpt("2026-01-01", "2026-03-31")];
    const withPartTime = [...base, cpt("2026-02-01", "2026-08-31", "part_time")];
    expect(fullTimeCpt(withPartTime, today).days).toBe(fullTimeCpt(base, today).days);
    expect(fullTimeCpt(withPartTime, today).hasPartTime).toBe(true);
  });

  it("a CPT period with no schedule (saved before stage 3) is left out and counted as not included", () => {
    const result = fullTimeCpt([cpt("2026-01-01", "2026-03-31"), cpt("2026-04-01", "2026-06-30", null)], today);
    expect(result).toMatchObject({ days: 90, notIncluded: 1 });
  });

  it("counts only through today ('so far'): an open end or a future end stops at today", () => {
    expect(fullTimeCpt([cpt("2026-12-01", "2027-05-31")], today).days).toBe(21);
    expect(fullTimeCpt([cpt("2026-12-01", null)], today).days).toBe(21);
    expect(fullTimeCpt([cpt("2027-01-04", "2027-05-31")], today).days).toBe(0);
  });

  it("the 2028 leap year: Jan 1 to Dec 30, 2028 is 365 days, a day before the calendar year", () => {
    expect(fullTimeCpt([cpt("2028-01-01", "2028-12-30")], "2029-01-15")).toMatchObject({ days: 365, level: "one_year" });
  });

  it("ignores every other type", () => {
    const result = fullTimeCpt([opt("2026-01-01", "2026-12-31"), pre("2026-01-01", "2026-06-30")], today);
    expect(result).toMatchObject({ days: 0, hasFullTime: false, level: "none" });
  });
});

describe("preCompletionUsed: authorized days, part-time at half", () => {
  const today = "2026-12-21";

  it("the USCIS example: a year of part-time (Sep 1, 2025 to Aug 31, 2026) uses 6 months", () => {
    const result = preCompletionUsed([pre("2025-09-01", "2026-08-31", "part_time")], today);
    expect(result).toEqual({ halfDays: 365, tenths: 60 });
    expect(formatMonths(result!.tenths)).toBe("6");
  });

  it("full-time Jun 1 to Aug 31, 2026 (92 days) is about 3 months", () => {
    expect(preCompletionUsed([pre("2026-06-01", "2026-08-31")], today)).toEqual({ halfDays: 184, tenths: 30 });
  });

  it("both together: about 9 months", () => {
    const result = preCompletionUsed([pre("2025-09-01", "2026-05-31", "part_time"), pre("2026-06-01", "2026-08-31")], today);
    // 273 part-time days (half) + 92 full-time days.
    expect(result).toEqual({ halfDays: 273 + 184, tenths: 75 });
    expect(formatMonths(result!.tenths)).toBe("7.5");
  });

  it("a day covered by full-time and part-time counts once, as full-time", () => {
    const result = preCompletionUsed([pre("2026-06-01", "2026-06-30"), pre("2026-06-15", "2026-07-14", "part_time")], today);
    // June: 30 full-time days; Jul 1 to 14: 14 part-time days.
    expect(result!.halfDays).toBe(60 + 14);
  });

  it("counts the whole authorized period, even past today; an open end stops at today", () => {
    expect(preCompletionUsed([pre("2026-12-01", "2027-02-28")], today)!.halfDays).toBe(2 * 90);
    expect(preCompletionUsed([pre("2026-12-01", null)], today)!.halfDays).toBe(2 * 21);
  });

  it("is null when there is no pre-completion period; a row with no schedule adds nothing", () => {
    expect(preCompletionUsed([opt("2026-01-01", "2026-12-31"), cpt("2026-01-01", "2026-03-31")], today)).toBeNull();
    expect(preCompletionUsed([pre("2026-06-01", "2026-08-31", null)], today)).toEqual({ halfDays: 0, tenths: 0 });
  });
});

describe("monthsTenths and formatMonths: 12 months = 365 days, to one decimal, '.0' dropped", () => {
  it.each([
    [0, 0, "0"],
    [2 * 92, 30, "3"], // 3.02
    [2 * 274, 90, "9"], // 9.008
    [2 * 365, 120, "12"],
    [2 * 366, 120, "12"], // 12.03
    [2 * 46, 15, "1.5"], // 1.512
    [2 * 47, 15, "1.5"], // 1.545
    [2 * 48, 16, "1.6"], // 1.578
    [365, 60, "6"], // half of a year
  ])("%i half days: %i tenths, '%s'", (halfDays, tenths, text) => {
    expect(monthsTenths(halfDays)).toBe(tenths);
    expect(formatMonths(tenths)).toBe(text);
  });
});

describe("soft notes (never blocking)", () => {
  it("CPT ending after the program end date", () => {
    expect(cptNotes(cpt("2026-09-01", "2027-06-30"), [], "2027-05-15")).toEqual([
      { kind: "ends_after_program_end", programEnd: "2027-05-15" },
    ]);
    expect(cptNotes(cpt("2026-09-01", "2027-05-15"), [], "2027-05-15")).toEqual([]); // on the day is fine
    expect(cptNotes(cpt("2026-09-01", "2027-06-30"), [], null)).toEqual([]); // no program end saved
  });

  it("CPT overlapping a post-completion OPT period names it", () => {
    const o = opt("2027-06-01", "2028-05-31");
    expect(cptNotes(cpt("2027-05-01", "2027-06-15"), [o], null)).toEqual([{ kind: "overlaps_opt", opt: { startDate: "2027-06-01", endDate: "2028-05-31" } }]);
    expect(cptNotes(cpt("2027-05-01", "2027-05-31"), [o], null)).toEqual([]);
  });

  it("pre-completion OPT ending after the program end date; an open end says nothing", () => {
    expect(preCompletionNotes(pre("2026-06-01", "2027-06-30"), "2027-05-15")).toEqual([
      { kind: "ends_after_program_end", programEnd: "2027-05-15" },
    ]);
    expect(preCompletionNotes(pre("2026-06-01", null), "2027-05-15")).toEqual([]);
  });
});

// --- Part A: months of OPT left after pre-completion OPT -------------------------
import { optEndTooLong, optMonthsLeft, optMonthsLeftNote, suggestedOptEndAfterPre } from "./cpt";

describe("optMonthsLeft: 12 months minus pre-completion OPT, never below 0, never stored", () => {
  const today = "2026-12-21";
  // Jun 1, 2025 to Mar 31, 2026: 304 full-time days, about 10 months.
  const tenMonths = pre("2025-06-01", "2026-03-31");

  it("is null without pre-completion OPT", () => {
    expect(optMonthsLeft([opt("2027-02-01", "2028-01-31"), cpt("2026-01-01", "2026-03-31")], today)).toBeNull();
  });

  it("about 10 used: about 2 left, 61 days", () => {
    expect(optMonthsLeft([tenMonths], today)).toEqual({ usedTenths: 100, leftTenths: 20, daysLeft: 61 });
  });

  it("11 months used (334 days): about 1 left, 31 days", () => {
    expect(optMonthsLeft([pre("2025-06-01", "2026-04-30")], today)).toEqual({ usedTenths: 110, leftTenths: 10, daysLeft: 31 });
  });

  it("exactly 12 used (365 days): 0 left; more than 12 is still 0", () => {
    expect(optMonthsLeft([pre("2025-06-01", "2026-05-31")], today)).toEqual({ usedTenths: 120, leftTenths: 0, daysLeft: 0 });
    expect(optMonthsLeft([pre("2025-01-01", "2026-05-31")], today)).toMatchObject({ leftTenths: 0, daysLeft: 0 });
  });

  it("part-time counts as half: a year of part-time leaves 6 months (182 days)", () => {
    expect(optMonthsLeft([pre("2025-09-01", "2026-08-31", "part_time")], today)).toEqual({ usedTenths: 60, leftTenths: 60, daysLeft: 182 });
  });
});

describe("suggestedOptEndAfterPre: start + days left - 1 day; none when 0 left", () => {
  it.each([
    [61, "2027-02-01", "2027-04-02"],
    [30, "2027-02-01", "2027-03-02"],
    [182, "2027-02-01", "2027-08-01"],
    [365, "2027-02-01", "2028-01-31"],
    [0, "2027-02-01", null],
  ] as const)("%i days left from %s: %s", (daysLeft, start, end) => {
    expect(suggestedOptEndAfterPre(start, daysLeft)).toBe(end);
  });
});

describe("optEndTooLong: the dialog's non-blocking warning", () => {
  it("only past start + days left - 1; always when 0 are left; never without an end", () => {
    expect(optEndTooLong("2027-02-01", "2027-04-02", 61)).toBe(false);
    expect(optEndTooLong("2027-02-01", "2027-04-03", 61)).toBe(true);
    expect(optEndTooLong("2027-02-01", null, 61)).toBe(false);
    expect(optEndTooLong("2027-02-01", null, 0)).toBe(true);
    expect(optEndTooLong("2027-02-01", "2027-02-01", 0)).toBe(true);
  });
});

describe("optMonthsLeftNote: the OPT card's warning, in either entry order", () => {
  const today = "2026-12-21";
  const tenMonths = pre("2025-06-01", "2026-03-31");
  const fullOpt = opt("2027-02-01", "2028-01-31"); // 12 months

  it("a 12-month OPT after about 10 months of pre-completion: 12, 10 and 2", () => {
    expect(optMonthsLeftNote(fullOpt, [fullOpt, tenMonths], today)).toEqual({ optTenths: 120, usedTenths: 100, leftTenths: 20, daysLeft: 61 });
    // Added the other way round: the same.
    expect(optMonthsLeftNote(fullOpt, [tenMonths, fullOpt], today)).toEqual({ optTenths: 120, usedTenths: 100, leftTenths: 20, daysLeft: 61 });
  });

  it("no note when the OPT fits the days left, without pre-completion, without an end date, or for STEM", () => {
    expect(optMonthsLeftNote(opt("2027-02-01", "2027-04-02"), [tenMonths], today)).toBeNull();
    expect(optMonthsLeftNote(fullOpt, [fullOpt], today)).toBeNull();
    expect(optMonthsLeftNote(opt("2027-02-01", null), [tenMonths], today)).toBeNull();
    const stem: SchedulePeriod = { type: "stem_opt", startDate: "2027-02-01", endDate: "2029-01-31", workSchedule: null };
    expect(optMonthsLeftNote(stem, [stem, tenMonths], today)).toBeNull();
  });

  it("364 days used rounds to 12 months, but 1 day is left: daysLeft says so", () => {
    expect(optMonthsLeftNote(opt("2027-02-01", "2027-02-28"), [pre("2025-06-01", "2026-05-30")], today)).toMatchObject({ daysLeft: 1 });
  });

  it("0 left: any OPT gets the note", () => {
    const all = pre("2025-06-01", "2026-05-31");
    expect(optMonthsLeftNote(opt("2027-02-01", "2027-02-28"), [all], today)).toEqual({ optTenths: 9, usedTenths: 120, leftTenths: 0, daysLeft: 0 });
  });
});
