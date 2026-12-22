import { describe, expect, it } from "vitest";
import { jobOutsidePeriodMessage, jobOverlapsPeriod, jobStartsBeforeOpt } from "./jobs";

// The example: an OPT from Dec 22, 2025 to Dec 21, 2026.
const opt = { type: "opt" as const, startDate: "2025-12-22", endDate: "2026-12-21" };

describe("jobOverlapsPeriod (at least one shared day)", () => {
  it("no overlap: after the period (Mar 30 to Apr 10, 2027), or ended before it", () => {
    expect(jobOverlapsPeriod({ startDate: "2027-03-30", endDate: "2027-04-10" }, opt)).toBe(false);
    expect(jobOverlapsPeriod({ startDate: "2025-06-01", endDate: "2025-12-21" }, opt)).toBe(false);
    expect(jobOverlapsPeriod({ startDate: "2026-12-22", endDate: null }, opt)).toBe(false); // ongoing, but starts after
  });

  it("overlap: inside, starting before, continuing after, ongoing, or touching one end day", () => {
    expect(jobOverlapsPeriod({ startDate: "2026-03-01", endDate: "2026-06-30" }, opt)).toBe(true);
    expect(jobOverlapsPeriod({ startDate: "2025-11-01", endDate: "2026-01-15" }, opt)).toBe(true);
    expect(jobOverlapsPeriod({ startDate: "2026-11-01", endDate: "2027-02-28" }, opt)).toBe(true);
    expect(jobOverlapsPeriod({ startDate: "2025-01-01", endDate: null }, opt)).toBe(true);
    expect(jobOverlapsPeriod({ startDate: "2026-12-21", endDate: "2027-01-31" }, opt)).toBe(true); // last day
    expect(jobOverlapsPeriod({ startDate: "2025-10-01", endDate: "2025-12-22" }, opt)).toBe(true); // first day
  });

  it("a period with no end date runs on", () => {
    expect(jobOverlapsPeriod({ startDate: "2030-01-01", endDate: null }, { ...opt, endDate: null })).toBe(true);
  });
});

describe("jobOutsidePeriodMessage (the real type and dates)", () => {
  it("names the type and the period's dates", () => {
    expect(jobOutsidePeriodMessage(opt)).toBe("These dates are outside your OPT period (Dec 22, 2025 – Dec 21, 2026). Pick dates inside it.");
    expect(jobOutsidePeriodMessage({ type: "stem_opt", startDate: "2027-02-01", endDate: "2029-01-31" })).toBe(
      "These dates are outside your STEM OPT period (Feb 1, 2027 – Jan 31, 2029). Pick dates inside it.",
    );
    expect(jobOutsidePeriodMessage({ type: "opt", startDate: "2026-10-01", endDate: null })).toBe(
      "These dates are outside your OPT period (from Oct 1, 2026, no end date). Pick dates inside it.",
    );
  });
});

describe("jobStartsBeforeOpt (the soft warning: OPT only, overlapping, before the start)", () => {
  it("warns for an OPT job that starts before the period and still overlaps", () => {
    expect(jobStartsBeforeOpt({ startDate: "2025-11-01", endDate: "2026-01-15" }, opt)).toBe(true);
    expect(jobStartsBeforeOpt({ startDate: "2025-11-01", endDate: null }, opt)).toBe(true);
  });

  it("not on the start date itself, not for a job that only continues past the end", () => {
    expect(jobStartsBeforeOpt({ startDate: "2025-12-22", endDate: null }, opt)).toBe(false);
    expect(jobStartsBeforeOpt({ startDate: "2026-11-01", endDate: "2027-02-28" }, opt)).toBe(false);
  });

  it("not on STEM OPT, and not when there is no overlap at all (that one is refused)", () => {
    const stem = { type: "stem_opt" as const, startDate: "2027-02-01", endDate: "2029-01-31" };
    expect(jobStartsBeforeOpt({ startDate: "2026-12-01", endDate: null }, stem)).toBe(false);
    expect(jobStartsBeforeOpt({ startDate: "2025-01-01", endDate: "2025-06-30" }, opt)).toBe(false);
  });
});
