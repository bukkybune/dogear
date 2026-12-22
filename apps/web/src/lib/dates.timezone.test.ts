// "Today" is the user's own calendar day, never UTC's. Run in US Central
// (Node applies a TZ change at runtime), at 11:30 pm when UTC is already the
// next day, and across both DST changes of 2026.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { countUnemployment } from "@dogear/shared";
import { localDay } from "./dates";

let saved: string | undefined;
beforeAll(() => {
  saved = process.env.TZ;
  process.env.TZ = "America/Chicago";
});
afterAll(() => {
  if (saved === undefined) delete process.env.TZ;
  else process.env.TZ = saved;
});

describe("today in US Central", () => {
  it("11:30 pm on Dec 22 is still Dec 22, although UTC is Dec 23", () => {
    const now = new Date("2026-12-23T05:30:00Z");
    expect(now.toISOString().slice(0, 10)).toBe("2026-12-23");
    expect(localDay(now)).toBe("2026-12-22");
  });

  it("across the spring DST change (Mar 8, 2026): 11:30 pm CDT is still Mar 8; 1:30 am CST is Mar 8", () => {
    expect(localDay(new Date("2026-03-09T04:30:00Z"))).toBe("2026-03-08");
    expect(localDay(new Date("2026-03-08T07:30:00Z"))).toBe("2026-03-08");
  });

  it("across the fall DST change (Nov 1, 2026): 11:30 pm CST is still Nov 1", () => {
    expect(localDay(new Date("2026-11-02T05:30:00Z"))).toBe("2026-11-01");
  });

  it("day counts are calendar days, unaffected by DST: March 2026 is 31, Oct + Nov 2026 is 61", () => {
    expect(countUnemployment({ type: "opt", startDate: "2026-03-01", endDate: "2026-03-31" }, [], "2026-04-15").used).toBe(31);
    expect(countUnemployment({ type: "opt", startDate: "2026-10-01", endDate: "2026-11-30" }, [], "2026-12-15").used).toBe(61);
  });
});
