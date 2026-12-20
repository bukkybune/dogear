import { describe, expect, it } from "vitest";
import { addMonths } from "./days";
import { showStemTotal, suggestedEndDate } from "./periods";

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
