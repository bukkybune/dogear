// @vitest-environment happy-dom
// The setup survey's CPT / pre-completion OPT step (docs/mockups/Setup · still a
// student, CPT and pre-completion step), for students and both graduate
// paths, and the recounted "Step N of M" labels. Today is Mar 1, 2026.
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
  within(dialog).getByText(label, { selector: ".field-label, .field-label *" }).closest("label")!.querySelector("input, select, textarea")! as HTMLInputElement;
const dialog = () => screen.getByRole("dialog");
const eyebrow = () => dialog().querySelector(".dialog-eyebrow")?.textContent;
const heading = () => within(dialog()).getByRole("heading", { level: 2 }).textContent;
const tick = (name: string) => within(dialog()).getByRole("checkbox", { name }) as HTMLInputElement;
const click = (name: string) => fireEvent.click(within(dialog()).getByRole("button", { name }));

beforeEach(() => {
  server = { enabled: true, setup: null, periods: [] };
  mocked.saveSetup.mockImplementation(async (input: Record<string, unknown>) => ({
    situation: input.situation ?? null,
    programEndDate: input.programEndDate ?? null,
    requestedStartDate: input.requestedStartDate ?? null,
    skippedAt: null,
    updatedAt: "2026-03-01T00:00:00.000Z",
  }));
});

async function toStepTwo(answer: string) {
  renderPage();
  await screen.findByRole("dialog");
  fireEvent.click(within(dialog()).getByLabelText(answer));
  click("Next");
}

describe("Step N of M, recounted for every path", () => {
  it.each([
    ["I'm still a student", "Step 1 of 3", "Step 2 of 3 · Still a student"],
    ["I've graduated and haven't applied for OPT", "Step 1 of 3", "Step 2 of 3 · Graduated, not applied yet"],
    ["I've applied and I'm waiting for my EAD", "Step 1 of 3", "Step 2 of 3 · Applied, waiting for my EAD"],
    ["I have my EAD card", "Step 1 of 2", "Step 2 of 2 · I have my EAD card"],
    ["I'm on STEM OPT", "Step 1 of 2", "Step 2 of 2 · I'm on STEM OPT"],
    ["I'm not sure", "Step 1 of 2", "Step 2 of 2 · Not sure"],
  ])("%s: %s, then %s", async (answer, first, second) => {
    renderPage();
    await screen.findByRole("dialog");
    fireEvent.click(within(dialog()).getByLabelText(answer));
    expect(eyebrow()).toBe(first);
    click("Next");
    expect(eyebrow()).toBe(second);
  });
});

