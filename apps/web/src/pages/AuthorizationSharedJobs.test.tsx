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
  within(dialog).getByText(label, { selector: ".field-label, .field-label *" }).closest(".field")!.querySelector("input, select, textarea")! as HTMLInputElement;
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
// With two periods both are full size (decided 2026-12-22): the OPT is a card.
const optCard = () => openJobs(screen.getByRole("article", { name: "OPT, Feb 3, 2025 – Feb 1, 2026" }));


// Jobs fold inside full-size cards (closed by default): open a card's list.
function openJobs(card: HTMLElement): HTMLElement {
  const toggle = within(card).queryByRole("button", { name: /^Jobs\b/, expanded: false });
  if (toggle) fireEvent.click(toggle);
  return card;
}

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
    const stemCard = openJobs(screen.getByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" }));
    expect(within(stemCard).getByText("0 days", { selector: ".auth-before-days" })).toBeTruthy();
  });

  it("the OPT counts it: 0 of 90, and its jobs list shows the job with 'Logged under STEM OPT', dates clipped", async () => {
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Feb 3, 2025 – Feb 1, 2026" }));
    expect(card.textContent).toContain("0 of 90 days");
    const item = within(card).getByText("mm", { selector: "strong" }).closest("li")!;
    expect(within(item).getByText("Counts as employed")).toBeTruthy();
    expect(within(item).getByText("Logged under STEM OPT").className).toContain("auth-tag--logged");
    expect(item.textContent).toContain("Feb 3, 2025 – Feb 1, 2026 · 40 hours a week");
  });

  it("on its own STEM card: no counting note (copy audit; How Dogear counts explains it)", async () => {
    renderPage();
    const stemCard = openJobs(await screen.findByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" }));
    const item = within(stemCard).getByText("mm", { selector: "strong" }).closest("li")!;
    expect(within(item).queryByText(/Starts before this period|Counted on your/)).toBeNull();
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
    openJobs(await screen.findByRole("article", { name: "OPT, Feb 3, 2025 – Feb 1, 2026" }));
    fireEvent.click(within(optCard()).getByRole("button", { name: "Edit mm" }));
    const dialog = screen.getByRole("dialog", { name: "Edit job" });
    fireEvent.change(field(dialog, "Hours a week"), { target: { value: "35" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(mocked.updateJob).toHaveBeenCalledWith("stem", "job-mm", expect.objectContaining({ hoursPerWeek: 35 })));
  });

  it("deleting the job removes it from both periods", async () => {
    renderPage();
    openJobs(await screen.findByRole("article", { name: "OPT, Feb 3, 2025 – Feb 1, 2026" }));
    server.periods = [stemWith([]), optWith([])]; // what the API returns after the delete
    mocked.deleteJob.mockResolvedValue(undefined);
    fireEvent.click(within(optCard()).getByRole("button", { name: "Edit mm" }));
    const dialog = screen.getByRole("dialog", { name: "Edit job" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete job" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mocked.deleteJob).toHaveBeenCalledWith("stem", "job-mm"));
    await waitFor(() => expect(screen.queryByText("mm", { selector: "strong" })).toBeNull());
    expect(optCard().textContent).toContain("364 of 90 days");
  });
});

describe("a job logged under OPT that runs into STEM", () => {
  it("counts on STEM, listed there with 'Logged under OPT'", async () => {
    server.setup = SKIPPED;
    server.periods = [optWith([mm]), stemWith([])];
    renderPage();
    const days = await screen.findByRole("region", { name: "Unemployment days" });
    expect(within(days).getByText("0", { selector: ".auth-big-number" })).toBeTruthy();
    const stemCard = openJobs(screen.getByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" }));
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
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Feb 3, 2025 – Feb 1, 2026" }));
    expect(card.textContent).toContain("364 of 90 days");
    expect(within(card).getByText("Doesn't stop the count: under 20 hours a week")).toBeTruthy();
  });
});

describe("the Add job dialog", () => {
  it("a STEM job starting before STEM: no 'Counted on your OPT period too.' (copy audit)", async () => {
    server.setup = SKIPPED;
    server.periods = [stemWith([]), optWith([])];
    renderPage();
    const stemCard = openJobs(await screen.findByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" }));
    fireEvent.click(within(stemCard).getByRole("button", { name: "+ Add job" }));
    const dialog = screen.getByRole("dialog", { name: "Add a job" });
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2025-02-03" } });
    expect(within(dialog).queryByText("Counted on your OPT period too.")).toBeNull();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-03-01" } });
    expect(within(dialog).queryByText("Counted on your OPT period too.")).toBeNull();
  });

  it("without an OPT covering those days: no such note", async () => {
    server.setup = SKIPPED;
    server.periods = [stemWith([])];
    renderPage();
    const stemCard = openJobs(await screen.findByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" }));
    fireEvent.click(within(stemCard).getByRole("button", { name: "+ Add job" }));
    const dialog = screen.getByRole("dialog", { name: "Add a job" });
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2025-02-03" } });
    expect(within(dialog).queryByText("Counted on your OPT period too.")).toBeNull();
  });
});

describe("decisions of 2026-12-22 on the page", () => {
  beforeEach(() => {
    server.setup = SKIPPED;
  });

  it("1. an OPT that ended more than 180 days before STEM: not counted, with the quiet note on the STEM card", async () => {
    server.periods = [period("old", "opt", "2020-01-01", "2020-12-31"), stemWith([])];
    renderPage();
    const stemCard = openJobs(await screen.findByRole("article", { name: "STEM OPT, Feb 2, 2026 – Feb 1, 2028" }));
    expect(
      within(stemCard).getByText("Your OPT that ended Dec 2020 is not counted here because it ended more than 180 days before STEM OPT starts."),
    ).toBeTruthy();
    expect(within(stemCard).getByText("Not known yet")).toBeTruthy();
  });

  it("3. an OPT over 90: on its row in Other periods, even with STEM (and on the card when full size)", async () => {
    // OPT Jun 1, 2025 to May 31, 2026; a job from Oct 1, 2025: 122 days without one.
    const optOver = period("opt", "opt", "2025-06-01", "2026-05-31", { jobs: [job("j", "Acme", "2025-10-01", null)] });
    // A more recent ended CPT takes the second full-size place, so the OPT is a collapsed row.
    server.periods = [optOver, period("stem", "stem_opt", "2026-06-01", "2028-05-31"), period("cpt", "cpt", "2026-06-01", "2026-08-31", { employer: "Acme", workSchedule: "part_time" })];
    renderPage();
    const NOTE = "This OPT reached 122 days without a qualifying job, over the 90-day limit. Talk to your DSO.";
    const row = (await within(await screen.findByRole("region", { name: "Other periods" })).findByText("Jun 1, 2025 – May 31, 2026")).closest("li")!;
    expect(within(row).getByText(NOTE).className).toContain("auth-over");
    cleanup();
    server.periods = [optOver];
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Jun 1, 2025 – May 31, 2026" }));
    expect(within(card).getByText(NOTE).className).toContain("auth-over");
  });

  it("4. an ended OPT with 60 used: no 'Getting close'", async () => {
    server.periods = [period("opt", "opt", "2024-02-01", "2024-03-31")];
    renderPage();
    const stand = await screen.findByRole("region", { name: "Where things stand" });
    expect(stand.textContent).not.toContain("Getting close");
    expect(stand.textContent).toContain("Not at risk");
  });

  it("a job starting tomorrow: 'Starts Dec 23, 2026', never 'Counts as employed'", async () => {
    server.periods = [period("opt", "opt", "2026-10-01", "2027-09-30", { jobs: [job("j", "Acme", "2026-12-23", null)] })];
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Oct 1, 2026 – Sep 30, 2027" }));
    const item = within(card).getByText("Acme", { selector: "strong" }).closest("li")!;
    expect(within(item).getByText("Starts Dec 23, 2026")).toBeTruthy();
    expect(within(item).queryByText("Counts as employed")).toBeNull();
    expect(card.textContent).toContain("83 of 90 days");
  });

  it("7. pre-completion over 12 months: 'About 18 months, more than your 12'", async () => {
    // 546 full-time days: about 18 months.
    server.periods = [period("pre", "pre_completion_opt", "2023-01-01", "2024-06-29", { workSchedule: "full_time" })];
    renderPage();
    const summary = await screen.findByRole("region", { name: "Pre-completion OPT" });
    expect(summary.textContent).toContain("About 18 months, more than your 12");
    expect(summary.textContent).not.toContain("of 12 months");
    const card = openJobs(screen.getByRole("article", { name: "Pre-completion OPT, Jan 1, 2023 – Jun 29, 2024" }));
    expect(card.textContent).toContain("About 18 months, more than your 12");
  });
});
