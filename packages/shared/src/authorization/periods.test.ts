import { describe, expect, it } from "vitest";
import { addMonths, addMonthsClamped } from "./days";
import { periodLengthWarning, periodTooLong, rulesAge, showStemTotal, stemWindow, suggestedEndDate } from "./periods";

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

describe("showStemTotal (an app choice: STEM exists, or OPT ends within 90 days, when the STEM window opens)", () => {
  const opt = [{ type: "opt" as const }];
  it("hides it early in the OPT (the mockup: ends Sep 30, 2027, today Dec 20, 2026)", () => {
    expect(showStemTotal(opt, "2027-09-30", "2026-12-20")).toBe(false);
  });

  it("shows it from 90 days before the end through the last day", () => {
    expect(showStemTotal(opt, "2027-03-21", "2026-12-20")).toBe(false); // 91 days
    expect(showStemTotal(opt, "2027-03-20", "2026-12-20")).toBe(true); // 90 days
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

describe("stemWindow (the non-binding nudge: from 90 days before the OPT ends through its end)", () => {
  // OPT ends Mar 31, 2027: the window opens Dec 31, 2026 (31 + 28 + 31 = 90 days before).
  it("is closed before the window, open from its first day through the OPT end, then gone", () => {
    expect(stemWindow("2027-03-31", "2026-12-30")).toBeNull();
    expect(stemWindow("2027-03-31", "2026-12-31")).toEqual({ opens: "2026-12-31" });
    expect(stemWindow("2027-03-31", "2027-03-31")).toEqual({ opens: "2026-12-31" });
    expect(stemWindow("2027-03-31", "2027-04-01")).toBeNull();
    expect(stemWindow(null, "2027-01-01")).toBeNull();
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

describe("periodLengthWarning (soft: never blocks saving)", () => {
  it("OPT: none at exactly 12 months (Feb 1, 2026 to Jan 31, 2027), a warning one day past", () => {
    expect(periodLengthWarning("opt", "2026-02-01", "2027-01-31")).toBeNull();
    expect(periodLengthWarning("opt", "2026-02-01", "2027-02-01")).toBe("opt_over_12_months");
    expect(periodLengthWarning("opt", "2026-02-01", "2026-12-31")).toBeNull(); // shorter is fine
  });

  it("STEM OPT: none at exactly 24 months (Feb 1, 2027 to Jan 31, 2029), a warning one day past", () => {
    expect(periodLengthWarning("stem_opt", "2027-02-01", "2029-01-31")).toBeNull();
    expect(periodLengthWarning("stem_opt", "2027-02-01", "2029-02-01")).toBe("stem_over_24_months");
  });

  it("leap days: OPT from Feb 29, 2028 may end Feb 28, 2029", () => {
    expect(periodLengthWarning("opt", "2028-02-29", "2029-02-28")).toBeNull();
    expect(periodLengthWarning("opt", "2028-02-29", "2029-03-01")).toBe("opt_over_12_months");
  });

  it("nothing for CPT, Other, an open end, or a date still being typed", () => {
    expect(periodLengthWarning("cpt", "2026-01-01", "2030-01-01")).toBeNull();
    expect(periodLengthWarning("opt", "2026-02-01", null)).toBeNull();
    expect(periodLengthWarning("opt", "2026-02-0", "2028-01-01")).toBeNull();
  });
});

describe("periodTooLong (firm limit, an app choice: OPT 24 months, STEM OPT 36, calendar months)", () => {
  it("OPT: exactly 24 months saves (Feb 1, 2026 to Jan 31, 2028); one day more is refused", () => {
    expect(periodTooLong("opt", "2026-02-01", "2028-01-31")).toBe(false);
    expect(periodTooLong("opt", "2026-02-01", "2028-02-01")).toBe(true);
    expect(periodTooLong("opt", "2026-02-01", "2027-07-31")).toBe(false); // 18 months: warned, still allowed (cap-gap)
  });

  it("STEM OPT: exactly 36 months saves (Feb 1, 2027 to Jan 31, 2030); one day more is refused", () => {
    expect(periodTooLong("stem_opt", "2027-02-01", "2030-01-31")).toBe(false);
    expect(periodTooLong("stem_opt", "2027-02-01", "2030-02-01")).toBe(true);
    expect(periodTooLong("stem_opt", "2027-02-01", "2029-07-31")).toBe(false); // 30 months: warned, still allowed
  });

  it("only when both dates are present, and never for CPT or Other", () => {
    expect(periodTooLong("opt", "2026-02-01", null)).toBe(false);
    expect(periodTooLong("cpt", "2020-01-01", "2030-01-01")).toBe(false);
    expect(periodTooLong("other", "2020-01-01", "2030-01-01")).toBe(false);
  });
});

describe("stage 3: pre-completion OPT reuses the OPT lengths (app choices); CPT has none", () => {
  it("never suggests an end date for pre-completion OPT or CPT", () => {
    expect(suggestedEndDate("pre_completion_opt", "2026-06-01")).toBeNull();
    expect(suggestedEndDate("cpt", "2026-06-01")).toBeNull();
  });

  it("warns past 12 months (exactly 12 is fine)", () => {
    expect(periodLengthWarning("pre_completion_opt", "2026-01-01", "2026-12-31")).toBeNull();
    expect(periodLengthWarning("pre_completion_opt", "2026-01-01", "2027-01-01")).toBe("pre_over_12_months");
  });

  it("refuses past 24 months (exactly 24 is fine)", () => {
    expect(periodTooLong("pre_completion_opt", "2026-01-01", "2027-12-31")).toBe(false);
    expect(periodTooLong("pre_completion_opt", "2026-01-01", "2028-01-01")).toBe(true);
  });

  it("CPT has no length limit or warning inside the date range", () => {
    expect(periodTooLong("cpt", "2000-01-01", "2100-12-31")).toBe(false);
    expect(periodLengthWarning("cpt", "2000-01-01", "2100-12-31")).toBeNull();
  });
});

describe("audit: the STEM window never opens before the OPT started", () => {
  it("a one-day OPT ending today opens today, not 90 days before", () => {
    expect(stemWindow("2026-12-22", "2026-12-22", "2026-12-22")).toEqual({ opens: "2026-12-22" });
    expect(stemWindow("2027-01-31", "2026-12-22", "2026-12-01")).toEqual({ opens: "2026-12-01" });
    // A normal 12-month OPT: 90 days before the end, as before.
    expect(stemWindow("2027-01-31", "2026-12-22", "2026-02-01")).toEqual({ opens: "2026-11-02" });
  });
});
