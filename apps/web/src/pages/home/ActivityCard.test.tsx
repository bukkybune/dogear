// @vitest-environment happy-dom
// Home's Activity card: grouped bars (Saved, Applied, Interviews) with a
// Week / Month / All switch, from GET /activity, bucketed in the user's days.
// The clock is fixed at Wednesday, Dec 23, 2026, noon local time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ActivityResponse } from "@dogear/shared";

vi.mock("../../lib/api", async () => ({
  api: { getActivity: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../lib/api-client")>("../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../lib/api";
import { ActivityCard } from "./ActivityCard";

const mocked = api as unknown as { getActivity: ReturnType<typeof vi.fn> };
const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
const dec = (d: number, h = 12) => local(2026, 12, d, h);

function renderCard(data: ActivityResponse) {
  mocked.getActivity.mockResolvedValue(data);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ActivityCard />
    </QueryClientProvider>,
  );
  return screen.findByRole("region", { name: "Activity" });
}
const button = (name: string) => screen.getByRole("button", { name });
const chartOf = (card: HTMLElement) => within(card).getByRole("img");
const texts = (root: Element, sel: string) => [...root.querySelectorAll(sel)].map((t) => t.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 23, 12, 0));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const populated: ActivityResponse = {
  jobs: [
    { createdAt: dec(21), firstEventAt: dec(21), appliedAt: [dec(22)] },
    { createdAt: dec(22), firstEventAt: dec(22), appliedAt: [] },
    { createdAt: local(2026, 10, 5), firstEventAt: local(2026, 10, 5), appliedAt: [local(2026, 11, 2)] },
  ],
  interviews: [dec(9), dec(23, 9)],
};

async function loaded(data: ActivityResponse) {
  const card = await renderCard(data);
  await waitFor(() => expect(card.querySelector(".chart-ghost")).toBeNull());
  return card;
}

describe("ActivityCard: grouped bars", () => {
  it("Week by default: bars, no line or polyline, the day labels, the summary", async () => {
    const card = await loaded(populated);
    const chart = chartOf(card);
    expect(chart.querySelectorAll(".chart-bar").length).toBeGreaterThan(0);
    expect(chart.querySelectorAll("line.chart-segment, polyline, .chart-point")).toHaveLength(0);
    expect(["Week", "Month", "All"].map((n) => button(n).getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
    expect(texts(chart, ".chart-x-label")).toEqual(["Mon", "Tue", "Wed"]);
    // The count labels show the numbers: no summary line.
    expect(card.querySelector(".chart-summary")).toBeNull();
  });

  it("the aria-label lists every group and its non-zero values", async () => {
    const card = await loaded(populated);
    expect(chartOf(card).getAttribute("aria-label")).toBe("Activity chart, this week. Mon: 1 saved. Tue: 1 saved, 1 applied. Wed: 1 interview.");
  });

  it("zero draws no bar; each group keeps Saved, Applied, Interviews in order; a count above each bar", async () => {
    const card = await loaded(populated);
    const chart = chartOf(card);
    const bars = [...chart.querySelectorAll(".chart-bar")].map((b) => `${b.getAttribute("data-group")}:${b.getAttribute("data-series")}`);
    expect(bars).toEqual(["0:saved", "1:saved", "1:applied", "2:interviews"]);
    expect(texts(chart, ".chart-count")).toEqual(["1", "1", "1", "1"]);
  });

  it("whole-number ticks with a minimum top of 3", async () => {
    const card = await loaded(populated);
    expect(texts(chartOf(card), ".chart-y-label")).toEqual(["0", "1", "2", "3"]);
  });

  it("the switch changes the range, the summary and the groups", async () => {
    const card = await loaded(populated);
    fireEvent.click(button("Month"));
    expect(button("Month").getAttribute("aria-pressed")).toBe("true");
    expect(card.querySelector(".chart-summary")).toBeNull();
    expect(texts(chartOf(card), ".chart-x-label")).toEqual(["Wk 1", "Wk 2", "Wk 3", "Wk 4"]);
    fireEvent.click(button("All"));
    expect(card.querySelector(".chart-summary")).toBeNull();
    expect(texts(chartOf(card), ".chart-x-label")).toEqual(["Oct", "Nov", "Dec"]);
    expect(chartOf(card).getAttribute("aria-label")).toBe("Activity chart, all time. Oct: 1 saved. Nov: 1 applied. Dec: 2 saved, 1 applied, 2 interviews.");
  });

  it("more than 12 groups (All, 16 months): every other label, no count labels", async () => {
    const jobs = Array.from({ length: 16 }, (_, i) => {
      const at = new Date(2025, 8 + i, 10, 12).toISOString(); // Sep 2025 to Dec 2026
      return { createdAt: at, firstEventAt: at, appliedAt: [at] };
    });
    const card = await loaded({ jobs, interviews: [] });
    fireEvent.click(button("All"));
    const chart = chartOf(card);
    const labels = texts(chart, ".chart-x-label");
    expect(labels.length).toBeLessThanOrEqual(8);
    expect(labels[0]).toBe("Sep ’25");
    expect(chart.querySelectorAll(".chart-count")).toHaveLength(0);
    expect(chart.querySelectorAll(".chart-bar")).toHaveLength(32);
    // Counts hidden, so the summary line carries the numbers.
    expect(within(card).getByText("All time: 16 saved, 16 applied, 0 interviews.")).toBeTruthy();
  });

  it("no activity at all: the ghost, no bars, the switch dimmed and disabled, no sentence", async () => {
    const card = await renderCard({ jobs: [], interviews: [] });
    await waitFor(() => expect(card.querySelector(".chart-baseline--dashed")).not.toBeNull());
    expect(card.querySelectorAll(".chart-bar")).toHaveLength(0);
    expect(card.querySelector(".chart-switch--dim")).not.toBeNull();
    for (const name of ["Week", "Month", "All"]) expect((button(name) as HTMLButtonElement).disabled).toBe(true);
    expect(card.querySelector(".chart-summary")).toBeNull();
    expect(within(card).queryByText(/\./)).toBeNull();
  });

  it("an empty range while others have data: the real chart with an empty plot and the axis, not the ghost", async () => {
    const card = await loaded({ jobs: [{ createdAt: local(2026, 10, 5), firstEventAt: local(2026, 10, 5), appliedAt: [] }], interviews: [] });
    const chart = chartOf(card);
    expect(card.querySelector(".chart-baseline--dashed")).toBeNull();
    expect(chart.querySelectorAll(".chart-bar")).toHaveLength(0);
    expect(chart.querySelectorAll(".chart-axis")).toHaveLength(1);
    expect(texts(chart, ".chart-x-label")).toEqual(["Mon", "Tue", "Wed"]);
    // No bars, so no count labels: the summary line shows the zeros.
    expect(within(card).getByText("This week: 0 saved, 0 applied, 0 interviews.")).toBeTruthy();
    expect(chart.getAttribute("aria-label")).toBe("Activity chart, this week. Mon: none. Tue: none. Wed: none.");
  });

  it("has no inline style attributes, and no Analytics link", async () => {
    const card = await loaded(populated);
    expect(card.querySelectorAll("[style]")).toHaveLength(0);
    expect(within(card).queryByRole("link")).toBeNull();
  });
});
