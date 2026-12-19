import { describe, expect, it } from "vitest";
import {
  addDays,
  dayNumber,
  daysInclusive,
  fromDayNumber,
  intersect,
  isCalendarDay,
  rangesOverlap,
} from "./days";

// Nothing here may depend on the machine's time zone; these were run under
// UTC, Pacific/Kiritimati (+14), Pacific/Pago_Pago (-11) and New York.

describe("isCalendarDay", () => {
  it.each(["2026-02-01", "2028-02-29", "2000-01-01", "2100-12-31"])("accepts %s", (day) => {
    expect(isCalendarDay(day)).toBe(true);
  });
  it.each(["2026-02-30", "2027-02-29", "2100-02-29", "2026-13-01", "2026-00-10", "2026-2-1", "20260201", "2026-02-01T00:00:00Z", ""])(
    "rejects %j",
    (day) => {
      expect(isCalendarDay(day)).toBe(false);
    },
  );
});

describe("day numbers", () => {
  it("round-trip, and step over month, year and leap-day boundaries", () => {
    expect(fromDayNumber(dayNumber("2026-02-01"))).toBe("2026-02-01");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("ignore daylight saving: Mar 8 and Nov 1, 2026 are ordinary days", () => {
    expect(dayNumber("2026-03-09") - dayNumber("2026-03-08")).toBe(1);
    expect(dayNumber("2026-11-02") - dayNumber("2026-11-01")).toBe(1);
  });

  it("refuse anything that is not a calendar day", () => {
    expect(() => dayNumber("2026-02-30")).toThrow(RangeError);
  });
});

describe("daysInclusive", () => {
  it("counts both ends", () => {
    expect(daysInclusive("2026-02-01", "2026-02-01")).toBe(1);
    // The worked example: Feb 1 to Mar 1, 2026 is 29 days, weekends included.
    expect(daysInclusive("2026-02-01", "2026-03-01")).toBe(29);
    expect(daysInclusive("2026-07-01", "2026-07-14")).toBe(14);
    // The mockup's sample: Oct 1 to Nov 16, 2026 is 47 days.
    expect(daysInclusive("2026-10-01", "2026-11-16")).toBe(47);
    expect(daysInclusive("2028-02-28", "2028-03-01")).toBe(3); // leap day
  });

  it("is 0 when the end is before the start", () => {
    expect(daysInclusive("2026-03-02", "2026-03-01")).toBe(0);
  });

  it("handles the widest allowed range (a subtraction, never a loop)", () => {
    expect(daysInclusive("2000-01-01", "2100-12-31")).toBe(36_890);
  });
});

describe("intersect and rangesOverlap", () => {
  const r = (start: string, end: string) => ({ start, end });

  it("intersect returns the shared days or null", () => {
    expect(intersect(r("2026-01-01", "2026-03-31"), r("2026-03-01", "2026-06-30"))).toEqual(r("2026-03-01", "2026-03-31"));
    expect(intersect(r("2026-01-01", "2026-01-31"), r("2026-01-31", "2026-02-28"))).toEqual(r("2026-01-31", "2026-01-31"));
    expect(intersect(r("2026-01-01", "2026-01-31"), r("2026-02-01", "2026-02-28"))).toBeNull();
  });

  it("rangesOverlap: touching ends overlap, back-to-back days do not", () => {
    expect(rangesOverlap(r("2026-10-01", "2027-09-30"), r("2027-09-30", "2029-09-30"))).toBe(true);
    expect(rangesOverlap(r("2026-10-01", "2027-09-30"), r("2027-10-01", "2029-09-30"))).toBe(false);
  });

  it("rangesOverlap: an open end runs forever", () => {
    const open = { start: "2026-10-01", end: null };
    expect(rangesOverlap(open, r("2030-01-01", "2030-12-31"))).toBe(true);
    expect(rangesOverlap(open, r("2026-01-01", "2026-09-30"))).toBe(false);
    expect(rangesOverlap(open, { start: "2020-01-01", end: null })).toBe(true);
  });
});
