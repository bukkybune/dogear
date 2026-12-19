import { describe, expect, it } from "vitest";
import { formatDay, formatDaysAgo, localDay, occurredAtForDay } from "./dates";

// Tests run in the machine's time zone; each assertion holds in any zone.

describe("occurredAtForDay", () => {
  const now = new Date(2026, 11, 18, 9, 30); // Dec 18, 9:30 local

  it("returns undefined for today, so the server uses the exact time", () => {
    expect(occurredAtForDay(localDay(now), now)).toBeUndefined();
  });

  it("uses local noon for a past day, which stays on that day in local time", () => {
    const iso = occurredAtForDay("2026-12-01", now)!;
    const back = new Date(iso);
    expect([back.getFullYear(), back.getMonth(), back.getDate(), back.getHours()]).toEqual([
      2026, 11, 1, 12,
    ]);
  });
});

describe("formatDay", () => {
  const now = new Date(2026, 11, 18);

  it("shows the stored day, never shifted", () => {
    expect(formatDay("2026-01-05", now)).toBe("Jan 5");
    expect(formatDay("2026-12-31", now)).toBe("Dec 31");
  });

  it("adds the year when it is not this year", () => {
    expect(formatDay("2027-01-05", now)).toBe("Jan 5, 2027");
  });
});

describe("formatDaysAgo", () => {
  it("reads naturally", () => {
    expect(formatDaysAgo(0)).toBe("today");
    expect(formatDaysAgo(1)).toBe("1 day ago");
    expect(formatDaysAgo(6)).toBe("6 days ago");
  });
});
