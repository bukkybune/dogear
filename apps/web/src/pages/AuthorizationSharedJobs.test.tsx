// @vitest-environment happy-dom
// Shared jobs: a job is a fact about dates, not about one period. The
// reported case: STEM OPT first (Feb 2, 2026 to Feb 1, 2028), the job "mm"
// from Feb 3, 2025 logged under it, still working; OPT Feb 3, 2025 to
// Feb 1, 2026. Today is Dec 22, 2026.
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

const field = (dialog: HTMLElement, label: string) =>
  within(dialog).getByText(label, { selector: ".field-label, .field-label *" }).closest("label")!.querySelector("input, select, textarea")! as HTMLInputElement;
const job = (id: string, employer: string, startDate: string, endDate: string | null, extra: Partial<EmploymentRecord> = {}): EmploymentRecord => ({
  id,
  employer,
  jobTitle: null,
  startDate,
  endDate,
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});
const mm = job("job-mm", "mm", "2025-02-03", null);
const stemWith = (jobs: EmploymentRecord[]) => period("stem", "stem_opt", "2026-02-02", "2028-02-01", { jobs });
const optWith = (jobs: EmploymentRecord[]) => period("opt", "opt", "2025-02-03", "2026-02-01", { jobs });
const others = () => screen.getByRole("region", { name: "Other periods" });
const showOptJobs = () => fireEvent.click(within(others()).getByRole("button", { name: "Show jobs for Feb 3, 2025 – Feb 1, 2026" }));

