import { describe, expect, it } from "vitest";
import { daysSince, GHOSTED_AFTER_DAYS, isGhosted } from "./derived";

const now = new Date("2026-12-18T12:00:00Z");
const daysAgo = (days: number, extraMs = 0) =>
  new Date(now.getTime() - days * 86_400_000 - extraMs).toISOString();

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

describe("isGhosted", () => {
  it(`is true when still applied after ${GHOSTED_AFTER_DAYS} days without activity`, () => {
    expect(isGhosted({ currentStatus: "applied", lastActivityAt: daysAgo(14) }, now)).toBe(true);
    expect(isGhosted({ currentStatus: "applied", lastActivityAt: daysAgo(13) }, now)).toBe(false);
  });

  it("is never true for other statuses", () => {
    for (const status of ["saved", "screen", "interview", "offer", "closed"] as const) {
      expect(isGhosted({ currentStatus: status, lastActivityAt: daysAgo(60) }, now)).toBe(false);
    }
  });
});
