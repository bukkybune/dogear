// @vitest-environment happy-dom
// Stage 3: CPT, pre-completion OPT and Other on the Authorization page, from
// docs/mockups/Authorization · with CPT, · with pre-completion OPT,
// Add period · CPT, pre-completion OPT, OPT after it, and · type picker
// options (option B). Today is Mar 1, 2026 (the mockups' date).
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
  vi.setSystemTime(new Date(2026, 2, 1, 10, 0)); // Mar 1, 2026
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
const helpOf = (dialog: HTMLElement, label: string) => field(dialog, label).closest(".field")!.querySelector(".field-help")?.textContent;
const picker = () => screen.getByRole("dialog", { name: "What are you adding?" });
const form = () => screen.getByRole("dialog", { name: "Add a period" });

async function pick(type: string, button = "+ Add period") {
  fireEvent.click(await screen.findByRole("button", { name: button }));
  fireEvent.click(within(picker()).getByRole("radio", { name: type }));
  fireEvent.click(within(picker()).getByRole("button", { name: "Continue" }));
  return form();
}

describe("Add period, option B: pick the type first", () => {
  beforeEach(() => {
    server.periods = [acme];
  });

  it("'+ Add period' asks 'What are you adding?' with five types, each with one line", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add period" }));
    const dialog = picker();
    const radios = within(dialog).getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("value"))).toEqual(["opt", "pre_completion_opt", "stem_opt", "cpt", "other"]);
    const lines: [string, string][] = [
      ["OPT", "After you graduate. Has the 90-day unemployment counter."],
      ["Pre-completion OPT", "OPT before you graduate. No counter."],
      ["STEM OPT", "The 24-month extension. 150 days in total."],
      ["CPT", "Training your DSO put on your I-20. No counter."],
      ["Other", "A pending application, or anything else."],
    ];
    for (const [name, line] of lines) {
      const radio = within(dialog).getByRole("radio", { name });
      expect(document.getElementById(radio.getAttribute("aria-describedby")!)!.textContent).toBe(line);
    }
    expect((within(dialog).getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Continue opens the form with a type tag and 'Change type'; there is no type switch", async () => {
    renderPage();
    const dialog = await pick("CPT");
    expect(within(dialog).getByText("CPT", { selector: ".auth-type" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Change type" })).toBeTruthy();
    expect(within(dialog).queryByRole("radio", { name: "OPT" })).toBeNull();
  });

  it("'Change type' goes back to step 1 and keeps what was typed", async () => {
    renderPage();
    let dialog = await pick("CPT");
    fireEvent.change(field(dialog, "Employer"), { target: { value: "Acme Co" } });
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-06-01" } });
    fireEvent.change(field(dialog, "End date"), { target: { value: "2026-08-14" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Part-time" }));
    fireEvent.change(field(dialog, "Note"), { target: { value: "Summer" } });

    fireEvent.click(within(dialog).getByRole("button", { name: "Change type" }));
    expect((within(picker()).getByRole("radio", { name: "CPT" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(picker()).getByRole("radio", { name: "Pre-completion OPT" }));
    fireEvent.click(within(picker()).getByRole("button", { name: "Continue" }));
    dialog = form();
    expect(within(dialog).getByText("Pre-completion OPT", { selector: ".auth-type" })).toBeTruthy();
    expect(field(dialog, "Start date").value).toBe("2026-06-01");
    expect(field(dialog, "End date").value).toBe("2026-08-14");
    expect(field(dialog, "Note").value).toBe("Summer");
    expect((within(dialog).getByRole("radio", { name: "Part-time" }) as HTMLInputElement).checked).toBe(true);
    expect(within(dialog).queryByText("Employer", { selector: ".field-label" })).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "Change type" }));
    fireEvent.click(within(picker()).getByRole("radio", { name: "CPT" }));
    fireEvent.click(within(picker()).getByRole("button", { name: "Continue" }));
    expect(field(form(), "Employer").value).toBe("Acme Co");
  });

  it("a tile in the empty state skips step 1", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add CPT" }));
    expect(screen.queryByRole("dialog", { name: "What are you adding?" })).toBeNull();
    expect(within(form()).getByText("CPT", { selector: ".auth-type" })).toBeTruthy();
  });
});

describe("the CPT form (mockup and approved strings)", () => {
  it("has employer, I-20 dates, full-time or part-time, the limit and the DSO note; saves every field", async () => {
    renderPage();
    const dialog = await pick("CPT", "+ Add a period");
    expect(field(dialog, "Employer").getAttribute("placeholder")).toBe("Company");
    expect(helpOf(dialog, "Start date")).toBe("Use the start date on your I-20.");
    expect(helpOf(dialog, "End date")).toBe("Use the end date on your I-20.");
    const schedule = within(dialog).getByRole("group", { name: "Full-time or part-time" });
    expect(within(schedule).getAllByRole("radio").map((r) => (r.closest("label") as HTMLElement).textContent)).toEqual(["Full-time", "Part-time"]);
    expect(within(schedule).getByText("Full-time is more than 20 hours a week. Your I-20 says which.")).toBeTruthy();
    expect(field(dialog, "Unemployment limit").value).toBe("No unemployment counter");
    expect(within(dialog).getByText("Your DSO must authorize CPT before you start. You cannot start before the start date on your I-20.")).toBeTruthy();

    fireEvent.change(field(dialog, "Employer"), { target: { value: "  Acme Co " } });
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-06-01" } });
    fireEvent.change(field(dialog, "End date"), { target: { value: "2026-08-14" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Full-time" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() =>
      expect(mocked.createPeriod).toHaveBeenCalledWith({
        type: "cpt",
        startDate: "2026-06-01",
        endDate: "2026-08-14",
        note: null,
        employer: "Acme Co",
        workSchedule: "full_time",
      }),
    );
  });

  it("asks for the employer, the end date and the schedule before sending anything", async () => {
    renderPage();
    const dialog = await pick("CPT", "+ Add a period");
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-06-01" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    expect(await within(dialog).findByText("Enter the employer.")).toBeTruthy();
    expect(within(dialog).getByText("Enter the end date.")).toBeTruthy();
    expect(within(dialog).getByText("Choose full-time or part-time.")).toBeTruthy();
    expect(mocked.createPeriod).not.toHaveBeenCalled();
    // Each error marks its field and describes it, outside the label.
    const employer = field(dialog, "Employer");
    expect(employer.getAttribute("aria-invalid")).toBe("true");
    expect(describedText(employer)).toBe("Enter the employer.");
    expect((employer as HTMLInputElement).labels?.[0]?.textContent).not.toContain("Enter the employer.");
    expect(field(dialog, "End date").getAttribute("aria-invalid")).toBe("true");
  });
});

describe("the pre-completion form, and OPT after it", () => {
  it("EAD start, optional end, schedule with its help; warns past 12 months; saves the schedule", async () => {
    renderPage();
    const dialog = await pick("Pre-completion OPT", "+ Add a period");
    expect(helpOf(dialog, "Start date")).toBe("Use the start date on your EAD card.");
    expect(within(dialog).getByText("Part-time while school is in session.")).toBeTruthy();
    expect(field(dialog, "Unemployment limit").value).toBe("No unemployment counter");
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2025-01-01" } });
    expect(field(dialog, "End date").value).toBe(""); // never suggested
    fireEvent.change(field(dialog, "End date"), { target: { value: "2026-01-01" } });
    expect(within(dialog).getByText("Pre-completion OPT is part of your 12 months of OPT. Check your EAD card.")).toBeTruthy();
    fireEvent.change(field(dialog, "End date"), { target: { value: "2025-08-31" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Part-time" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() =>
      expect(mocked.createPeriod).toHaveBeenCalledWith({
        type: "pre_completion_opt",
        startDate: "2025-01-01",
        endDate: "2025-08-31",
        note: null,
        workSchedule: "part_time",
      }),
    );
  });

  it("OPT after a pre-completion period shows the hint; without one it does not", async () => {
    server.periods = [preOpt];
    renderPage();
    const dialog = await pick("OPT");
    // 82 full-time days: about 2.7 months used, about 9.3 left.
    const HINT = "You had pre-completion OPT (about 2.7 months). If it was at the same degree level, you have about 9.3 months of OPT left. Check your EAD card.";
    expect(within(dialog).getByText(HINT)).toBeTruthy();
    cleanup();
    server.periods = [acme];
    renderPage();
    expect(within(await pick("OPT")).queryByText(HINT)).toBeNull();
  });
});

describe("the empty state: five tiles", () => {
  it("in order, with the approved wording, and no cap-gap text anywhere", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [] };
    renderPage();
    const tiles = (await screen.findAllByRole("listitem")).filter((li) => li.classList.contains("auth-tile"));
    expect(tiles.map((t) => t.querySelector(".auth-type")!.textContent)).toEqual(["OPT", "STEM OPT", "Pre-completion OPT", "CPT", "Other"]);
    expect(tiles.map((t) => t.querySelector(".auth-tile-text")!.textContent)).toEqual([
      "Post-completion OPT, after you graduate. Tracks your 90 days of unemployment from your EAD start date.",
      "The 24-month extension. Carries over unused OPT days and adds 60, 150 in total.",
      "OPT before you graduate. No unemployment counter. At the same degree level, it is taken off your 12 months of OPT.",
      "Curricular practical training. Your DSO authorizes it on your I-20 before you start. No unemployment counter.",
      "A pending application, or anything else you want on your timeline.",
    ]);
    expect(tiles.map((t) => within(t).getByRole("button").textContent)).toEqual([
      "Add OPT",
      "Add STEM OPT",
      "Add pre-completion OPT",
      "Add CPT",
      "Add other",
    ]);
    expect(document.body.textContent).not.toMatch(/cap-gap/i);
    expect(screen.queryByText("Coming soon")).toBeNull();
  });
});

describe("the CPT page (mockup: Authorization · with CPT)", () => {
  beforeEach(() => {
    server.periods = MOCKUP_CPTS;
  });

  it("'Full-time CPT so far': 131 days, the bar, the months, the rule, part-time and not-included lines", async () => {
    renderPage();
    const card = await screen.findByRole("region", { name: "Full-time CPT so far" });
    expect(within(card).getByText("131").className).toContain("auth-big-number");
    expect(card.textContent).toContain("days of full-time CPT");
    expect(within(card).getByText("estimate, confirm with your DSO")).toBeTruthy();
    expect(within(card).getByRole("img", { name: "131 of 365 days of full-time CPT" })).toBeTruthy();
    expect(within(card).getByText("About 4.3 months.")).toBeTruthy();
    expect(within(card).getByText("One year or more of full-time CPT ends your eligibility for OPT at the same degree level. Ask your DSO.")).toBeTruthy();
    expect(within(card).getByText("Part-time CPT is not added here. Ask your DSO if part-time CPT affects your OPT.")).toBeTruthy();
    expect(within(card).getByText("1 CPT period without full-time or part-time is not included.")).toBeTruthy();
    expect(within(card).queryByText(/Getting close|One year reached/)).toBeNull();
  });

  it("'Where things stand': on CPT now, no counter, the program end date", async () => {
    renderPage();
    const card = await screen.findByRole("region", { name: "Where things stand" });
    const row = (label: string) => within(card).getByText(label).closest("div")!.querySelector("dd")!.textContent;
    expect(row("Right now")).toBe("On CPT: Acme Co, full-time");
    expect(row("Unemployment counter")).toBe("None for CPT");
    expect(row("Program ends")).toBe("May 8, 2026");
  });

  // Fix round 1: the user's example, once the program end date has passed.
  it("'Program ended' after the program end date; 'Program ends' on the day itself", async () => {
    vi.setSystemTime(new Date(2026, 4, 9, 10, 0)); // May 9, 2026
    renderPage();
    const card = await screen.findByRole("region", { name: "Where things stand" });
    expect(within(card).getByText("Program ended")).toBeTruthy();
    expect(within(card).queryByText("Program ends")).toBeNull();
    cleanup();
    vi.setSystemTime(new Date(2026, 4, 8, 10, 0)); // May 8, 2026
    renderPage();
    expect(within(await screen.findByRole("region", { name: "Where things stand" })).getByText("Program ends")).toBeTruthy();
  });

  it("the active CPT (left) and the most recent ended one (right) are full size; the others are in 'Other periods'", async () => {
    renderPage();
    const cards = await screen.findAllByRole("article");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["CPT, Jan 12 – Apr 30, 2026", "CPT, Sep 2 – Dec 12, 2025"]);
    const card = cards[0]!;
    expect(within(card).getByText("Acme Co", { selector: "strong" })).toBeTruthy();
    expect(card.textContent).toContain("Jan 12 – Apr 30, 2026 · Full-time");
    expect(within(card).getByText("Active")).toBeTruthy();
    expect(card.textContent).toContain("49 days of full-time CPT in this period");
    expect(card.textContent).not.toContain("CPT has no unemployment counter"); // copy audit

    const others = screen.getByRole("region", { name: "Other periods" });
    const toggle = within(others).getByRole("button", { name: /CPT/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("true"); // the first group is open
    expect(toggle.textContent).toContain("2 periods");
    expect(toggle.textContent).toContain("82 days of full-time"); // Northwind only; the old row is unset
    const rows = within(others).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".auth-row-name")?.textContent)).toEqual(["Northwind Labs", "Employer not added"]);
    expect(rows[1]!.textContent).toContain("Full-time or part-time: not set");
    fireEvent.click(within(rows[1]!).getByRole("button", { name: /^Edit/ }));
    expect(screen.getByRole("dialog", { name: "Edit period" })).toBeTruthy();
  });

  it("no unemployment number, bar or 'left' anywhere on CPT cards", async () => {
    renderPage();
    for (const card of await screen.findAllByRole("article")) {
      expect(card.textContent).not.toMatch(/left|of 90|of 150|Days without a job/);
      expect(card.querySelector(".auth-meter")).toBeNull();
    }
  });

  it("the timeline has a CPT row: full-time, part-time, and not set or not started", async () => {
    renderPage();
    const timeline = await screen.findByRole("region", { name: "Timeline" });
    expect(timeline.textContent).toContain("Full-time CPT");
    expect(timeline.textContent).toContain("Part-time CPT");
    expect(timeline.textContent).toContain("Not set or not started");
    const facts = [...timeline.querySelectorAll(".visually-hidden li")].map((li) => li.textContent);
    expect(facts).toEqual(
      expect.arrayContaining([
        "CPT: Jun 2 – Aug 22, 2025, full-time CPT",
        "CPT: Sep 2 – Dec 12, 2025, part-time CPT",
        "CPT: Mar 3 – Mar 28, 2025, not set or not started",
        "CPT: Jan 12 – Mar 1, 2026, full-time CPT",
        "CPT: Mar 2 – Apr 30, 2026, not set or not started",
      ]),
    );
  });
});

describe("the full-time CPT lines: 273, 274, 364, 365 days", () => {
  // Full-time CPT ending today (Mar 1, 2026), starting N - 1 days earlier.
  const ending = (start: string) => [period("cpt-x", "cpt", start, "2026-03-01", { employer: "Acme Co", workSchedule: "full_time" })];

  it.each([
    ["2025-06-02", 273, null],
    ["2025-06-01", 274, "Getting close"],
    ["2025-03-03", 364, "Getting close"],
    ["2025-03-02", 365, "One year reached"],
  ])("from %s: %i days, %s", async (start, days, tag) => {
    server.periods = ending(start);
    renderPage();
    const card = await screen.findByRole("region", { name: "Full-time CPT so far" });
    expect(within(card).getByText(String(days))).toBeTruthy();
    expect(within(card).queryByText("Getting close")?.textContent ?? within(card).queryByText("One year reached")?.textContent ?? null).toBe(tag);
    const REACHED = "Your entries show a year or more of full-time CPT. If it was at the same degree level as your OPT, talk to your DSO.";
    expect(within(card).queryByText(REACHED) !== null).toBe(days >= 365);
  });
});

describe("the pre-completion page (mockup: Authorization · with pre-completion OPT)", () => {
  beforeEach(() => {
    server.periods = [preOpt];
  });

  it("'About 2.7 of 12 months', the EAD tag, the bar and the months left; where things stand", async () => {
    renderPage();
    const card = await screen.findByRole("region", { name: "Pre-completion OPT" });
    expect(within(card).getByText("About 2.7 of 12 months")).toBeTruthy();
    expect(within(card).getByText("estimate, your EAD card decides")).toBeTruthy();
    expect(within(card).getByRole("img", { name: "About 2.7 of 12 months of OPT used" })).toBeTruthy();
    expect(card.textContent).toContain(
      "About 9.3 months of OPT are left at the same degree level. Part-time counts as half. Your EAD card shows your real end date.",
    );
    const stand = screen.getByRole("region", { name: "Where things stand" });
    const row = (label: string) => within(stand).getByText(label).closest("div")!.querySelector("dd")!.textContent;
    expect(row("Right now")).toBe("No active period");
    expect(row("Unemployment counter")).toBe("None for pre-completion OPT");
    expect(row("Program ends")).toBe("May 8, 2026");
  });

  it("the period card (the one that ended most recently) and the timeline row", async () => {
    renderPage();
    const card = await screen.findByRole("article", { name: "Pre-completion OPT, Jun 2 – Aug 22, 2025" });
    expect(within(card).getByText("Ended")).toBeTruthy();
    expect(card.textContent).toContain("Jun 2 – Aug 22, 2025 · Full-time");
    expect(card.textContent).toContain("About 2.7 months of your 12");
    expect(card.querySelector(".auth-meter")).toBeNull();
    const facts = [...screen.getByRole("region", { name: "Timeline" }).querySelectorAll(".visually-hidden li")].map((li) => li.textContent);
    expect(facts).toContain("Pre-completion OPT: Jun 2 – Aug 22, 2025, pre-completion OPT");
  });
});

describe("soft notes (never blocking)", () => {
  it("CPT or pre-completion OPT ending after the program end date; CPT overlapping OPT", async () => {
    const late = period("cpt-late", "cpt", "2026-04-01", "2026-06-30", { employer: "Late Co", workSchedule: "part_time" });
    const latePre = period("pre-late", "pre_completion_opt", "2026-02-01", "2026-06-01", { workSchedule: "part_time" });
    const opt = period("opt-1", "opt", "2026-06-15", "2027-06-14");
    server.periods = [late, latePre, opt];
    renderPage();
    const cptCard = await screen.findByRole("article", { name: "CPT, Apr 1 – Jun 30, 2026" });
    expect(within(cptCard).getByText("CPT happens before your program end date (May 8, 2026). Check the dates on your I-20.")).toBeTruthy();
    expect(
      within(cptCard).getByText("This CPT overlaps your OPT period (Jun 15, 2026 to Jun 14, 2027). CPT happens before your program end date. Check the dates on your I-20."),
    ).toBeTruthy();
    const preCard = screen.getByRole("article", { name: "Pre-completion OPT, Feb 1 – Jun 1, 2026" });
    expect(within(preCard).getByText("Pre-completion OPT happens before your program end date (May 8, 2026). Check the dates on your EAD card.")).toBeTruthy();
  });
});

describe("several types at once (not mocked up)", () => {
  it("the unemployment-days card first, then the CPT total and pre-completion cards; one 'Where things stand'", async () => {
    const opt = period("opt-1", "opt", "2026-02-01", "2027-01-31");
    server.periods = [opt, acme, northwind, preOpt];
    renderPage();
    await screen.findByRole("region", { name: "Unemployment days" });
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf("Unemployment days")).toBeLessThan(headings.indexOf("Full-time CPT so far"));
    expect(headings.indexOf("Full-time CPT so far")).toBeLessThan(headings.indexOf("Pre-completion OPT"));
    expect(headings.filter((h) => h === "Where things stand")).toHaveLength(1);
  });
});

describe("jobs saved on CPT or Other before stage 3 stay visible and removable", () => {
  it("are listed in the period's Edit dialog, not counted, and each job's Edit can delete it", async () => {
    const oldJob: EmploymentRecord = {
      id: "job-old",
      employer: "Old Co",
      jobTitle: null,
      startDate: "2025-06-02",
      endDate: "2025-08-22",
      hoursPerWeek: 30,
      paid: true,
      relatedToField: true,
      createdAt: "2025-06-01T00:00:00.000Z",
      updatedAt: "2025-06-01T00:00:00.000Z",
    };
    server.periods = [
      period("cpt-j", "cpt", "2025-06-02", "2025-08-22", { employer: "Northwind Labs", workSchedule: "full_time", jobs: [oldJob] }),
      period("other-j", "other", "2024-01-01", "2024-03-31", { jobs: [{ ...oldJob, id: "job-old-2", employer: "Older Co" }] }),
    ];
    renderPage();
    // The CPT is full size (it ended most recently); Other is in "Other periods".
    const cptCard = await screen.findByRole("article", { name: "CPT, Jun 2 – Aug 22, 2025" });
    expect(cptCard.textContent).not.toContain("Old Co");
    // Two periods: both full size (decided 2026-12-22); the Other one has its own card.
    const otherRow = screen.getByRole("article", { name: "Other, Jan 1 – Mar 31, 2024" });
    for (const [openEdit, employer] of [
      [() => fireEvent.click(within(cptCard).getByRole("button", { name: /^Edit/ })), "Old Co"],
      [() => fireEvent.click(within(otherRow).getByRole("button", { name: /^Edit/ })), "Older Co"],
    ] as const) {
      openEdit();
      const edit = screen.getByRole("dialog", { name: "Edit period" });
      expect(within(edit).getByText(employer, { selector: "strong" })).toBeTruthy();
      expect(within(edit).getByText("Not counted.")).toBeTruthy();
      fireEvent.click(within(edit).getByRole("button", { name: `Edit ${employer}` }));
      const job = screen.getByRole("dialog", { name: "Edit job" });
      expect(within(job).getByRole("button", { name: "Delete job" })).toBeTruthy();
      fireEvent.click(within(job).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });
});

describe("edit dialog", () => {
  it("shows the type as text; an old CPT row saves a note without sending the missing fields", async () => {
    server.periods = [oldCpt];
    renderPage();
    const card = await screen.findByRole("article", { name: "CPT, Mar 3 – Mar 28, 2025" });
    fireEvent.click(within(card).getByRole("button", { name: /^Edit/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit period" });
    expect(within(dialog).getByText("To change the type, delete this period and add a new one.")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Change type" })).toBeNull();
    fireEvent.change(field(dialog, "Note"), { target: { value: "From my I-20" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.updatePeriod).toHaveBeenCalled());
    const [, input] = mocked.updatePeriod.mock.calls[0]!;
    expect(input).toEqual({ startDate: "2025-03-03", endDate: "2025-03-28", note: "From my I-20" });
  });
});

describe("rules dialog: the stage 3 rows", () => {
  it("lists each with its status note", async () => {
    server.periods = MOCKUP_CPTS;
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog", { name: "What counts toward unemployment days" });
    const row = (text: string) => within(dialog).getByText(text).closest("li")!;
    expect(row("One year or more of full-time CPT ends your eligibility for OPT at the same degree level.").textContent).not.toMatch(/confirmed|choice/i);
    expect(row("Ask your DSO if part-time CPT affects your OPT.").textContent).toContain(
      "Not confirmed by an official source. Ask your DSO.",
    );
    expect(row("Dogear counts a year of full-time CPT as 365 days, and says “Getting close” from 274 days.").textContent).toContain(
      "Dogear's own choice, to stay on the safe side.",
    );
    for (const text of [
      "Your DSO must authorize CPT before you start. You cannot start before the CPT start date on your I-20.",
      "CPT shows on your I-20 with the employer, the dates, and whether it is full-time or part-time.",
      "Full-time CPT is more than 20 hours a week. Part-time is 20 hours or less.",
      "At the same degree level, pre-completion OPT is taken off your 12 months of OPT. Your EAD card shows your real end date.",
      "Part-time pre-completion OPT counts as half: a year of part-time uses 6 months.",
      "Pre-completion OPT can be at most 20 hours a week while school is in session.",
      "OPT periods cannot overlap, including pre-completion OPT.",
    ]) {
      expect(row(text).querySelector("a"), text).not.toBeNull();
    }
  });
});

describe("'Full-time CPT so far' only when there is full-time CPT (or a row that may be)", () => {
  it("part-time CPT only: no total card; 'Where things stand' still shows", async () => {
    server.periods = [globex];
    renderPage();
    expect(await screen.findByRole("region", { name: "Where things stand" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Full-time CPT so far" })).toBeNull();
  });

  it("an old row with no schedule keeps the card, so its 'not included' line shows", async () => {
    server.periods = [globex, oldCpt];
    renderPage();
    const card = await screen.findByRole("region", { name: "Full-time CPT so far" });
    expect(within(card).getByText("1 CPT period without full-time or part-time is not included.")).toBeTruthy();
  });
});

describe("Part A: months of OPT left after pre-completion OPT (docs/mockups/Add OPT · months left after pre-completion OPT)", () => {
  // Jun 1, 2025 to Mar 31, 2026: 304 full-time days, about 10 months; 61 days left.
  const tenMonths = period("pre-10", "pre_completion_opt", "2025-06-01", "2026-03-31", { workSchedule: "full_time" });
  const fullOpt = period("opt-12", "opt", "2027-02-01", "2028-01-31");
  const HINT = "You had pre-completion OPT (about 10 months). If it was at the same degree level, you have about 2 months of OPT left. Check your EAD card.";
  const ALL_USED =
    "Your pre-completion OPT used all 12 of your 12 months, so at the same degree level no OPT months are left. Check your EAD card.";
  const TOO_LONG =
    "This OPT is longer than the 2 months you may have left. If your pre-completion OPT was at a different degree level, or your end date is for cap-gap, keep your dates. Check your EAD card.";

  it("1. the suggested end uses the months left, with the hint and the mockup's help", async () => {
    server.periods = [tenMonths];
    renderPage();
    const dialog = await pick("OPT");
    expect(within(dialog).getByText(HINT)).toBeTruthy();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-02-01" } });
    expect(field(dialog, "End date").value).toBe("2027-04-02"); // Feb 1 + 61 days - 1
    expect(helpOf(dialog, "End date")).toBe("Check your EAD card. It can be shorter."); // copy sweep
    expect(within(dialog).queryByText(TOO_LONG)).toBeNull();
  });

  it("2. a longer typed end date: the warning, the typed date kept, saving not blocked", async () => {
    server.periods = [tenMonths];
    renderPage();
    const dialog = await pick("OPT");
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-02-01" } });
    fireEvent.change(field(dialog, "End date"), { target: { value: "2028-01-31" } });
    expect(field(dialog, "End date").value).toBe("2028-01-31");
    expect(helpOf(dialog, "End date")).toBe("Check your EAD card. It can be shorter.");
    expect(within(dialog).getByText(TOO_LONG)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ type: "opt", endDate: "2028-01-31" })));
  });

  it("0 months left: no end date suggested, and the warning", async () => {
    server.periods = [period("pre-12", "pre_completion_opt", "2025-06-01", "2026-05-31", { workSchedule: "full_time" })];
    renderPage();
    const dialog = await pick("OPT");
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-02-01" } });
    expect(field(dialog, "End date").value).toBe("");
    expect(within(dialog).getByText(ALL_USED)).toBeTruthy();
    expect(within(dialog).queryByText(/you may have left|months of OPT left/)).toBeNull(); // one message, not the template
    // A typed date is never changed, and saving still works.
    fireEvent.change(field(dialog, "End date"), { target: { value: "2027-07-31" } });
    expect(field(dialog, "End date").value).toBe("2027-07-31");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ endDate: "2027-07-31" })));
  });

  it("0 months left: the OPT card says the same", async () => {
    server.periods = [period("pre-12", "pre_completion_opt", "2025-06-01", "2026-05-31", { workSchedule: "full_time" }), fullOpt];
    renderPage();
    const card = await screen.findByRole("article", { name: "OPT, Feb 1, 2027 – Jan 31, 2028" });
    expect(within(card).getByText(ALL_USED)).toBeTruthy();
    expect(within(card).queryByText(/This OPT is/)).toBeNull();
  });

  it("part-time counts as half: a year of part-time leaves about 6 months", async () => {
    server.periods = [period("pre-pt", "pre_completion_opt", "2025-09-01", "2026-08-31", { workSchedule: "part_time" })];
    renderPage();
    const dialog = await pick("OPT");
    expect(within(dialog).getByText(/You had pre-completion OPT \(about 6 months\)\. If it was at the same degree level, you have about 6 months of OPT left\./)).toBeTruthy();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-02-01" } });
    expect(field(dialog, "End date").value).toBe("2027-08-01"); // 182 days
  });

  it("no pre-completion OPT: no hint, the usual 12-month suggestion", async () => {
    server.periods = [acme];
    renderPage();
    const dialog = await pick("OPT");
    expect(within(dialog).queryByText(/You had pre-completion OPT/)).toBeNull();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-02-01" } });
    expect(field(dialog, "End date").value).toBe("2028-01-31");
  });

  const CARD_NOTE =
    "This OPT is 12 months. Your pre-completion OPT used about 10 of your 12, so about 2 months are left at the same degree level. Check your EAD card.";

  it.each([
    ["OPT added first", [fullOpt, tenMonths]],
    ["pre-completion added first", [tenMonths, fullOpt]],
  ])("the OPT card warns, %s", async (_label, periods) => {
    server.periods = periods;
    renderPage();
    const card = await screen.findByRole("article", { name: "OPT, Feb 1, 2027 – Jan 31, 2028" });
    expect(within(card).getByText(CARD_NOTE)).toBeTruthy();
  });

  it("no card warning for an OPT that fits, without pre-completion, or on STEM OPT", async () => {
    server.periods = [period("opt-short", "opt", "2027-02-01", "2027-04-02"), tenMonths, period("stem", "stem_opt", "2027-04-03", "2029-04-02")];
    renderPage();
    await screen.findByRole("article", { name: "OPT, Feb 1 – Apr 2, 2027" });
    expect(screen.queryByText(/Your pre-completion OPT used about/)).toBeNull();
  });
});

describe("audit: clearing a CPT's employer or end date in Edit is refused, never silently ignored", () => {
  it.each([
    ["Employer", "Enter the employer."],
    ["End date", "Enter the end date."],
  ])("clearing %s shows '%s' and sends nothing", async (label, message) => {
    server.periods = [acme];
    renderPage();
    const card = await screen.findByRole("article", { name: "CPT, Jan 12 – Apr 30, 2026" });
    fireEvent.click(within(card).getByRole("button", { name: /^Edit/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit period" });
    fireEvent.change(field(dialog, label), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    expect(await within(dialog).findByText(message)).toBeTruthy();
    expect(mocked.updatePeriod).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Edit period" })).toBeTruthy();
  });
});

describe("audit: the OPT form's limit help once a STEM period exists", () => {
  it("never says 'once you add STEM OPT' when STEM OPT is already there", async () => {
    server.periods = [period("stem", "stem_opt", "2027-02-01", "2029-01-31")];
    renderPage();
    const dialog = await pick("OPT");
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-02-01" } });
    expect(helpOf(dialog, "Unemployment limit")).toBeUndefined();
  });
});

describe("audit: keyboard focus after step 1", () => {
  it("Continue puts focus on the form's first field, not the page", async () => {
    server.periods = [acme];
    renderPage();
    const dialog = await pick("CPT");
    await waitFor(() => expect(document.activeElement).toBe(field(dialog, "Employer")));
  });
});

describe("2. the Add OPT dialog counts only pre-completion periods that end before the OPT starts", () => {
  it("a pre-completion period after the typed start: no months-left hint, and the usual 12-month end", async () => {
    server.periods = [period("pre-late", "pre_completion_opt", "2027-06-01", "2027-08-31", { workSchedule: "full_time" })];
    renderPage();
    const dialog = await pick("OPT");
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-03-01" } });
    expect(within(dialog).queryByText(/You had pre-completion OPT/)).toBeNull();
    expect(field(dialog, "End date").value).toBe("2027-02-28");
  });
});

const describedText = (el: Element) =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? `(missing #${id})`)
    .join(" | ");
