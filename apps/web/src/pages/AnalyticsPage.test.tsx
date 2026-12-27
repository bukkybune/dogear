// @vitest-environment happy-dom
// The Analytics page: Activity (Month by default), Jobs by stage, Outreach,
// and Work authorization (only while the module is shown). Every card shows
// its shape when empty; no sentences of explanation anywhere.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ActivityResponse, AnalyticsSummary } from "@dogear/shared";

vi.mock("../lib/api", async () => ({
  api: { getMe: vi.fn(), getActivity: vi.fn(), getAnalyticsSummary: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { AnalyticsPage } from "./AnalyticsPage";

const mocked = api as unknown as Record<"getMe" | "getActivity" | "getAnalyticsSummary", ReturnType<typeof vi.fn>>;
const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const EMPTY: AnalyticsSummary = {
  byStatus: { saved: 0, applied: 0, screen: 0, interview: 0, offer: 0, closed: 0 },
  everApplied: 0,
  reachedScreenOrLater: 0,
  people: 0,
  touches: 0,
  appliedWithPerson: 0,
  optFit: { yes: 0, no: 0, unknown: 0 },
  sponsorship: { yes: 0, no: 0, unknown: 0 },
};
const FULL: AnalyticsSummary = {
  byStatus: { saved: 4, applied: 8, screen: 2, interview: 1, offer: 1, closed: 2 },
  everApplied: 14,
  reachedScreenOrLater: 5,
  people: 6,
  touches: 11,
  appliedWithPerson: 3,
  optFit: { yes: 8, no: 2, unknown: 8 },
  sponsorship: { yes: 1, no: 5, unknown: 12 },
};
const local = (d: number) => new Date(2026, 11, d, 12).toISOString();
const ACTIVITY: ActivityResponse = { jobs: [{ createdAt: local(21), firstEventAt: local(21), appliedAt: [local(22)] }], interviews: [] };

function renderPage(summary: AnalyticsSummary, activity: ActivityResponse = ACTIVITY, enabled = true) {
  mocked.getMe.mockResolvedValue({ id: "u", email: null, profile: { name: null, targetRoles: [], authorizationEnabled: enabled, createdAt: "2026-12-01T00:00:00.000Z" } });
  mocked.getActivity.mockResolvedValue(activity);
  mocked.getAnalyticsSummary.mockResolvedValue(summary);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AnalyticsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const region = (name: string) => screen.findByRole("region", { name });
const stageRows = (card: HTMLElement) =>
  [...card.querySelectorAll(".analytics-stage-row")].map((r) => ({
    label: text(r.querySelector(".analytics-stage-label")),
    count: text(r.querySelector(".analytics-stage-count")),
    width: r.querySelector(".analytics-stage-fill")?.getAttribute("width") ?? null,
  }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 23, 12));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Analytics page", () => {
  it("the heading, and the cards in order: Activity, Jobs by stage, Outreach, Work authorization", async () => {
    renderPage(FULL);
    expect(await screen.findByRole("heading", { level: 1, name: "Analytics" })).toBeTruthy();
    await region("Work authorization");
    const order = [...document.querySelectorAll(".analytics-grid > section")].map((s) => s.getAttribute("aria-labelledby") && text(document.getElementById(s.getAttribute("aria-labelledby")!)));
    expect(order).toEqual(["Activity", "Jobs by stage", "Outreach", "Work authorization"]);
  });

  it("Activity defaults to Month here", async () => {
    renderPage(FULL);
    const card = await region("Activity");
    await waitFor(() => expect(within(card).getByRole("button", { name: "Month" }).getAttribute("aria-pressed")).toBe("true"));
  });

  it("Jobs by stage: the total, six rows with counts, widths over the largest count, and the screen rate", async () => {
    renderPage(FULL);
    const card = await region("Jobs by stage");
    await waitFor(() => expect(text(card.querySelector(".analytics-stage-total"))).toBe("18 jobs"));
    expect(stageRows(card)).toEqual([
      { label: "Saved", count: "4", width: "50%" },
      { label: "Applied", count: "8", width: "100%" },
      { label: "Screen", count: "2", width: "25%" },
      { label: "Interview", count: "1", width: "12.5%" },
      { label: "Offer", count: "1", width: "12.5%" },
      { label: "Closed", count: "2", width: "25%" },
    ]);
    expect([...card.querySelectorAll(".analytics-stage-fill")].map((f) => f.getAttribute("class"))).toEqual([
      "analytics-stage-fill analytics-stage-fill--saved",
      "analytics-stage-fill analytics-stage-fill--applied",
      "analytics-stage-fill analytics-stage-fill--screen",
      "analytics-stage-fill analytics-stage-fill--interview",
      "analytics-stage-fill analytics-stage-fill--offer",
      "analytics-stage-fill analytics-stage-fill--closed",
    ]);
    expect(text(card.querySelector(".analytics-stage-rate-number"))).toBe("5 of 14");
    expect(text(card.querySelector(".analytics-stage-rate-words"))).toBe("applied jobs reached a screen or later");
  });

  it("Outreach: three tiles", async () => {
    renderPage(FULL);
    const card = await region("Outreach");
    await waitFor(() => expect(card.querySelectorAll(".analytics-tile")).toHaveLength(3));
    expect([...card.querySelectorAll(".analytics-tile")].map(text)).toEqual(["6 People added", "11 Touches logged", "3 of 14 Applied jobs with a person added"]);
  });

  it("Work authorization: two donuts over all jobs", async () => {
    renderPage(FULL);
    const card = await region("Work authorization");
    await waitFor(() => expect(within(card).getAllByRole("img")).toHaveLength(2));
    expect(within(card).getAllByRole("img").map((i) => i.getAttribute("aria-label"))).toEqual([
      "Open to OPT: Yes 8, No 2, Unknown 8. 18 jobs.",
      "Sponsorship: Yes 1, No 5, Unknown 12. 18 jobs.",
    ]);
  });

  it("module hidden: no Work authorization card", async () => {
    renderPage(FULL, ACTIVITY, false);
    await region("Outreach");
    await waitFor(() => expect(mocked.getMe).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "Work authorization" })).toBeNull();
  });

  it("brand-new: every card shows its shape (ghost Activity, empty tracks with 0, tiles at 0, dashed rings)", async () => {
    renderPage(EMPTY, { jobs: [], interviews: [] });
    const activity = await region("Activity");
    await waitFor(() => expect(activity.querySelector(".chart-baseline--dashed")).not.toBeNull());
    const stages = await region("Jobs by stage");
    await waitFor(() => expect(stageRows(stages)).toHaveLength(6));
    expect(stageRows(stages).every((r) => r.count === "0" && r.width === "0%")).toBe(true);
    expect(text(stages.querySelector(".analytics-stage-total"))).toBe("0 jobs");
    expect(text(stages.querySelector(".analytics-stage-rate-number"))).toBe("0 of 0");
    const outreach = await region("Outreach");
    expect([...outreach.querySelectorAll(".analytics-tile")].map(text)).toEqual(["0 People added", "0 Touches logged", "0 of 0 Applied jobs with a person added"]);
    const auth = await region("Work authorization");
    expect(auth.querySelectorAll(".donut-empty")).toHaveLength(2);
    expect([...auth.querySelectorAll(".donut-center")].map(text)).toEqual(["0 jobs", "0 jobs"]);
  });

  it("no sentences of explanation, and no inline style attributes", async () => {
    renderPage(FULL);
    await region("Work authorization");
    await waitFor(() => expect(document.querySelectorAll(".donut-slice").length).toBeGreaterThan(0));
    const page = document.querySelector(".analytics-page")!;
    const sentences = [...page.querySelectorAll("p, span, li, h2, h3")].map(text).filter((t) => /[a-z]\.$/.test(t));
    expect(sentences).toEqual([]);
    expect(page.querySelectorAll("[style]")).toHaveLength(0);
  });
});
