// @vitest-environment happy-dom
// Jobs fold inside the two full-size cards (docs/mockups/Authorization ·
// jobs fold inside full-size cards). Today is Dec 22, 2026.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse, AuthorizationSetup, AuthorizationType, EmploymentRecord, WorkSchedule } from "@dogear/shared";

vi.mock("../lib/api", async () => ({
  api: {
    getAuthorization: vi.fn(),
    createPeriod: vi.fn(),
    updatePeriod: vi.fn(),
    deletePeriod: vi.fn(),
    createJob: vi.fn(),
    updateJob: vi.fn(),
    deleteJob: vi.fn(),
    deleteAllAuthorization: vi.fn(),
    getMe: vi.fn(),
    saveSetup: vi.fn(),
    updateMe: vi.fn(),
  },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { ToastProvider } from "../lib/toast";
import { AuthorizationPage } from "./AuthorizationPage";

const mocked = api as unknown as Record<keyof typeof api, ReturnType<typeof vi.fn>>;

const period = (
  id: string,
  type: AuthorizationType,
  startDate: string,
  endDate: string | null,
  extra: { employer?: string | null; workSchedule?: WorkSchedule | null; jobs?: EmploymentRecord[] } = {},
): AuthorizationPeriodWithJobs => ({
  id,
  type,
  startDate,
  endDate,
  note: null,
  priorUnemploymentDays: null,
  employer: extra.employer ?? null,
  workSchedule: extra.workSchedule ?? null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  jobs: extra.jobs ?? [],
});

// The mockup's four CPT periods. Full-time through today: Jun 2 to Aug 22,
// 2025 (82 days) + Jan 12 to Mar 1, 2026 (49 days) = 131.
const acme = period("cpt-acme", "cpt", "2026-01-12", "2026-04-30", { employer: "Acme Co", workSchedule: "full_time" });
const globex = period("cpt-globex", "cpt", "2025-09-02", "2025-12-12", { employer: "Globex", workSchedule: "part_time" });
const northwind = period("cpt-northwind", "cpt", "2025-06-02", "2025-08-22", { employer: "Northwind Labs", workSchedule: "full_time" });
const oldCpt = period("cpt-old", "cpt", "2025-03-03", "2025-03-28");
const MOCKUP_CPTS = [acme, globex, northwind, oldCpt];
// The pre-completion mockup: full-time Jun 2 to Aug 22, 2025 (82 days, about 2.7 months).
const preOpt = period("pre-1", "pre_completion_opt", "2025-06-02", "2025-08-22", { workSchedule: "full_time" });

const STUDENT: AuthorizationSetup = {
  situation: "student",
  programEndDate: "2026-05-08",
  requestedStartDate: null,
  skippedAt: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const SKIPPED: AuthorizationSetup = { situation: null, programEndDate: null, requestedStartDate: null, skippedAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };

let server: AuthorizationResponse;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 22, 10, 0)); // Dec 22, 2026
  server = { enabled: true, setup: STUDENT, periods: [] };
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getAuthorization.mockImplementation(async () => structuredClone(server));
  mocked.createPeriod.mockImplementation(async (input: Record<string, unknown>) => {
    const created = { ...period(`new-${server.periods.length}`, input.type as AuthorizationType, "", null), ...input, jobs: [] } as AuthorizationPeriodWithJobs;
    server.periods = [...server.periods, created];
    return created;
  });
  mocked.updatePeriod.mockImplementation(async (id: string, input: Record<string, unknown>) => {
    server.periods = server.periods.map((p) => (p.id === id ? { ...p, ...input } : p));
    return server.periods.find((p) => p.id === id);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ element: <ToastProvider><Outlet /></ToastProvider>, children: [{ path: "/authorization", element: <AuthorizationPage /> }] }],
    { initialEntries: ["/authorization"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

import { readFileSync } from "node:fs";

const job = (id: string, employer: string, startDate: string): EmploymentRecord => ({
  id,
  employer,
  jobTitle: "swe",
  startDate,
  endDate: null,
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const optActive = (jobs: EmploymentRecord[]) => period("opt", "opt", "2026-02-02", "2027-02-01", { jobs });
const cptEnded = period("cpt", "cpt", "2025-05-19", "2025-08-08", { employer: "mm", workSchedule: "full_time" });
const toggleIn = (card: HTMLElement) => within(card).queryByRole("button", { name: /^Jobs/ });

beforeEach(() => {
  server.setup = SKIPPED;
});

describe("the Jobs row in a full-size card", () => {
  it("is collapsed by default: one row with Jobs, a count pill and + Add job; the list is not shown", async () => {
    server.periods = [optActive([job("j1", "mm", "2026-02-02")]), cptEnded];
    renderPage();
    const card = await screen.findByRole("article", { name: "OPT, Feb 2, 2026 – Feb 1, 2027" });
    const toggle = toggleIn(card)!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(toggle).getByText("1").className).toContain("auth-count-pill");
    expect(within(card).getByRole("button", { name: "+ Add job" })).toBeTruthy();
    expect(within(card).queryByText("mm", { selector: "strong" })).toBeNull();
    // "Days without a job" and the bar stay visible.
    expect(within(card).getByText("Days without a job")).toBeTruthy();
    expect(card.querySelector(".auth-meter")).not.toBeNull();
  });

  it("opens to show the jobs (tags and Edit) inside the card, and closes again", async () => {
    server.periods = [optActive([job("j1", "mm", "2026-02-02")]), cptEnded];
    renderPage();
    const card = await screen.findByRole("article", { name: "OPT, Feb 2, 2026 – Feb 1, 2027" });
    const toggle = toggleIn(card)!;
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const list = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(card.contains(list)).toBe(true);
    expect(within(list).getByText("mm", { selector: "strong" })).toBeTruthy();
    expect(within(list).getByText("Counts as employed")).toBeTruthy();
    expect(within(list).getByRole("button", { name: "Edit mm" })).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(card).queryByText("mm", { selector: "strong" })).toBeNull();
  });

  it("each card opens and closes on its own", async () => {
    server.periods = [
      period("stem", "stem_opt", "2026-02-02", "2028-02-01", { jobs: [job("j1", "mm", "2026-02-02")] }),
      period("opt", "opt", "2025-02-03", "2026-02-01", { jobs: [job("j2", "nn", "2025-02-03")] }),
    ];
    renderPage();
    const stemCard = await screen.findByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" });
    const optCard = screen.getByRole("article", { name: "OPT, Feb 3, 2025 – Feb 1, 2026" });
    fireEvent.click(toggleIn(stemCard)!);
    expect(toggleIn(stemCard)!.getAttribute("aria-expanded")).toBe("true");
    expect(toggleIn(optCard)!.getAttribute("aria-expanded")).toBe("false");
    // The STEM card's "Before STEM OPT" box stays visible either way.
    expect(within(stemCard).getByText("Before STEM OPT")).toBeTruthy();
  });

  it("no jobs yet: 'Jobs' and 'None yet' with + Add job; nothing to open, no triangle", async () => {
    server.periods = [optActive([]), cptEnded];
    renderPage();
    const card = await screen.findByRole("article", { name: "OPT, Feb 2, 2026 – Feb 1, 2027" });
    expect(toggleIn(card)).toBeNull();
    expect(within(card).getByText("None yet")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "+ Add job" })).toBeTruthy();
    expect(card.querySelector(".auth-jobs-caret, .auth-caret")).toBeNull();
  });

  it("CPT and Other cards have no Jobs section", async () => {
    server.periods = [cptEnded, period("x", "other", "2026-06-01", null)];
    renderPage();
    for (const name of ["CPT, May 19 – Aug 8, 2025", "Other, Jun 1, 2026 – end date not set"]) {
      const card = await screen.findByRole("article", { name });
      expect(within(card).queryByText("Jobs")).toBeNull();
      expect(within(card).queryByRole("button", { name: "+ Add job" })).toBeNull();
    }
  });
});

describe("the two cards are not stretched to the same height", () => {
  it("the full-size grid aligns cards to the top and nothing pushes content to the bottom", () => {
    const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
    const rule = (selector: string) => {
      const blocks = [...css.matchAll(new RegExp(`(^|\\n)${selector.replace(/[.]/g, "\\.")} \\{([^}]*)\\}`, "g"))].map((m) => m[2]);
      return blocks.join("\n");
    };
    expect(rule(".auth-full")).toMatch(/align-items:\s*start/);
    expect(rule(".auth-full")).not.toMatch(/align-items:\s*stretch/);
    expect(rule(".auth-card-bottom")).not.toMatch(/margin-top:\s*auto/);
  });
});