describe("the student path (the mockup's four dialogs)", () => {
  it("1. the program end date, with the I-20 help, the tick box and Next", async () => {
    await toStepTwo("I'm still a student");
    expect(heading()).toBe("Your program end date");
    expect(field(dialog(), "Program end date").closest("label")!.querySelector(".field-help")!.textContent).toBe("Use the end date on your I-20.");
    expect(tick("I don't know yet").closest("label")!.className).toContain("setup-tick");
    expect(within(dialog()).getByRole("button", { name: "Next" })).toBeTruthy();
    expect(within(dialog()).queryByText(/If you have CPT or pre-completion OPT/)).toBeNull(); // the new step replaces the line
  });

  it("2. 'CPT or pre-completion OPT?': three ticks; Neither clears the others and the others clear Neither", async () => {
    await toStepTwo("I'm still a student");
    fireEvent.click(tick("I don't know yet"));
    click("Next");
    expect(eyebrow()).toBe("Step 3 of 3 · Still a student");
    expect(heading()).toBe("CPT or pre-completion OPT?");
    expect(within(dialog()).getByText("Both happen while you study. Neither has an unemployment counter. Tick what you have, and add the details next.")).toBeTruthy();
    expect((within(dialog()).getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(tick("I have CPT"));
    fireEvent.click(tick("I have pre-completion OPT"));
    expect([tick("I have CPT").checked, tick("I have pre-completion OPT").checked]).toEqual([true, true]);
    fireEvent.click(tick("Neither, or I'll add it later"));
    expect([tick("I have CPT").checked, tick("I have pre-completion OPT").checked, tick("Neither, or I'll add it later").checked]).toEqual([false, false, true]);
    fireEvent.click(tick("I have CPT"));
    expect([tick("I have CPT").checked, tick("Neither, or I'll add it later").checked]).toEqual([true, false]);
    expect(tick("I have CPT").closest("label")!.className).toContain("setup-tick-row");
  });

  it("3 + 4. each ticked box opens its form once; then 'Added so far'; the answer is saved last", async () => {
    await toStepTwo("I'm still a student");
    fireEvent.change(field(dialog(), "Program end date"), { target: { value: "2026-05-08" } });
    click("Next");
    fireEvent.click(tick("I have CPT"));
    fireEvent.click(tick("I have pre-completion OPT"));
    click("Next");

    expect(eyebrow()).toBe("Step 3 of 3 · CPT");
    expect(heading()).toBe("Your CPT");
    expect(field(dialog(), "Employer").getAttribute("placeholder")).toBe("Company");
    expect(within(dialog()).getByText("Use the dates on your I-20.")).toBeTruthy();
    fireEvent.change(field(dialog(), "Employer"), { target: { value: "microsoft" } });
    fireEvent.change(field(dialog(), "Start date"), { target: { value: "2025-05-18" } });
    fireEvent.change(field(dialog(), "End date"), { target: { value: "2025-08-07" } });
    fireEvent.click(within(dialog()).getByRole("radio", { name: "Full-time" }));
    click("Save CPT");
    await waitFor(() =>
      expect(mocked.createPeriod).toHaveBeenCalledWith({
        type: "cpt",
        startDate: "2025-05-18",
        endDate: "2025-08-07",
        note: null,
        employer: "microsoft",
        workSchedule: "full_time",
      }),
    );

    expect(await within(dialog()).findByText("Your pre-completion OPT")).toBeTruthy();
    expect(eyebrow()).toBe("Step 3 of 3 · Pre-completion OPT");
    fireEvent.change(field(dialog(), "Start date"), { target: { value: "2024-06-01" } });
    fireEvent.change(field(dialog(), "End date"), { target: { value: "2024-08-31" } });
    fireEvent.click(within(dialog()).getByRole("radio", { name: "Full-time" }));
    click("Save pre-completion OPT");
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledTimes(2));

    expect(await within(dialog()).findByText("Added so far")).toBeTruthy();
    expect(eyebrow()).toBe("Step 3 of 3 · Still a student");
    const list = within(dialog()).getAllByRole("listitem").map((li) => li.textContent);
    expect(list).toEqual(["CPT · microsoftMay 18 – Aug 7, 2025 · Full-time", "Pre-completion OPTJun 1 – Aug 31, 2024 · Full-time"]);
    expect(within(dialog()).getByText("You can add more from the Authorization page.")).toBeTruthy();
    expect(within(dialog()).getByRole("button", { name: "+ Add another CPT" })).toBeTruthy();
    const actions = within(dialog()).getByRole("button", { name: "Save and see my timeline" }).parentElement!;
    expect(actions.className).toContain("setup-actions-split");
    expect(actions.firstElementChild!.textContent).toBe("Back");
    expect(mocked.saveSetup).not.toHaveBeenCalled();
    click("Save and see my timeline");
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "student", programEndDate: "2026-05-08" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("the CPT form uses the Add period rules: nothing sent until the fields are right", async () => {
    await toStepTwo("I'm still a student");
    fireEvent.click(tick("I don't know yet"));
    click("Next");
    fireEvent.click(tick("I have CPT"));
    click("Next");
    fireEvent.change(field(dialog(), "Start date"), { target: { value: "2025-05-18" } });
    click("Save CPT");
    expect(await within(dialog()).findByText("Enter the employer.")).toBeTruthy();
    expect(within(dialog()).getByText("Enter the end date.")).toBeTruthy();
    expect(within(dialog()).getByText("Choose full-time or part-time.")).toBeTruthy();
    expect(mocked.createPeriod).not.toHaveBeenCalled();
    click("Back");
    expect(heading()).toBe("CPT or pre-completion OPT?");
    expect(tick("I have CPT").checked).toBe(true);
  });

  it("Neither saves the answer and nothing else", async () => {
    await toStepTwo("I'm still a student");
    fireEvent.click(tick("I don't know yet"));
    click("Next");
    fireEvent.click(tick("Neither, or I'll add it later"));
    click("Next");
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "student", programEndDate: null }));
    expect(mocked.createPeriod).not.toHaveBeenCalled();
  });
});

