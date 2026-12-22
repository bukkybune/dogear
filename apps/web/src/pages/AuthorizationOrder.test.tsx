// @vitest-environment happy-dom
// The page order (docs/mockups/Authorization · section order, · all types,
// tidier layout, · collapsed rows option C), as the page renders it. Today
// is Dec 21, 2026 here (the walkthrough date) unless a case says otherwise.
//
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
  vi.setSystemTime(new Date(2026, 11, 21, 10, 0)); // Dec 21, 2026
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

const fullCards = () => [...document.querySelectorAll(".auth-full > article")].map((a) => a.getAttribute("aria-label"));
const fullRow = () => document.querySelector(".auth-full")!;
const opt = (id: string, s: string, e: string | null) => period(id, "opt", s, e);
const stem = (id: string, s: string, e: string | null) => period(id, "stem_opt", s, e);
const cpt = (id: string, s: string, e: string, employer = "microsoft") => period(id, "cpt", s, e, { employer, workSchedule: "full_time" });
const pre = (id: string, s: string, e: string) => period(id, "pre_completion_opt", s, e, { workSchedule: "full_time" });

describe("the five cases (reading order left to right; side by side, not a list)", () => {
  it("1. on CPT, OPT later: CPT | OPT", async () => {
    server.periods = [pre("p", "2024-02-05", "2024-12-04"), cpt("c", "2026-09-01", "2027-01-15"), opt("o", "2027-06-01", "2028-05-31"), stem("s", "2028-06-01", "2030-05-31")];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["CPT, Sep 1, 2026 – Jan 15, 2027", "OPT, Jun 1, 2027 – May 31, 2028"]);
    expect(fullRow().className).not.toContain("auth-full--single");
    expect(fullRow().tagName).toBe("DIV"); // a grid row, not a numbered list
  });

  it("2. on OPT, STEM later: OPT | STEM OPT", async () => {
    server.periods = [cpt("c", "2026-05-18", "2026-08-07"), opt("o", "2026-09-01", "2027-08-31"), stem("s", "2027-09-01", "2029-08-31")];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["OPT, Sep 1, 2026 – Aug 31, 2027", "STEM OPT, Sep 1, 2027 – Aug 31, 2029"]);
  });

  it("3. nothing active: the CPT that ended Aug 2026 | the OPT starting Feb 2027", async () => {
    server.periods = [
      cpt("c-old", "2025-05-19", "2025-08-08"),
      pre("p", "2024-02-05", "2024-12-04"),
      cpt("c", "2026-05-18", "2026-08-07"),
      opt("o", "2027-02-01", "2028-01-31"),
      stem("s", "2028-02-01", "2030-01-31"),
    ];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["CPT, May 18 – Aug 7, 2026", "OPT, Feb 1, 2027 – Jan 31, 2028"]);
    const [left, right] = document.querySelectorAll(".auth-full > article");
    expect(within(left as HTMLElement).getByText("Ended").className).toContain("auth-status--ended");
    expect(within(right as HTMLElement).getByText("Coming up").className).toContain("auth-status--not_started");
  });

  it("4. nothing ended, only OPT coming: OPT full width", async () => {
    server.periods = [opt("o", "2027-02-01", "2028-01-31")];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["OPT, Feb 1, 2027 – Jan 31, 2028"]);
    expect(fullRow().className).toContain("auth-full--single");
    expect(screen.queryByRole("region", { name: "Other periods" })).toBeNull();
  });

  it("5. on STEM OPT, nothing after: STEM left, the OPT that ended most recently right; the older CPT collapsed", async () => {
    server.periods = [opt("o", "2025-01-01", "2025-12-31"), stem("s", "2026-01-01", "2027-12-31"), cpt("c", "2024-05-01", "2024-08-01")];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["STEM OPT, Jan 1, 2026 – Dec 31, 2027", "OPT, Jan 1 – Dec 31, 2025"]);
    expect(fullRow().className).not.toContain("auth-full--single");
    expect(within(screen.getByRole("region", { name: "Other periods" })).getByText("CPT", { selector: ".auth-type" })).toBeTruthy();
  });

  it("two active at once: both full size, no previous card", async () => {
    server.periods = [cpt("old", "2025-05-01", "2025-08-01"), opt("o", "2026-06-01", "2027-05-31"), cpt("c", "2026-09-01", "2027-01-15")];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["OPT, Jun 1, 2026 – May 31, 2027", "CPT, Sep 1, 2026 – Jan 15, 2027"]);
    for (const a of document.querySelectorAll(".auth-full > article")) expect(within(a as HTMLElement).getByText("Active").className).toContain("auth-status--running");
  });
});

