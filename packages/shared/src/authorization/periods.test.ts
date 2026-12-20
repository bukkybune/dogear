import { describe, expect, it } from "vitest";
import { addMonths, addMonthsClamped } from "./days";
import { rulesAge, showStemTotal, suggestedEndDate } from "./periods";

describe("addMonths", () => {
  it("keeps the day, and rolls over a day the month lacks", () => {
    expect(addMonths("2026-10-01", 12)).toBe("2027-10-01");
    expect(addMonths("2028-02-29", 12)).toBe("2029-03-01");
    expect(addMonths("2026-01-31", 1)).toBe("2026-03-03");
  });
});

describe("suggestedEndDate (start + 12 months - 1 day; STEM 24)", () => {
  it.each([
    ["opt", "2026-10-01", "2027-09-30"], // the mockup
    ["opt", "2026-02-01", "2027-01-31"], // the worked example
    ["opt", "2026-01-01", "2026-12-31"],
    ["opt", "2028-02-29", "2029-02-28"], // leap day start
    ["opt", "2027-03-01", "2028-02-29"], // ends on a leap day
    ["stem_opt", "2027-10-01", "2029-09-30"],
  ] as const)("%s from %s ends %s", (type, start, end) => {
    expect(suggestedEndDate(type, start)).toBe(end);
  });

  it("suggests nothing for CPT, Other, or a date still being typed", () => {
    expect(suggestedEndDate("cpt", "2026-06-01")).toBeNull();
    expect(suggestedEndDate("other", "2026-06-01")).toBeNull();
    expect(suggestedEndDate("opt", "2026-02-3")).toBeNull();
    expect(suggestedEndDate("opt", "")).toBeNull();
  });
});

describe("showStemTotal (an app choice: STEM exists, or OPT ends within 120 days)", () => {
  const opt = [{ type: "opt" as const }];
  it("hides it early in the OPT (the mockup: ends Sep 30, 2027, today Dec 20, 2026)", () => {
    expect(showStemTotal(opt, "2027-09-30", "2026-12-20")).toBe(false);
  });

  it("shows it from 120 days before the end through the last day", () => {
    expect(showStemTotal(opt, "2027-04-20", "2026-12-20")).toBe(false); // 121 days
    expect(showStemTotal(opt, "2027-04-19", "2026-12-20")).toBe(true); // 120 days
    expect(showStemTotal(opt, "2026-12-20", "2026-12-20")).toBe(true); // ends today
  });

  it("hides it after the OPT has ended, or with no end date", () => {
    expect(showStemTotal(opt, "2026-12-19", "2026-12-20")).toBe(false);
    expect(showStemTotal(opt, null, "2026-12-20")).toBe(false);
  });

  it("always shows it once a STEM OPT period exists", () => {
    expect(showStemTotal([...opt, { type: "stem_opt" as const }], "2027-09-30", "2026-12-20")).toBe(true);
  });
});

describe("rulesAge (stale 3 calendar months after the last check)", () => {
  it("is fresh through the day before, stale from that day on", () => {
    expect(rulesAge("2027-03-19", "2026-12-20")).toEqual({ checkedOn: "2026-12-20", staleFrom: "2027-03-20", stale: false });
    expect(rulesAge("2027-03-20", "2026-12-20").stale).toBe(true);
    expect(rulesAge("2026-12-20", "2026-12-20").stale).toBe(false);
  });

  it("clamps month ends, so the warning is never late", () => {
    expect(rulesAge("2027-02-28", "2026-11-30")).toMatchObject({ staleFrom: "2027-02-28", stale: true });
    expect(rulesAge("2028-02-29", "2027-11-30")).toMatchObject({ staleFrom: "2028-02-29", stale: true });
    expect(addMonthsClamped("2026-08-31", 3)).toBe("2026-11-30");
  });
});
