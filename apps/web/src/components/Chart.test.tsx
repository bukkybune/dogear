// @vitest-environment happy-dom
// The small SVG chart. Home uses grouped bars; "line" stays working for a
// later Analytics page. No inline styles; series told apart by order,
// legend and count labels (bars) or line style and shape (line).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { barScale, Chart, type ChartSeries } from "./Chart";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const labels = ["Mon", "Tue", "Wed"];
const series: ChartSeries[] = [
  { key: "saved", label: "Saved", values: [2, 0, 3] },
  { key: "applied", label: "Applied", values: [1, 0, 0] },
  { key: "interviews", label: "Interviews", values: [0, 0, 1] },
];
const props = { labels, series, ariaLabel: "Activity chart, this week. Mon: 2 saved, 1 applied. Tue: none. Wed: 3 saved, 1 interview.", summary: "This week: 5 saved, 1 applied, 1 interview." };
const img = () => screen.getByRole("img");
const bars = () => [...img().querySelectorAll(".chart-bar")];

describe("barScale: whole-number ticks, at most 4, top at least 3", () => {
  it.each([
    [0, 3, [0, 1, 2, 3]],
    [2, 3, [0, 1, 2, 3]],
    [3, 3, [0, 1, 2, 3]],
    [4, 4, [0, 2, 4]],
    [5, 6, [0, 2, 4, 6]],
    [7, 10, [0, 5, 10]],
    [40, 40, [0, 20, 40]],
    [41, 60, [0, 20, 40, 60]],
    [137, 150, [0, 50, 100, 150]],
  ])("highest count %i: top %i, ticks %j", (max, top, ticks) => {
    expect(barScale(max)).toEqual({ top, ticks });
  });
});

