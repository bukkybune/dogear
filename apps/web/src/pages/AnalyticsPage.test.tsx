// @vitest-environment happy-dom
// The Analytics page: Activity (Month by default), Jobs by stage, Outreach,
// and Work authorization (only while the module is shown). Every card shows
// its shape when empty; no sentences of explanation anywhere.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ActivityResponse, AnalyticsSummary, AuthorizationPeriodWithJobs, EmploymentRecord } from "@dogear/shared";
import { optBarModel } from "../lib/home-view";

vi.mock("../lib/api", async () => ({
  api: { getMe: vi.fn(), getActivity: vi.fn(), getAnalyticsSummary: vi.fn(), getAuthorization: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { AnalyticsPage } from "./AnalyticsPage";

const mocked = api as unknown as Record<"getMe" | "getActivity" | "getAnalyticsSummary" | "getAuthorization", ReturnType<typeof vi.fn>>;
const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const EMPTY: AnalyticsSummary = {
  byStatus: { saved: 0, applied: 0, screen: 0, interview: 0, offer: 0, closed: 0 },
  everApplied: 0,
  reachedScreenOrLater: 0,
  reachedInterviewOrLater: 0,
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
  reachedInterviewOrLater: 2,
  people: 6,
  touches: 11,
  appliedWithPerson: 3,
  optFit: { yes: 8, no: 2, unknown: 8 },
  sponsorship: { yes: 1, no: 5, unknown: 12 },
};
const local = (d: number) => new Date(2026, 11, d, 12).toISOString();
const ACTIVITY: ActivityResponse = { jobs: [{ createdAt: local(21), firstEventAt: local(21), appliedAt: [local(22)] }], interviews: [] };

function renderPage(summary: AnalyticsSummary, activity: ActivityResponse = ACTIVITY, enabled = true, periods: AuthorizationPeriodWithJobs[] = []) {
  mocked.getAuthorization.mockResolvedValue({ enabled, periods, setup: null });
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
    expect([...card.querySelectorAll(".analytics-rate")].map(text)).toEqual([
      "36% reached a screen or later · 5 of 14 applied",
      "14% reached an interview · 2 of 14 applied",
    ]);
    expect([...card.querySelectorAll(".analytics-rate-percent")].map((p) => p.classList.contains("analytics-rate-percent--zero"))).toEqual([false, false]);
  });

  it("Outreach: three tiles", async () => {
    renderPage(FULL);
    const card = await region("Outreach");
    await waitFor(() => expect(card.querySelectorAll(".analytics-tile")).toHaveLength(3));
    expect([...card.querySelectorAll(".analytics-tile")].map(text)).toEqual(["6 People added", "11 Touches logged", "21% of applied jobs have a person added · 3 of 14"]);
  });

  it("Work authorization: two donuts over all jobs", async () => {
    renderPage(FULL);
    const card = await region("Work authorization");
    await waitFor(() => expect(within(card).getAllByRole("img")).toHaveLength(2));
    expect(within(card).getAllByRole("img").map((i) => i.getAttribute("aria-label"))).toEqual([
      "Open to OPT: Yes 8 (44%), No 2 (11%), Unknown 8 (44%). 18 jobs.",
      "Sponsorship: Yes 1 (6%), No 5 (28%), Unknown 12 (67%). 18 jobs.",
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
    expect([...stages.querySelectorAll(".analytics-rate")].map(text)).toEqual([
      "0% reached a screen or later · 0 of 0 applied",
      "0% reached an interview · 0 of 0 applied",
    ]);
    expect([...stages.querySelectorAll(".analytics-rate-percent")].every((p) => p.classList.contains("analytics-rate-percent--zero"))).toBe(true);
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
    const outreach = await region("Outreach");
    expect([...outreach.querySelectorAll(".analytics-tile")].map(text)).toEqual(["0 People added", "0 Touches logged", "0% of applied jobs have a person added · 0 of 0"]);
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

// --- Work authorization tiles -----------------------------------------------------

const stamp = "2026-12-01T00:00:00.000Z";
const period = (over: Partial<AuthorizationPeriodWithJobs> = {}): AuthorizationPeriodWithJobs => ({
  id: "p",
  type: "opt",
  startDate: "2026-12-12",
  endDate: "2027-12-11",
  note: null,
  priorUnemploymentDays: null,
  employer: null,
  workSchedule: null,
  createdAt: stamp,
  updatedAt: stamp,
  jobs: [],
  ...over,
});
const employment = (over: Partial<EmploymentRecord> = {}): EmploymentRecord => ({
  id: "e",
  employer: "Globex",
  jobTitle: null,
  startDate: "2026-12-16",
  endDate: null,
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  createdAt: stamp,
  updatedAt: stamp,
  ...over,
});
// First applied Dec 5 (before the start), Dec 12 (the start day), Dec 20, and
// one moved Applied → Saved → Applied (Dec 15 then Dec 18: counted once).
const APPLIED: ActivityResponse = {
  jobs: [
    { createdAt: local(1), firstEventAt: local(1), appliedAt: [local(5)] },
    { createdAt: local(12), firstEventAt: local(12), appliedAt: [local(12)] },
    { createdAt: local(19), firstEventAt: local(19), appliedAt: [local(20)] },
    { createdAt: local(14), firstEventAt: local(14), appliedAt: [local(15), local(18)] },
    { createdAt: local(16), firstEventAt: local(16), appliedAt: [] },
  ],
  interviews: [],
};
const tiles = async () => {
  const card = await region("Work authorization");
  await waitFor(() => expect(card.querySelectorAll(".analytics-auth-tile").length).toBeGreaterThan(0));
  return [...card.querySelectorAll(".analytics-auth-tile")];
};

describe("Work authorization tiles", () => {
  // Tile 1 must say exactly what Home's OPT bar model says for the same data.
  const expectFromHome = (periods: AuthorizationPeriodWithJobs[]) => optBarModel({ enabled: true, periods, setup: null }, "2026-12-23")!;

  it.each([
    ["not working", [period()]],
    ["working", [period({ jobs: [employment()] })]],
    ["no end date", [period({ endDate: null })]],
    ["STEM OPT, days before known", [period({ type: "stem_opt", endDate: "2028-12-11", priorUnemploymentDays: 43 })]],
  ])("%s: tile 1 is Home's numbers (percent, N of L, the bar)", async (_label, periods) => {
    renderPage(FULL, APPLIED, true, periods as AuthorizationPeriodWithJobs[]);
    const [first] = await tiles();
    const bar = expectFromHome(periods as AuthorizationPeriodWithJobs[]);
    const pct = `${Math.round((bar.used! / bar.limit) * 100)}%`;
    expect(text(first!.querySelector(".auth-tile-number"))).toBe(pct);
    expect(text(first!.querySelector(".auth-tile-label"))).toBe(`${bar.used} of ${bar.limit} unemployment days used`);
    expect(first!.querySelector(".auth-tile-fill")!.getAttribute("width")).toBe(`${bar.usedPercent}%`);
  });

  it("STEM OPT with the days before it unknown: no percent, Home's STEM wording, and STEM in tile 2", async () => {
    const periods = [period({ type: "stem_opt", endDate: "2028-12-11" })];
    renderPage(FULL, APPLIED, true, periods);
    const [first, second] = await tiles();
    const bar = expectFromHome(periods);
    expect(text(first!.querySelector(".auth-tile-number"))).toBe("—");
    expect(text(first!.querySelector(".auth-tile-label"))).toBe(`${bar.stemUsed} days used on STEM OPT so far`);
    expect(text(second!)).toBe("3 applications since your STEM OPT started");
  });

  it("tile 2: jobs whose first applied day is on or after the period start, each once", async () => {
    renderPage(FULL, APPLIED, true, [period()]);
    const [, second] = await tiles();
    expect(text(second!)).toBe("3 applications since your OPT started");
  });

  it("a warning word when Home would show one", async () => {
    renderPage(FULL, APPLIED, true, [period({ startDate: "2026-10-07" })]);
    const [first] = await tiles();
    expect(text(first!)).toContain("Limit at risk");
  });

  it("no period ever set up: two dashed placeholders with a muted dash, Set up on the first", async () => {
    renderPage(FULL, APPLIED, true, []);
    const [first, second] = await tiles();
    expect(first!.classList.contains("analytics-auth-tile--empty")).toBe(true);
    expect(second!.classList.contains("analytics-auth-tile--empty")).toBe(true);
    expect(text(first!.querySelector(".auth-tile-number"))).toBe("—");
    expect(text(second!.querySelector(".auth-tile-number"))).toBe("—");
    expect(within(first as HTMLElement).getByRole("link", { name: "Set up" }).getAttribute("href")).toBe("/authorization");
    expect(within(second as HTMLElement).queryByRole("link")).toBeNull();
  });

  it("a period that has not started or has ended: no tiles (as Home hides its bar); the donuts stay", async () => {
    for (const p of [period({ startDate: "2027-01-04", endDate: "2028-01-03" }), period({ startDate: "2025-06-01", endDate: "2026-05-31" })]) {
      renderPage(FULL, APPLIED, true, [p]);
      const card = await region("Work authorization");
      await waitFor(() => expect(mocked.getAuthorization).toHaveBeenCalled());
      await waitFor(() => expect(card.querySelectorAll(".donut").length).toBe(2));
      expect(card.querySelectorAll(".analytics-auth-tile")).toHaveLength(0);
      cleanup();
    }
  });

  it("the card stays hidden with the module off", async () => {
    renderPage(FULL, APPLIED, false, [period()]);
    await region("Outreach");
    expect(screen.queryByRole("region", { name: "Work authorization" })).toBeNull();
    expect(mocked.getAuthorization).not.toHaveBeenCalled();
  });

  it("no inline styles and no sentences, with the tiles shown", async () => {
    renderPage(FULL, APPLIED, true, [period()]);
    await tiles();
    const page = document.querySelector(".analytics-page")!;
    expect(page.querySelectorAll("[style]")).toHaveLength(0);
    expect([...page.querySelectorAll("p, span, li, h2, h3")].map(text).filter((t) => /[a-z]\.$/.test(t))).toEqual([]);
  });
});
