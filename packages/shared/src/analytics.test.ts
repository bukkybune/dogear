// The Analytics page's pure helpers: stage bar widths, percentages, donut
// slices. Counts come from GET /analytics/summary.
import { describe, expect, it } from "vitest";
import { analyticsQuerySchema, donutSlices, percentOf, percentText, stageBars, STAGE_ORDER } from "./analytics";

describe("stageBars", () => {
  it("one row per stage in order, each width the count over the largest count", () => {
    const rows = stageBars({ saved: 4, applied: 8, screen: 2, interview: 1, offer: 0, closed: 3 });
    expect(rows.map((r) => r.status)).toEqual(["saved", "applied", "screen", "interview", "offer", "closed"]);
    expect(STAGE_ORDER).toEqual(["saved", "applied", "screen", "interview", "offer", "closed"]);
    expect(rows.map((r) => r.count)).toEqual([4, 8, 2, 1, 0, 3]);
    expect(rows.map((r) => r.width)).toEqual([0.5, 1, 0.25, 0.125, 0, 0.375]);
  });

  it("no jobs: six rows, every width 0 (never NaN)", () => {
    const rows = stageBars({ saved: 0, applied: 0, screen: 0, interview: 0, offer: 0, closed: 0 });
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => r.width === 0 && r.count === 0)).toBe(true);
  });
});

describe("percentOf", () => {
  it("rounds to a whole percent, 0 when the total is 0", () => {
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(2, 3)).toBe(67);
    expect(percentOf(5, 5)).toBe(100);
    expect(percentOf(0, 0)).toBe(0);
  });
});

describe("donutSlices", () => {
  it("omits zero slices; each slice's share and start, in order", () => {
    const slices = donutSlices([
      { key: "yes", value: 8 },
      { key: "no", value: 0 },
      { key: "unknown", value: 2 },
    ]);
    expect(slices.map((s) => s.key)).toEqual(["yes", "unknown"]);
    expect(slices.map((s) => [s.start, s.share])).toEqual([
      [0, 0.8],
      [0.8, 0.2],
    ]);
  });

  it("nothing at all: no slices", () => {
    expect(donutSlices([{ key: "yes", value: 0 }])).toEqual([]);
  });
});

describe("analyticsQuerySchema", () => {
  it("takes no query keys (a userId is refused)", () => {
    expect(analyticsQuerySchema.safeParse({}).success).toBe(true);
    expect(analyticsQuerySchema.safeParse({ userId: "x" }).success).toBe(false);
  });
});

describe("percentText", () => {
  it("a whole percent with %, rounded", () => {
    expect(percentText(6, 12)).toBe("50%");
    expect(percentText(4, 12)).toBe("33%");
    expect(percentText(7, 12)).toBe("58%");
    expect(percentText(8, 18)).toBe("44%");
    expect(percentText(1, 200)).toBe("1%");
    expect(percentText(1, 300)).toBe("0%");
  });

  it("never NaN or Infinity: 0% for a zero, missing or broken total", () => {
    expect(percentText(0, 0)).toBe("0%");
    expect(percentText(3, 0)).toBe("0%");
    expect(percentText(Number.NaN, 4)).toBe("0%");
    expect(percentText(2, Number.NaN)).toBe("0%");
    expect(percentText(2, Number.POSITIVE_INFINITY)).toBe("0%");
    expect(percentText(-1, 4)).toBe("0%");
    expect(percentOf(3, 0)).toBe(0);
  });
});