describe("Chart kind=bars", () => {
  it("grouped bars and no line, polyline or markers", () => {
    render(<Chart kind="bars" {...props} />);
    expect(img().getAttribute("aria-label")).toBe(props.ariaLabel);
    expect(img().querySelectorAll("line.chart-segment, polyline, .chart-point")).toHaveLength(0);
    expect(bars().length).toBeGreaterThan(0);
  });

  it("zero draws no bar: 4 non-zero values, 4 bars, group by group (Tuesday stays blank)", () => {
    render(<Chart kind="bars" {...props} />);
    expect(bars().map((b) => [b.getAttribute("data-group"), b.getAttribute("data-series"), b.getAttribute("data-value")])).toEqual([
      ["0", "saved", "2"],
      ["0", "applied", "1"],
      ["2", "saved", "3"],
      ["2", "interviews", "1"],
    ]);
  });

  it("bars in a group keep the order Saved, Applied, Interviews from left to right, 2px apart", () => {
    render(<Chart kind="bars" labels={["Mon"]} series={series.map((s) => ({ ...s, values: [s.values[0]! || 1] }))} ariaLabel="x" />);
    const xs = bars().map((b) => ({ key: b.getAttribute("data-series"), x: Number(b.getAttribute("data-x")), w: Number(b.getAttribute("data-w")) }));
    expect(xs.map((b) => b.key)).toEqual(["saved", "applied", "interviews"]);
    expect(xs[1]!.x - (xs[0]!.x + xs[0]!.w)).toBeCloseTo(2, 5);
    expect(xs[2]!.x - (xs[1]!.x + xs[1]!.w)).toBeCloseTo(2, 5);
    expect(xs.every((b) => b.w <= 24)).toBe(true);
  });

  it("a count label above every non-zero bar", () => {
    render(<Chart kind="bars" {...props} />);
    expect([...img().querySelectorAll(".chart-count")].map((t) => t.textContent)).toEqual(["2", "1", "3", "1"]);
  });

  it("whole-number y ticks with dashed gridlines and a solid baseline; no vertical gridlines", () => {
    render(<Chart kind="bars" {...props} />);
    expect([...img().querySelectorAll(".chart-y-label")].map((t) => t.textContent)).toEqual(["0", "1", "2", "3"]);
    expect(img().querySelectorAll(".chart-grid")).toHaveLength(3);
    expect(img().querySelectorAll(".chart-axis")).toHaveLength(1);
  });

  it("a big count raises the top", () => {
    render(<Chart kind="bars" labels={["Mon"]} series={[{ key: "saved", label: "Saved", values: [40] }]} ariaLabel="x" />);
    expect([...img().querySelectorAll(".chart-y-label")].map((t) => t.textContent)).toEqual(["0", "20", "40"]);
  });

  it("more than 12 groups: every other axis label, no count labels, narrower bars", () => {
    const n = 15;
    const many = Array.from({ length: n }, (_, i) => `M${i + 1}`);
    render(<Chart kind="bars" labels={many} series={[{ key: "saved", label: "Saved", values: many.map(() => 4) }]} ariaLabel="x" />);
    const shown = [...img().querySelectorAll(".chart-x-label")].map((t) => t.textContent);
    expect(shown).toEqual(many.filter((_, i) => i % 2 === 0));
    expect(img().querySelectorAll(".chart-count")).toHaveLength(0);
    // With the three series: one group gets 24px bars; fifteen get narrower ones.
    const three = (values: number[]) => series.map((x) => ({ ...x, values }));
    cleanup();
    render(<Chart kind="bars" labels={["Mon"]} series={three([4])} ariaLabel="x" />);
    const wide = Number(bars()[0]!.getAttribute("data-w"));
    expect(wide).toBe(24);
    cleanup();
    render(<Chart kind="bars" labels={many} series={three(many.map(() => 4))} ariaLabel="x" />);
    expect(Number(bars()[0]!.getAttribute("data-w"))).toBeLessThan(wide);
  });

  it("legend: small squares and words", () => {
    render(<Chart kind="bars" {...props} />);
    const items = [...document.querySelectorAll(".chart-legend li")];
    expect(items.map((li) => li.textContent)).toEqual(["Saved", "Applied", "Interviews"]);
    expect(items.every((li) => li.querySelector(".chart-legend-square"))).toBe(true);
  });

  it("no summary line while the count labels show the numbers", () => {
    render(<Chart kind="bars" {...props} />);
    expect(img().querySelectorAll(".chart-count").length).toBeGreaterThan(0);
    expect(document.querySelector(".chart-summary")).toBeNull();
    expect(img().getAttribute("aria-label")).toBe(props.ariaLabel);
  });

  it("the summary line appears when the count labels are hidden: more than 12 groups", () => {
    const many = Array.from({ length: 15 }, (_, i) => `M${i + 1}`);
    render(<Chart kind="bars" labels={many} series={series.map((x) => ({ ...x, values: many.map(() => 2) }))} ariaLabel="x" summary="All time: 30 saved, 30 applied, 30 interviews." />);
    expect(img().querySelectorAll(".chart-count")).toHaveLength(0);
    expect(screen.getByText("All time: 30 saved, 30 applied, 30 interviews.").classList.contains("chart-summary")).toBe(true);
  });

  it("the summary line appears when the counts do not fit over narrow bars (phone, big numbers)", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 316, height: 190, top: 0, left: 0, right: 316, bottom: 190, x: 0, y: 0, toJSON: () => ({}) });
    const week = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const big = series.map((x, k) => ({ ...x, values: [0, 0, 0, 0, 0, 1, 44 - k] }));
    render(<Chart kind="bars" labels={week} series={big} ariaLabel="x" summary="This week: 45 saved, 43 applied, 42 interviews." />);
    expect(img().querySelectorAll(".chart-count")).toHaveLength(0);
    expect(screen.getByText("This week: 45 saved, 43 applied, 42 interviews.")).toBeTruthy();
  });

  it("ghost: faint axes and gridlines, a dashed baseline, no bars, no labels, no summary", () => {
    render(<Chart kind="bars" labels={[]} series={[]} ghost ariaLabel="Activity chart, nothing yet" />);
    expect(img().querySelector(".chart-baseline--dashed")).not.toBeNull();
    expect(img().querySelectorAll(".chart-grid--faint").length).toBeGreaterThan(0);
    expect(img().querySelectorAll(".chart-bar, .chart-count, .chart-x-label, .chart-y-label")).toHaveLength(0);
    expect(document.querySelector(".chart-summary, .chart-legend")).toBeNull();
  });
});

describe("Chart kind=line (kept for later)", () => {
  it("one line per series and a point per value, circle / square / triangle; the summary shows (no counts)", () => {
    render(<Chart kind="line" {...props} />);
    expect(screen.getByText(props.summary)).toBeTruthy();
    for (const key of ["saved", "applied", "interviews"]) {
      const group = img().querySelector(`.chart-series--${key}`)!;
      expect(group.querySelectorAll(".chart-segment")).toHaveLength(2);
      expect(group.querySelectorAll(".chart-point")).toHaveLength(3);
    }
    const shape = (key: string) => img().querySelector(`.chart-series--${key} .chart-point`)!.firstElementChild!.tagName.toLowerCase();
    expect([shape("saved"), shape("applied"), shape("interviews")]).toEqual(["circle", "rect", "polygon"]);
    expect(img().querySelectorAll(".chart-bar")).toHaveLength(0);
  });
});

it("has no inline style attributes", () => {
  render(<Chart kind="line" {...props} />);
  render(<Chart kind="bars" {...props} />);
  render(<Chart kind="bars" labels={[]} series={[]} ghost ariaLabel="g" />);
  expect(document.querySelectorAll("[style]")).toHaveLength(0);
});
