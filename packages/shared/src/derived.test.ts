import { describe, expect, it } from "vitest";
import { daysSince, isNoReply, NO_REPLY_AFTER_DAYS } from "./derived";

const now = new Date("2026-12-18T12:00:00Z");
const daysAgo = (days: number, extraMs = 0) =>
  new Date(now.getTime() - days * 86_400_000 - extraMs).toISOString();
const daysAhead = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();

describe("daysSince", () => {
  it("counts whole days", () => {
    expect(daysSince(daysAgo(0), now)).toBe(0);
    expect(daysSince(daysAgo(1), now)).toBe(1);
    expect(daysSince(daysAgo(6, 3_600_000), now)).toBe(6); // 6 days and an hour
  });

  it("is 0 for a timestamp slightly in the future", () => {
    expect(daysSince(new Date(now.getTime() + 60_000).toISOString(), now)).toBe(0);
  });
});

describe("isNoReply", () => {
  it("uses a 30-day threshold", () => {
    expect(NO_REPLY_AFTER_DAYS).toBe(30);
  });

  it("is false on day 29 and true on day 30 while still applied", () => {
    expect(isNoReply({ currentStatus: "applied", lastActivityAt: daysAgo(29) }, now)).toBe(false);
    // One millisecond short of 30 full days is still day 29.
    expect(isNoReply({ currentStatus: "applied", lastActivityAt: daysAgo(30, -1) }, now)).toBe(false);
    expect(isNoReply({ currentStatus: "applied", lastActivityAt: daysAgo(30) }, now)).toBe(true);
  });

  it("is false when an interview is coming up", () => {
    const quiet = { currentStatus: "applied" as const, lastActivityAt: daysAgo(45) };
    expect(isNoReply({ ...quiet, nextInterview: { scheduledAt: daysAhead(3) } }, now)).toBe(false);
  });

  it("ignores an interview that has already happened", () => {
    const quiet = { currentStatus: "applied" as const, lastActivityAt: daysAgo(45) };
    expect(isNoReply({ ...quiet, nextInterview: { scheduledAt: daysAgo(2) } }, now)).toBe(true);
    expect(isNoReply({ ...quiet, nextInterview: null }, now)).toBe(true);
  });

  it("is never true for other statuses", () => {
    for (const status of ["saved", "screen", "interview", "offer", "closed"] as const) {
      expect(isNoReply({ currentStatus: status, lastActivityAt: daysAgo(90) }, now)).toBe(false);
    }
  });
});