describe("graduates get the same step", () => {
  it("graduated, not applied: Next leads to 'CPT or pre-completion OPT?' (Step 3 of 3)", async () => {
    await toStepTwo("I've graduated and haven't applied for OPT");
    fireEvent.change(field(dialog(), "Program end date"), { target: { value: "2026-01-15" } });
    click("Next");
    expect(eyebrow()).toBe("Step 3 of 3 · Graduated, not applied yet");
    expect(heading()).toBe("CPT or pre-completion OPT?");
    fireEvent.click(tick("Neither, or I'll add it later"));
    click("Next");
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "graduated_not_applied", programEndDate: "2026-01-15" }));
  });

  it("applied, waiting: the same, saving both dates at the end", async () => {
    await toStepTwo("I've applied and I'm waiting for my EAD");
    fireEvent.change(field(dialog(), "Program end date"), { target: { value: "2026-01-15" } });
    fireEvent.click(tick("I don't know it yet"));
    click("Next");
    expect(eyebrow()).toBe("Step 3 of 3 · Applied, waiting for my EAD");
    fireEvent.click(tick("Neither, or I'll add it later"));
    click("Next");
    await waitFor(() =>
      expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "applied_waiting", programEndDate: "2026-01-15", requestedStartDate: null }),
    );
  });
});

describe("the tick style on every survey checkbox", () => {
  it("STEM's 'I don't know, ask my DSO' uses it too", async () => {
    await toStepTwo("I'm on STEM OPT");
    for (const box of within(dialog()).getAllByRole("checkbox")) expect(box.closest("label")!.className).toContain("setup-tick");
  });
});

describe("soft notes on the survey's forms, only when they apply (never a permanent DSO note)", () => {
  async function toCptForm(programEnd: string) {
    await toStepTwo("I'm still a student");
    fireEvent.change(field(dialog(), "Program end date"), { target: { value: programEnd } });
    click("Next");
    fireEvent.click(tick("I have CPT"));
    fireEvent.click(tick("I have pre-completion OPT"));
    click("Next");
  }
  const CPT_LATE = "CPT happens before your program end date (May 8, 2026). Check the dates on your I-20.";

  it("CPT ending after the program end date: the note; ending before: none; no DSO note", async () => {
    await toCptForm("2026-05-08");
    expect(within(dialog()).queryByText(/Your DSO must authorize CPT/)).toBeNull();
    fireEvent.change(field(dialog(), "Start date"), { target: { value: "2026-03-02" } });
    fireEvent.change(field(dialog(), "End date"), { target: { value: "2026-05-01" } });
    expect(within(dialog()).queryByText(CPT_LATE)).toBeNull();
    fireEvent.change(field(dialog(), "End date"), { target: { value: "2026-06-30" } });
    expect(within(dialog()).getByText(CPT_LATE)).toBeTruthy();
  });

  it("pre-completion OPT ending after the program end date: its note", async () => {
    await toCptForm("2026-05-08");
    // Skip the CPT form by going back and ticking only pre-completion.
    click("Back");
    fireEvent.click(tick("I have CPT"));
    click("Next");
    fireEvent.change(field(dialog(), "Start date"), { target: { value: "2026-03-02" } });
    fireEvent.change(field(dialog(), "End date"), { target: { value: "2026-06-30" } });
    expect(within(dialog()).getByText("Pre-completion OPT happens before your program end date (May 8, 2026). Check the dates on your EAD card.")).toBeTruthy();
  });
});

