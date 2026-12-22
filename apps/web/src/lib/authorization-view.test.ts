import { describe, expect, it } from "vitest";
import type { AuthorizationPeriodWithJobs, EmploymentRecord } from "@dogear/shared";
import { countUnemployment } from "@dogear/shared";
import {
  buildTimeline,
  currentPeriod,
  formatLegalDay,
  formatRange,
  rightNowText,
  verdictLabel,
  daysLeftText,
  placeAxisLabels,
  opensText,
} from "./authorization-view";

const period = (id: string, startDate: string, endDate: string | null, jobs: EmploymentRecord[] = []): AuthorizationPeriodWithJobs => ({
  id,
  type: "opt",
  startDate,
  endDate,
  note: null,
  priorUnemploymentDays: null,
  employer: null,
  workSchedule: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  jobs,
});
const job = (startDate: string, endDate: string | null): EmploymentRecord => ({
  id: `job-${startDate}`,
  employer: "Globex",
  jobTitle: null,
  startDate,
  endDate,
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

describe("dates always show the year", () => {
  it("formats a day and ranges", () => {
    expect(formatLegalDay("2026-11-17")).toBe("Nov 17, 2026");
    expect(formatRange("2026-10-01", "2026-11-16")).toBe("Oct 1 – Nov 16, 2026");
    expect(formatRange("2026-10-01", "2027-09-30")).toBe("Oct 1, 2026 – Sep 30, 2027");
    expect(formatRange("2026-10-01", "2026-10-01")).toBe("Oct 1, 2026");
    expect(formatRange("2026-10-01", null)).toBe("Oct 1, 2026 – end date not set");
    expect(formatRange("2026-11-17", null, "present")).toBe("Nov 17, 2026 – present");
  });
});

describe("currentPeriod (which OPT the summary follows)", () => {
  const bachelors = period("b", "2023-06-01", "2024-05-31");
  const masters = period("m", "2026-10-01", "2027-09-30");

  it("the one whose dates include today", () => {
    expect(currentPeriod([bachelors, masters], "2026-12-20", ["opt"])?.id).toBe("m");
    expect(currentPeriod([bachelors, masters], "2024-01-10", ["opt"])?.id).toBe("b");
  });

  it("else the next to start, else the most recently ended", () => {
    expect(currentPeriod([bachelors, masters], "2025-03-01", ["opt"])?.id).toBe("m");
    expect(currentPeriod([bachelors, masters], "2028-01-01", ["opt"])?.id).toBe("m");
    expect(currentPeriod([bachelors], "2028-01-01", ["opt"])?.id).toBe("b");
  });

  it("an open end date runs through today; other types are ignored", () => {
    expect(currentPeriod([period("open", "2026-10-01", null)], "2030-01-01", ["opt"])?.id).toBe("open");
    expect(currentPeriod([{ ...masters, type: "cpt" }], "2026-12-20", ["opt"])).toBeNull();
  });
});

describe("rightNowText and verdictLabel", () => {
  it("say where things stand in words", () => {
    const mockup = period("m", "2026-10-01", "2027-09-30", [job("2026-11-17", null)]);
    const count = (today: string) => countUnemployment({ ...mockup, type: "opt" }, mockup.jobs, today);
    expect(rightNowText(count("2026-12-20"))).toBe("Employed since Nov 17, 2026");
    expect(rightNowText(count("2026-11-01"))).toBe("Not employed: the count is running");
    expect(rightNowText(count("2026-09-01"))).toBe("Not started yet");
    expect(rightNowText(count("2028-01-01"))).toBe("This period has ended");
    expect(verdictLabel("counts")).toEqual({ text: "Counts as employed", tone: "sage" });
    expect(verdictLabel("unpaid_on_stem").text).toBe("Unpaid: may not count on STEM OPT");
  });
});

describe("buildTimeline", () => {
  it("lays out the mockup's OPT: unemployed, employed, then not started, with Today between", () => {
    const mockup = period("m", "2026-10-01", "2027-09-30", [job("2026-11-17", null)]);
    const model = buildTimeline([mockup], "2026-12-20")!;
    expect(model.tracks.map((t) => t.label)).toEqual(["OPT"]);
    const segments = model.tracks[0]!.segments;
    expect(segments.map((s) => [s.kind, s.start, s.end])).toEqual([
      ["unemployed", "2026-10-01", "2026-11-16"],
      ["employed", "2026-11-17", "2026-12-20"],
      ["not_started", "2026-12-21", "2027-09-30"],
    ]);
    // Back to back, left to right, inside the chart.
    for (let i = 1; i < segments.length; i++) {
      expect(segments[i]!.left).toBeCloseTo(segments[i - 1]!.left + segments[i - 1]!.width, 6);
    }
    expect(segments[0]!.left).toBeGreaterThan(0);
    expect(segments.at(-1)!.left + segments.at(-1)!.width).toBeLessThan(100);
    expect(model.today).toBeGreaterThan(segments[1]!.left);
    expect(model.today).toBeLessThan(segments[2]!.left);
    expect(model.ticks.map((t) => t.label)).toEqual(["Jan 2027", "Jul 2027"]);
  });

  it("a period that has not started is all 'not started'; none gives no timeline", () => {
    const future = buildTimeline([period("f", "2027-03-01", "2028-02-29")], "2026-12-20")!;
    expect(future.tracks[0]!.segments.map((s) => s.kind)).toEqual(["not_started"]);
    expect(buildTimeline([], "2026-12-20")).toBeNull();
  });
});

describe("daysLeftText and opensText (the mockup: today Dec 20, 2026)", () => {
  it("count whole days, and say when a date has passed or is open", () => {
    expect(daysLeftText("2027-01-11", "2026-12-20")).toBe("22 days left");
    expect(daysLeftText("2027-02-10", "2026-12-20")).toBe("52 days left");
    expect(daysLeftText("2026-12-21", "2026-12-20")).toBe("1 day left");
    expect(daysLeftText("2026-12-20", "2026-12-20")).toBe("today");
    expect(daysLeftText("2026-12-19", "2026-12-20")).toBe("passed");
    expect(opensText("2026-09-13", "2026-12-20")).toBe("already open");
    expect(opensText("2026-12-20", "2026-12-20")).toBe("already open");
    expect(opensText("2026-12-21", "2026-12-20")).toBe("opens tomorrow");
    expect(opensText("2027-02-14", "2026-12-20")).toBe("opens in 56 days");
  });
});

describe("bug 2: placeAxisLabels keeps every axis label inside the chart", () => {
  // The span a placed label covers, in pixels.
  const span = (label: { left: number; anchor: string }, width: number, labelPx: number) => {
    const x = (label.left / 100) * width;
    if (label.anchor === "start") return [x, x + labelPx];
    if (label.anchor === "end") return [x - labelPx, x];
    return [x - labelPx / 2, x + labelPx / 2];
  };

  it("centers a label when it fits, and anchors it inward at either edge", () => {
    const placed = placeAxisLabels([1, 50, 99], 600, 60);
    expect(placed.map((l) => l.anchor)).toEqual(["start", "middle", "end"]);
    expect(placed.every((l) => l.visible)).toBe(true);
  });

  it("hides a label with no room at all, and one that would collide with its neighbour", () => {
    expect(placeAxisLabels([50], 40, 60)[0]!.visible).toBe(false);
    expect(placeAxisLabels([40, 45, 80], 600, 60).map((l) => l.visible)).toEqual([true, false, true]);
  });

  it.each([
    ["Dec 17, 2026 to Dec 16, 2027 (the reported case)", "2026-12-17", "2027-12-16"],
    ["Feb 1, 2027 to Jan 31, 2028", "2027-02-01", "2028-01-31"],
  ])("%s: every visible tick label stays inside at 1000, 600 and 300 px", (_label, start, end) => {
    const model = buildTimeline([period("p", start, end)], "2026-12-20")!;
    for (const width of [1000, 600, 300]) {
      const placed = placeAxisLabels(model.ticks.map((t) => t.left), width, 60);
      for (const label of placed.filter((l) => l.visible)) {
        const [from, to] = span(label, width, 60);
        expect(from, `width ${width}`).toBeGreaterThanOrEqual(0);
        expect(to, `width ${width}`).toBeLessThanOrEqual(width);
      }
      expect(placed.some((l) => l.visible)).toBe(true);
    }
  });
});

describe("audit: the window's opening row once the window has closed", () => {
  it("'passed' after the usual last day; 'already open' through it", () => {
    // Program end Sep 23, 2026: opens Jun 25, closes Nov 22, 2026.
    expect(opensText("2026-06-25", "2026-11-22", "2026-11-22")).toBe("already open");
    expect(opensText("2026-06-25", "2026-12-22", "2026-11-22")).toBe("passed");
    expect(opensText("2026-12-21", "2026-12-20", "2027-03-01")).toBe("opens tomorrow");
  });
});
