import { describe, expect, it } from "vitest";
import { isoToZonedParts, localTimeZone, zonedDateTimeToIso } from "./datetime";

describe("zonedDateTimeToIso: ordinary times", () => {
  it("converts in zones with and without DST", () => {
    expect(zonedDateTimeToIso("2027-01-08", "14:00", "America/New_York")).toBe("2027-01-08T19:00:00.000Z"); // EST, UTC-5
    expect(zonedDateTimeToIso("2027-07-08", "14:00", "America/New_York")).toBe("2027-07-08T18:00:00.000Z"); // EDT, UTC-4
    expect(zonedDateTimeToIso("2027-01-08", "14:00", "Europe/London")).toBe("2027-01-08T14:00:00.000Z");
    expect(zonedDateTimeToIso("2027-01-08", "09:00", "Asia/Tokyo")).toBe("2027-01-08T00:00:00.000Z"); // no DST
    expect(zonedDateTimeToIso("2027-01-08", "09:00", "Asia/Kolkata")).toBe("2027-01-08T03:30:00.000Z"); // half-hour offset
  });

  it("handles times that cross midnight UTC", () => {
    expect(zonedDateTimeToIso("2027-01-08", "23:30", "America/Los_Angeles")).toBe("2027-01-09T07:30:00.000Z");
    expect(zonedDateTimeToIso("2027-01-08", "00:30", "Asia/Tokyo")).toBe("2027-01-07T15:30:00.000Z");
  });

  it("rejects malformed input", () => {
    expect(() => zonedDateTimeToIso("2027-1-8", "14:00", "UTC")).toThrow();
    expect(() => zonedDateTimeToIso("2027-01-08", "25:00", "UTC")).toThrow();
  });
});

describe("zonedDateTimeToIso: DST gap (spring forward)", () => {
  // New York, Mar 14 2027: 2:00 EST jumps to 3:00 EDT. 2:30 does not exist.
  it("moves a nonexistent time forward by the gap", () => {
    expect(zonedDateTimeToIso("2027-03-14", "02:30", "America/New_York")).toBe("2027-03-14T07:30:00.000Z");
    expect(isoToZonedParts("2027-03-14T07:30:00.000Z", "America/New_York")).toEqual({ day: "2027-03-14", time: "03:30" });
  });

  it("keeps the valid times on either side of the gap", () => {
    expect(zonedDateTimeToIso("2027-03-14", "01:59", "America/New_York")).toBe("2027-03-14T06:59:00.000Z"); // EST
    expect(zonedDateTimeToIso("2027-03-14", "03:00", "America/New_York")).toBe("2027-03-14T07:00:00.000Z"); // EDT
  });

  // London, Mar 28 2027: 1:00 GMT jumps to 2:00 BST.
  it("works in other zones", () => {
    expect(zonedDateTimeToIso("2027-03-28", "01:30", "Europe/London")).toBe("2027-03-28T01:30:00.000Z");
    expect(isoToZonedParts("2027-03-28T01:30:00.000Z", "Europe/London").time).toBe("02:30");
  });
});

describe("zonedDateTimeToIso: DST overlap (fall back)", () => {
  // New York, Nov 7 2027: 2:00 EDT falls back to 1:00 EST. 1:30 happens twice.
  it("uses the first of the two occurrences", () => {
    const first = "2027-11-07T05:30:00.000Z"; // 1:30 EDT (UTC-4)
    const second = "2027-11-07T06:30:00.000Z"; // 1:30 EST (UTC-5)
    expect(zonedDateTimeToIso("2027-11-07", "01:30", "America/New_York")).toBe(first);
    // Both really are 1:30 on the wall clock.
    expect(isoToZonedParts(first, "America/New_York").time).toBe("01:30");
    expect(isoToZonedParts(second, "America/New_York").time).toBe("01:30");
  });

  // London, Oct 31 2027: 2:00 BST falls back to 1:00 GMT.
  it("works in other zones", () => {
    expect(zonedDateTimeToIso("2027-10-31", "01:30", "Europe/London")).toBe("2027-10-31T00:30:00.000Z");
  });
});

describe("default time zone", () => {
  // Skipped where Intl cannot name the zone (TZ set to an empty string makes
  // Intl say "Etc/Unknown" while Date uses UTC). Browsers always name it.
  it.skipIf(localTimeZone() === "Etc/Unknown")("is the user's local zone", () => {
    for (const [day, time] of [["2027-01-08", "14:00"], ["2027-03-14", "02:30"], ["2027-11-07", "01:30"]] as const) {
      expect(zonedDateTimeToIso(day, time)).toBe(zonedDateTimeToIso(day, time, localTimeZone()));
    }
  });

  it("round-trips through the local zone", () => {
    expect(isoToZonedParts(zonedDateTimeToIso("2027-06-15", "09:45"))).toEqual({ day: "2027-06-15", time: "09:45" });
  });

  it("matches JavaScript's Date for local times, including DST edges", () => {
    for (const [day, time] of [["2027-01-08", "14:00"], ["2027-03-14", "02:30"], ["2027-11-07", "01:30"], ["2027-03-28", "01:30"], ["2027-10-31", "01:30"]] as const) {
      const [y, m, d] = day.split("-").map(Number);
      const [h, min] = time.split(":").map(Number);
      expect(zonedDateTimeToIso(day, time)).toBe(new Date(y!, m! - 1, d!, h!, min!).toISOString());
    }
  });
});

describe("isoToZonedParts", () => {
  it("round-trips ordinary times", () => {
    for (const tz of ["America/New_York", "Europe/London", "Asia/Kolkata", "Australia/Sydney"]) {
      const iso = zonedDateTimeToIso("2027-06-15", "09:45", tz);
      expect(isoToZonedParts(iso, tz)).toEqual({ day: "2027-06-15", time: "09:45" });
    }
  });
});