describe("survey edge cases (scenario matrix)", () => {
  it("Back after typing in the CPT form keeps what was typed", async () => {
    await toStepTwo("I'm still a student");
    fireEvent.click(tick("I don't know yet"));
    click("Next");
    fireEvent.click(tick("I have CPT"));
    click("Next");
    fireEvent.change(field(dialog(), "Employer"), { target: { value: "microsoft" } });
    fireEvent.change(field(dialog(), "Start date"), { target: { value: "2025-05-18" } });
    click("Back");
    click("Next");
    expect(field(dialog(), "Employer").value).toBe("microsoft");
    expect(field(dialog(), "Start date").value).toBe("2025-05-18");
  });

  it("closed halfway after a CPT was saved: the CPT stays; the survey is recorded as skipped (today's behavior, see the report)", async () => {
    await toStepTwo("I'm still a student");
    fireEvent.click(tick("I don't know yet"));
    click("Next");
    fireEvent.click(tick("I have CPT"));
    fireEvent.click(tick("I have pre-completion OPT"));
    click("Next");
    fireEvent.change(field(dialog(), "Employer"), { target: { value: "microsoft" } });
    fireEvent.change(field(dialog(), "Start date"), { target: { value: "2025-05-18" } });
    fireEvent.change(field(dialog(), "End date"), { target: { value: "2025-08-07" } });
    fireEvent.click(within(dialog()).getByRole("radio", { name: "Full-time" }));
    click("Save CPT");
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledTimes(1));
    expect(await within(dialog()).findByText("Your pre-completion OPT")).toBeTruthy();
    // Close with ×.
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ skipped: true }));
    expect(mocked.saveSetup).not.toHaveBeenCalledWith(expect.objectContaining({ situation: "student" }));
  });
});

describe("5. closing the survey saves none of its answers (only a skip)", () => {
  it("closed on step 3's question: no answer saved, only the skip", async () => {
    await toStepTwo("I'm still a student");
    fireEvent.change(field(dialog(), "Program end date"), { target: { value: "2026-05-08" } });
    click("Next");
    fireEvent.click(tick("I have CPT"));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalled());
    expect(mocked.saveSetup.mock.calls).toEqual([[{ skipped: true }]]);
    expect(mocked.createPeriod).not.toHaveBeenCalled();
  });

  it("closed inside step 3's CPT form with nothing saved: only the skip", async () => {
    await toStepTwo("I've graduated and haven't applied for OPT");
    fireEvent.change(field(dialog(), "Program end date"), { target: { value: "2026-01-15" } });
    click("Next");
    fireEvent.click(tick("I have CPT"));
    click("Next");
    fireEvent.change(field(dialog(), "Employer"), { target: { value: "microsoft" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalled());
    expect(mocked.saveSetup.mock.calls).toEqual([[{ skipped: true }]]);
    expect(mocked.createPeriod).not.toHaveBeenCalled();
  });
});

describe("6. 'Applied, waiting': soft notes on the requested start date (SEVP's rule)", () => {
  const BEFORE =
    "This start date is before your program end date (Dec 1, 2026). SEVP says a post-completion OPT start date must be on or after the program end date. Confirm with your DSO.";
  const LATE =
    "This start date is more than 60 days after your program end date (Dec 1, 2026). SEVP says it cannot be more than 60 days after the program end date. Confirm with your DSO.";

  it("before the end, on the end, day 60, day 61; never blocking", async () => {
    await toStepTwo("I've applied and I'm waiting for my EAD");
    fireEvent.change(field(dialog(), "Program end date"), { target: { value: "2026-12-01" } });
    const start = () => field(dialog(), "Start date you requested");
    fireEvent.change(start(), { target: { value: "2026-11-30" } });
    expect(within(dialog()).getByText(BEFORE)).toBeTruthy();
    fireEvent.change(start(), { target: { value: "2026-12-01" } });
    expect(within(dialog()).queryByText(BEFORE)).toBeNull();
    fireEvent.change(start(), { target: { value: "2027-01-30" } });
    expect(within(dialog()).queryByText(LATE)).toBeNull();
    fireEvent.change(start(), { target: { value: "2027-01-31" } });
    expect(within(dialog()).getByText(LATE)).toBeTruthy();
    click("Next");
    expect(await within(dialog()).findByRole("heading", { name: "CPT or pre-completion OPT?" })).toBeTruthy(); // not blocked
  });
});