describe("the summary rows stay in the same place", () => {
  it("row 1 then row 2 then the timeline, then the full-size cards, then Other periods", async () => {
    server.periods = [cpt("c-old", "2025-05-19", "2025-08-08"), pre("p", "2024-02-05", "2024-12-04"), cpt("c", "2026-05-18", "2026-08-07"), opt("o", "2027-02-01", "2028-01-31"), stem("s", "2028-02-01", "2030-01-31")];
    renderPage();
    await screen.findAllByRole("article");
    const order = [...document.querySelectorAll("h2")].map((h) => h.textContent);
    const at = (t: string) => order.indexOf(t);
    expect(at("Unemployment days")).toBeLessThan(at("Where things stand"));
    expect(at("Where things stand")).toBeLessThan(at("Full-time CPT so far"));
    expect(at("Full-time CPT so far")).toBeLessThan(at("Pre-completion OPT"));
    expect(at("Pre-completion OPT")).toBeLessThan(at("Timeline"));
    expect(at("Timeline")).toBeLessThan(at("Other periods"));
    const fullTop = document.querySelector(".auth-full")!;
    const timeline = screen.getByRole("region", { name: "Timeline" });
    expect(timeline.compareDocumentPosition(fullTop) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a CPT total alone takes the full width", async () => {
    server.periods = [opt("o", "2027-02-01", "2028-01-31"), cpt("c", "2026-05-18", "2026-08-07")];
    renderPage();
    const card = await screen.findByRole("region", { name: "Full-time CPT so far" });
    expect(card.parentElement!.className).toContain("auth-summary--single");
  });
});

describe("Other periods: groups, order, tags, rows", () => {
  const TEST_ACCOUNT = [
    cpt("c-old", "2025-05-19", "2025-08-08"),
    pre("p", "2024-02-05", "2024-12-04"),
    cpt("c", "2026-05-18", "2026-08-07"),
    opt("o", "2027-02-01", "2028-01-31"),
    stem("s", "2028-02-01", "2030-01-31"),
  ];

  it("coming-up groups first, then ended by most recent end; the first is open; summary lines and tags", async () => {
    server.periods = TEST_ACCOUNT;
    renderPage();
    const others = await screen.findByRole("region", { name: "Other periods" });
    expect(others.textContent).toContain("Previous and next-up periods are shown in full above");
    const toggles = within(others).getAllByRole("button", { expanded: true }).concat(within(others).getAllByRole("button", { expanded: false }));
    const groups = [...others.querySelectorAll(".auth-group-toggle")];
    expect(groups.map((g) => g.querySelector(".auth-type")!.textContent)).toEqual(["STEM OPT", "CPT", "Pre-completion OPT"]);
    expect(groups.map((g) => g.getAttribute("aria-expanded"))).toEqual(["true", "false", "false"]);
    expect(groups[0]!.querySelector(".auth-group-count")!.textContent).toBe("1 period");
    expect(groups[0]!.querySelector(".auth-group-sub")!.textContent).toBe("Starts Feb 1, 2028");
    expect(groups[0]!.querySelector(".auth-status--not_started")!.textContent).toBe("Coming up");
    expect(groups[1]!.querySelector(".auth-group-sub")!.textContent).toBe("Ended Aug 2025 · 82 days of full-time");
    expect(groups[1]!.querySelector(".auth-status")).toBeNull(); // ended: quiet text, no tag
    expect(groups[2]!.querySelector(".auth-group-sub")!.textContent).toBe("About 10 of your 12 months");
    expect(toggles.length).toBe(3);
    // The open STEM row: dates, "0 of 150 days"-style count, Edit.
    const row = within(others).getByText("Feb 1, 2028 – Jan 31, 2030").closest("li")!;
    expect(row.textContent).toMatch(/days used on STEM OPT|of 150 days/);
    expect(within(row).getByRole("button", { name: /^Edit/ })).toBeTruthy();
  });

  it("opening and closing a group", async () => {
    server.periods = TEST_ACCOUNT;
    renderPage();
    const others = await screen.findByRole("region", { name: "Other periods" });
    const cptToggle = [...others.querySelectorAll(".auth-group-toggle")][1] as HTMLButtonElement;
    fireEvent.click(cptToggle);
    expect(cptToggle.getAttribute("aria-expanded")).toBe("true");
    const cptRow = within(others).getByText("microsoft", { selector: ".auth-row-name" }).closest("li")!;
    expect(cptRow.textContent).toContain("May 19 – Aug 8, 2025");
    expect(cptRow.textContent).toContain("Full-time");
    expect(cptRow.querySelector(".auth-tag")).toBeNull(); // "Full-time" is plain text, no pill
    fireEvent.click(cptToggle);
    expect(cptToggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("an ended OPT row: 'Show jobs' expands its jobs under the row, one row at a time", async () => {
    const withJob = { ...opt("o1", "2023-06-01", "2024-05-31"), jobs: [{ id: "j1", employer: "Globex", jobTitle: null, startDate: "2023-06-01", endDate: null, hoursPerWeek: 40, paid: true, relatedToField: true, createdAt: "2024-01-01T00:00:00.000Z", updatedAt: "2024-01-01T00:00:00.000Z" }] };
    // A CPT that ended more recently takes the second full-size place, so both OPTs are collapsed rows.
    server.periods = [withJob, opt("o2", "2021-06-01", "2022-05-31"), stem("s", "2026-01-01", "2027-12-31"), cpt("c", "2025-05-01", "2025-08-01")];
    renderPage();
    const others = await screen.findByRole("region", { name: "Other periods" });
    const show1 = within(others).getByRole("button", { name: "Show jobs for Jun 1, 2023 – May 31, 2024" });
    const show2 = within(others).getByRole("button", { name: "Show jobs for Jun 1, 2021 – May 31, 2022" });
    expect(show1.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(show1);
    expect(show1.getAttribute("aria-expanded")).toBe("true");
    const jobs = document.getElementById(show1.getAttribute("aria-controls")!)!;
    expect(within(jobs).getByText("Globex", { selector: "strong" })).toBeTruthy();
    expect(within(jobs).getByRole("button", { name: "+ Add job" })).toBeTruthy();
    fireEvent.click(show2);
    expect(show1.getAttribute("aria-expanded")).toBe("false");
    expect(show2.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("the timeline: around today by default, with 'Show everything'", () => {
  it("names the periods outside the window and can show everything", async () => {
    server.periods = [cpt("c-old", "2025-05-19", "2025-08-08"), pre("p", "2024-02-05", "2024-12-04"), cpt("c", "2026-05-18", "2026-08-07"), opt("o", "2027-02-01", "2028-01-31"), stem("s", "2028-02-01", "2030-01-31")];
    renderPage();
    const timeline = await screen.findByRole("region", { name: "Timeline" });
    expect(within(timeline).getByRole("button", { name: "Around today" }).getAttribute("aria-pressed")).toBe("true");
    expect(timeline.textContent).toContain("Showing Dec 2025 to Dec 2028. 2 earlier periods are not shown (CPT 2025, pre-completion OPT 2024).");
    expect([...timeline.querySelectorAll(".auth-timeline-label")].map((l) => l.textContent)).toEqual(["CPT", "OPT", "STEM OPT"]);
    expect(timeline.textContent).toContain("continues outside the range shown"); // the STEM bar is cut, not dropped
    fireEvent.click(within(timeline.querySelector(".auth-timeline-note") as HTMLElement).getByRole("button", { name: "Show everything" }));
    expect(within(timeline).getByRole("button", { name: "Show everything" }).getAttribute("aria-pressed")).toBe("true");
    expect([...timeline.querySelectorAll(".auth-timeline-label")].map((l) => l.textContent)).toEqual(["CPT", "Pre-completion OPT", "OPT", "STEM OPT"]);
    expect(timeline.querySelector(".auth-timeline-note")).toBeNull();
  });
});

describe("the empty state's intro", () => {
  it("says the counter is for OPT and STEM OPT", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [] };
    renderPage();
    expect(
      await screen.findByText(
        "If you are on OPT or STEM OPT, Dogear keeps a running estimate of your unemployment days. You can track CPT and pre-completion OPT here too.",
      ),
    ).toBeTruthy();
  });
});

describe("Other periods: the first group is open even when it appears later", () => {
  it("a group that appears after the card first rendered starts open (until the user toggles it)", async () => {
    const { OtherPeriodsCard } = await import("./authorization/OtherPeriodsCard");
    const noop = () => {};
    const optEnded = opt("o", "2025-02-03", "2026-02-01");
    const { rerender } = render(<OtherPeriodsCard others={[]} periods={[]} today="2026-12-22" onEditPeriod={noop} onAddJob={noop} onEditJob={noop} />);
    rerender(<OtherPeriodsCard others={[optEnded]} periods={[optEnded]} today="2026-12-22" onEditPeriod={noop} onAddJob={noop} onEditJob={noop} />);
    const toggle = screen.getByRole("button", { name: /OPT/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("always two when possible (decided 2026-12-22)", () => {
  it("two ended CPTs: both full size, the earlier on the left, no Other periods card", async () => {
    server.periods = [cpt("b", "2025-05-19", "2025-08-08"), cpt("a", "2024-05-20", "2024-08-09")];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["CPT, May 20 – Aug 9, 2024", "CPT, May 19 – Aug 8, 2025"]);
    expect(screen.queryByRole("region", { name: "Other periods" })).toBeNull();
  });

  it("on CPT with OPT next and STEM later: CPT left, OPT right, STEM collapsed", async () => {
    server.periods = [stem("s", "2028-06-01", "2030-05-31"), opt("o", "2027-06-01", "2028-05-31"), cpt("c", "2026-09-01", "2027-01-15")];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["CPT, Sep 1, 2026 – Jan 15, 2027", "OPT, Jun 1, 2027 – May 31, 2028"]);
    expect(within(screen.getByRole("region", { name: "Other periods" })).getByText("STEM OPT", { selector: ".auth-type" })).toBeTruthy();
  });

  it("an Other period can be one of the two (its own card)", async () => {
    server.periods = [period("x", "other", "2026-01-01", null), opt("o", "2027-02-01", "2028-01-31")];
    renderPage();
    await screen.findAllByRole("article");
    expect(fullCards()).toEqual(["Other, Jan 1, 2026 – end date not set", "OPT, Feb 1, 2027 – Jan 31, 2028"]);
  });
});

describe("copy audit: 'How Dogear counts' in Info and resources", () => {
  it("lists the moved explanations, with the estimate wording", async () => {
    server.periods = [opt("o", "2027-02-01", "2028-01-31")];
    renderPage();
    const info = await screen.findByRole("region", { name: "Info and resources" });
    const how = within(info).getByRole("heading", { name: "How Dogear counts" }).parentElement!;
    for (const line of [
      "These are estimates. Confirm them with your DSO.",
      "A period counts only the days inside its own dates, from its start date through today or its end date.",
      "A job counts on every OPT and STEM OPT period its dates touch, whichever period you added it to, under that period's rules.",
      "STEM OPT includes the days used on the OPT just before it, if that OPT ended no more than 180 days before STEM OPT starts. When your OPT period is on file, its days are used instead of a number you typed.",
      "Months of OPT left: 12 months minus the pre-completion OPT that ended before that OPT starts. Part-time counts as half.",
      "A year of full-time CPT is counted as 365 days.",
    ]) {
      expect(within(how).getByText(line)).toBeTruthy();
    }
  });
});