describe("the reported case: STEM first, the job logged under STEM a year earlier, still working", () => {
  beforeEach(() => {
    server.setup = SKIPPED;
    server.periods = [stemWith([mm]), optWith([])];
  });

  it("0 used before STEM and on STEM: 0 of 150, 150 left, never 'Over the limit'", async () => {
    renderPage();
    const days = await screen.findByRole("region", { name: "Unemployment days" });
    expect(within(days).getByText("0", { selector: ".auth-big-number" })).toBeTruthy();
    expect(within(days).getByText("150 left")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Over the limit|364/);
    const stemCard = screen.getByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" });
    expect(within(stemCard).getByText("0 days", { selector: ".auth-before-days" })).toBeTruthy();
  });

  it("the OPT counts it: 0 of 90, and its jobs list shows the job with 'Logged under STEM OPT', dates clipped", async () => {
    renderPage();
    const row = (await within(await screen.findByRole("region", { name: "Other periods" })).findByText("Feb 3, 2025 – Feb 1, 2026")).closest("li")!;
    expect(row.textContent).toContain("0 of 90 days");
    showOptJobs();
    const item = within(row).getByText("mm", { selector: "strong" }).closest("li")!;
    expect(within(item).getByText("Counts as employed")).toBeTruthy();
    expect(within(item).getByText("Logged under STEM OPT").className).toContain("auth-tag--logged");
    expect(item.textContent).toContain("Feb 3, 2025 – Feb 1, 2026 · 40 hours a week");
  });

  it("on its own STEM card: 'Starts before this period. Counted on your OPT period too.'", async () => {
    renderPage();
    const stemCard = await screen.findByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" });
    const item = within(stemCard).getByText("mm", { selector: "strong" }).closest("li")!;
    expect(within(item).getByText("Starts before this period. Counted on your OPT period too.")).toBeTruthy();
    expect(within(item).queryByText(/Logged under/)).toBeNull();
  });

  it("the timeline's OPT bar is employed, not unemployed", async () => {
    renderPage();
    const timeline = await screen.findByRole("region", { name: "Timeline" });
    fireEvent.click(within(timeline).getByRole("button", { name: "Show everything" }));
    const facts = [...timeline.querySelectorAll(".visually-hidden li")].map((li) => li.textContent ?? "");
    expect(facts).toContain("OPT: Feb 3, 2025 – Feb 1, 2026, employed");
    expect(facts.some((f) => f.startsWith("OPT:") && f.includes("unemployed"))).toBe(false);
  });

  it("Edit from the OPT's list opens the same record, saved under STEM", async () => {
    mocked.updateJob.mockResolvedValue({ ...mm, hoursPerWeek: 35 });
    renderPage();
    await screen.findByRole("region", { name: "Other periods" });
    showOptJobs();
    fireEvent.click(within(others()).getByRole("button", { name: "Edit mm" }));
    const dialog = screen.getByRole("dialog", { name: "Edit job" });
    fireEvent.change(field(dialog, "Hours a week"), { target: { value: "35" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(mocked.updateJob).toHaveBeenCalledWith("stem", "job-mm", expect.objectContaining({ hoursPerWeek: 35 })));
  });

  it("deleting the job removes it from both periods", async () => {
    renderPage();
    await screen.findByRole("region", { name: "Other periods" });
    server.periods = [stemWith([]), optWith([])]; // what the API returns after the delete
    mocked.deleteJob.mockResolvedValue(undefined);
    showOptJobs();
    fireEvent.click(within(others()).getByRole("button", { name: "Edit mm" }));
    const dialog = screen.getByRole("dialog", { name: "Edit job" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete job" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mocked.deleteJob).toHaveBeenCalledWith("stem", "job-mm"));
    await waitFor(() => expect(screen.queryByText("mm", { selector: "strong" })).toBeNull());
    const row = within(others()).getByText("Feb 3, 2025 – Feb 1, 2026").closest("li")!;
    expect(row.textContent).toContain("364 of 90 days");
  });
});

describe("a job logged under OPT that runs into STEM", () => {
  it("counts on STEM, listed there with 'Logged under OPT'", async () => {
    server.setup = SKIPPED;
    server.periods = [optWith([mm]), stemWith([])];
    renderPage();
    const days = await screen.findByRole("region", { name: "Unemployment days" });
    expect(within(days).getByText("0", { selector: ".auth-big-number" })).toBeTruthy();
    const stemCard = screen.getByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" });
    const item = within(stemCard).getByText("mm", { selector: "strong" }).closest("li")!;
    expect(within(item).getByText("Logged under OPT")).toBeTruthy();
    expect(item.textContent).toContain("Feb 2, 2026 – present · 40 hours a week");
  });
});

describe("each period's own rules", () => {
  it("a part-time job (15 hours) logged under STEM does not count on the OPT", async () => {
    server.setup = SKIPPED;
    server.periods = [stemWith([job("job-pt", "mm", "2025-02-03", null, { hoursPerWeek: 15 })]), optWith([])];
    renderPage();
    const row = (await within(await screen.findByRole("region", { name: "Other periods" })).findByText("Feb 3, 2025 – Feb 1, 2026")).closest("li")!;
    expect(row.textContent).toContain("364 of 90 days");
    showOptJobs();
    expect(within(row).getByText("Doesn't stop the count: under 20 hours a week")).toBeTruthy();
  });
});

describe("the Add job dialog", () => {
  it("a STEM job starting before STEM, with an OPT covering those days: 'Counted on your OPT period too.'", async () => {
    server.setup = SKIPPED;
    server.periods = [stemWith([]), optWith([])];
    renderPage();
    const stemCard = await screen.findByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" });
    fireEvent.click(within(stemCard).getByRole("button", { name: "+ Add job" }));
    const dialog = screen.getByRole("dialog", { name: "Add a job" });
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2025-02-03" } });
    expect(within(dialog).getByText("Counted on your OPT period too.")).toBeTruthy();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-03-01" } });
    expect(within(dialog).queryByText("Counted on your OPT period too.")).toBeNull();
  });

  it("without an OPT covering those days: no such note", async () => {
    server.setup = SKIPPED;
    server.periods = [stemWith([])];
    renderPage();
    const stemCard = await screen.findByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" });
    fireEvent.click(within(stemCard).getByRole("button", { name: "+ Add job" }));
    const dialog = screen.getByRole("dialog", { name: "Add a job" });
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2025-02-03" } });
    expect(within(dialog).queryByText("Counted on your OPT period too.")).toBeNull();
  });
});
