// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse, AuthorizationSetup, EmploymentRecord } from "@dogear/shared";

// Fake API: the test decides what the server "returns". ApiRequestError is
// the real class, so the page tells field errors and 409s apart as it would.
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

import { api, ApiRequestError } from "../lib/api";
import { ToastProvider } from "../lib/toast";
import { AuthorizationPage, ESTIMATE_NOTE } from "./AuthorizationPage";

type Mocked = { [K in keyof typeof api]: ReturnType<typeof vi.fn> };
const mocked = api as unknown as Mocked;

// Students and both graduate paths: Next on step 2, then "Neither" on step 3
// (docs/mockups/Setup · still a student, CPT and pre-completion step).
async function nextThenNeither() {
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: "Neither, or I'll add it later" }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
}

const globex: EmploymentRecord = {
  id: "job-1",
  employer: "Globex",
  jobTitle: "Software engineer",
  startDate: "2026-11-17",
  endDate: null,
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};
const mockupOpt: AuthorizationPeriodWithJobs = {
  id: "period-1",
  type: "opt",
  startDate: "2026-10-01",
  endDate: "2027-09-30",
  note: null,
  priorUnemploymentDays: null,
  employer: null,
  workSchedule: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  jobs: [globex],
};

// Most tests start where a user lands after skipping the setup questions.
const SKIPPED: AuthorizationSetup = {
  situation: null,
  programEndDate: null,
  requestedStartDate: null,
  skippedAt: "2026-12-19T12:00:00.000Z",
  updatedAt: "2026-12-19T12:00:00.000Z",
};

let server: AuthorizationResponse;

beforeEach(() => {
  // Only Date is faked (timers stay real for React Query): today is Dec 20, 2026.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 20, 10, 0));
  server = { enabled: true, setup: SKIPPED, periods: [] };
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getAuthorization.mockImplementation(async () => structuredClone(server));
  mocked.updateMe.mockImplementation(async ({ authorizationEnabled }: { authorizationEnabled: boolean }) => {
    server.enabled = authorizationEnabled;
    return {};
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Like the app: one ToastProvider around every page (AppShell), so a toast
// survives moving from Authorization to the Tracker.
function renderPage(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <ToastProvider>
            <Outlet />
          </ToastProvider>
        ),
        children: [
          { path: "/authorization", element: <AuthorizationPage /> },
          { path: "/tracker", element: <h1>Tracker page</h1> },
        ],
      },
    ],
    { initialEntries: ["/authorization"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const field = (dialog: HTMLElement, label: string) =>
  within(dialog).getByText(label, { selector: ".field-label, .field-label *" }).closest(".field")!.querySelector("input, select, textarea")!;

// Option B (stage 3): "+ Add period" asks "What are you adding?" first.
function pickType(type: string) {
  const picker = screen.getByRole("dialog", { name: "What are you adding?" });
  fireEvent.click(within(picker).getByRole("radio", { name: type }));
  fireEvent.click(within(picker).getByRole("button", { name: "Continue" }));
  return screen.getByRole("dialog", { name: "Add a period" });
}


// Jobs fold inside full-size cards (closed by default): open a card's list.
function openJobs(card: HTMLElement): HTMLElement {
  const toggle = within(card).queryByRole("button", { name: /^Jobs\b/, expanded: false });
  if (toggle) fireEvent.click(toggle);
  return card;
}

describe("empty state", () => {
  it("shows the estimate note, the invitation and the five tiles", async () => {
    renderPage();
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    expect(screen.getByText(ESTIMATE_NOTE)).toBeTruthy();
    expect(screen.queryByText(/You can bring this page back/)).toBeNull(); // copy sweep
    expect(screen.getByRole("button", { name: "Answer a few questions instead" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector(".auth-type")?.textContent)).toEqual([
      "OPT",
      "STEM OPT",
      "Pre-completion OPT",
      "CPT",
      "Other",
    ]);
    expect(screen.queryByText(/cap-gap/i)).toBeNull(); // cap-gap is an OPT or STEM OPT end date, not Other
  });

  it("'This does not apply to me' hides the module, goes to the Tracker, and Undo turns it back on", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "This does not apply to me" }));
    expect(await screen.findByText("Tracker page")).toBeTruthy();
    expect(mocked.updateMe).toHaveBeenLastCalledWith({ authorizationEnabled: false });
    expect(screen.getByRole("status").textContent).toContain("Authorization hidden. You can turn it back on in Settings.");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(mocked.updateMe).toHaveBeenLastCalledWith({ authorizationEnabled: true }));
    expect(server.enabled).toBe(true);
  });
});

describe("hidden state (reached by its URL)", () => {
  it("says the data is kept and points to Settings, with no toggle or delete here", async () => {
    server = { enabled: false, setup: SKIPPED, periods: [mockupOpt] };
    renderPage();
    const hidden = (await screen.findByText("Authorization is hidden.")).closest("section")!;
    expect(hidden.textContent).toBe("Authorization is hidden.Your periods and jobs are kept. Turn it back on in Settings.");
    expect(within(hidden).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings");
    expect(within(hidden).queryByRole("button")).toBeNull();
    expect(screen.queryByText(ESTIMATE_NOTE)).toBeNull();
  });
});

describe("with the mockup's data (OPT Oct 1, 2026 to Sep 30, 2027; Globex from Nov 17), today Dec 20, 2026", () => {
  it("shows the mockup's numbers", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [mockupOpt] };
    renderPage();
    const days = (await screen.findByText("Unemployment days")).closest("section")!;
    expect(days.textContent).toContain("47 of 90 used");
    expect(days.textContent).toContain("43 left");
    expect(days.textContent).toContain("Counting every day from Oct 1, 2026, weekends included.");
    // The OPT ends 284 days from today: too early to mention STEM (an app choice).
    expect(days.textContent).not.toContain("STEM");

    const standing = screen.getByText("Where things stand").closest("section")!;
    expect(within(standing).getByText("Employed since Nov 17, 2026")).toBeTruthy();
    expect(within(standing).getByText("Not at risk")).toBeTruthy();
    expect(within(standing).getByText("Sep 30, 2027")).toBeTruthy();

    const card = openJobs(screen.getByRole("article", { name: "OPT, Oct 1, 2026 – Sep 30, 2027" }));
    expect(within(card).getByText("Active")).toBeTruthy();
    expect(within(card).getByText("Oct 1 – Nov 16, 2026")).toBeTruthy();
    expect(within(card).getByText("47 days")).toBeTruthy();
    expect(within(card).getByText("Counts as employed")).toBeTruthy();
    expect(card.textContent).toContain("Nov 17, 2026 – present · 40 hours a week · Paid · Related to my field of study");
    expect(screen.getByText(ESTIMATE_NOTE)).toBeTruthy();
  });

  it("mentions STEM's 150 total once the OPT ends within 90 days (when the STEM window opens)", async () => {
    // Ends Mar 20, 2027: 90 days after Dec 20, 2026.
    server = { enabled: true, setup: SKIPPED, periods: [{ ...mockupOpt, endDate: "2027-03-20" }] };
    renderPage();
    const days = (await screen.findByText("Unemployment days")).closest("section")!;
    expect(days.textContent).toContain("With STEM OPT the limit becomes 150 in total, which would leave 103.");
  });

  it("warns in words when the limit is at risk", async () => {
    // No job: Oct 1 to Dec 20 = 81 used, 9 left.
    server = { enabled: true, setup: SKIPPED, periods: [{ ...mockupOpt, jobs: [] }] };
    renderPage();
    const standing = (await screen.findByText("Where things stand")).closest("section")!;
    expect(within(standing).getByText("Limit at risk")).toBeTruthy();
    expect(within(standing).getByText("Not employed: the count is running")).toBeTruthy();
  });

  it("no longer offers delete all on the page (it lives in Settings)", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [mockupOpt] };
    renderPage();
    await screen.findByText("Info and resources");
    expect(screen.queryByRole("button", { name: /Delete all/ })).toBeNull();
  });
});

describe("Add a job form", () => {
  async function openJobForm() {
    server = { enabled: true, setup: SKIPPED, periods: [{ ...mockupOpt, jobs: [] }] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add job" }));
    return screen.getByRole("dialog", { name: "Add a job" });
  }

  it("starts with 'I still work here' unticked and 'Related to my field of study' ticked, and shows the help text", async () => {
    const dialog = await openJobForm();
    expect((within(dialog).getByLabelText("I still work here") as HTMLInputElement).checked).toBe(false);
    expect((within(dialog).getByLabelText("Related to my field of study") as HTMLInputElement).checked).toBe(true);
    expect(dialog.textContent).toContain(
      "On STEM OPT, that is 20 hours with each employer, and unpaid work may not count. Ask your DSO.",
    );
  });

  it("asks for an end date or the box; ticking clears the error and the date", async () => {
    const dialog = await openJobForm();
    fireEvent.change(field(dialog, "Employer"), { target: { value: "Globex" } });
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-11-17" } });
    fireEvent.change(field(dialog, "Hours a week"), { target: { value: "40" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save job" }));
    expect(await within(dialog).findByText("Enter an end date, or tick I still work here.")).toBeTruthy();
    expect(mocked.createJob).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByLabelText("I still work here"));
    expect(within(dialog).queryByText("Enter an end date, or tick I still work here.")).toBeNull();
    expect((field(dialog, "End date") as HTMLInputElement).disabled).toBe(true);

    // "Related to my field of study" is ticked by default.
    mocked.createJob.mockResolvedValue(globex);
    fireEvent.click(within(dialog).getByRole("button", { name: "Save job" }));
    await waitFor(() =>
      expect(mocked.createJob).toHaveBeenCalledWith("period-1", {
        employer: "Globex",
        jobTitle: null,
        startDate: "2026-11-17",
        endDate: null,
        hoursPerWeek: 40,
        paid: true,
        relatedToField: true,
      }),
    );
  });
});

describe("Add a period form: end date suggestion and hints", () => {
  async function openPeriodForm(periods: AuthorizationPeriodWithJobs[] = []) {
    server = { enabled: true, setup: SKIPPED, periods };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: periods.length ? "+ Add period" : "+ Add a period" }));
    return pickType("OPT");
  }
  const HINT = "Check your EAD card. It can be shorter.";

  it("fills an empty end date with start + 12 months - 1 day, says to check the card, and saves what is in the field", async () => {
    const dialog = await openPeriodForm();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-10-01" } });
    expect((field(dialog, "End date") as HTMLInputElement).value).toBe("2027-09-30");
    expect(within(dialog).getByText(HINT)).toBeTruthy();

    // A different start replaces our own suggestion.
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2028-02-29" } });
    expect((field(dialog, "End date") as HTMLInputElement).value).toBe("2029-02-28");

    mocked.createPeriod.mockResolvedValue({ ...mockupOpt, jobs: [] });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() =>
      expect(mocked.createPeriod).toHaveBeenCalledWith({ type: "opt", startDate: "2028-02-29", endDate: "2029-02-28", note: null }),
    );
  });

  it("never replaces an end date the user typed, and drops the hint", async () => {
    const dialog = await openPeriodForm();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-10-01" } });
    fireEvent.change(field(dialog, "End date"), { target: { value: "2027-06-30" } });
    expect(within(dialog).queryByText(HINT)).toBeNull();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-11-01" } });
    expect((field(dialog, "End date") as HTMLInputElement).value).toBe("2027-06-30");

    mocked.createPeriod.mockResolvedValue({ ...mockupOpt, jobs: [] });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ endDate: "2027-06-30" })));
  });

  it("can be cleared: an empty end date is saved as none", async () => {
    const dialog = await openPeriodForm();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-10-01" } });
    fireEvent.change(field(dialog, "End date"), { target: { value: "" } });
    mocked.createPeriod.mockResolvedValue({ ...mockupOpt, jobs: [] });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ endDate: null })));
  });

  it("does not touch an existing period's end date when editing", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [{ ...mockupOpt, endDate: "2027-05-31" }] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Edit Oct 1, 2026/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit period" });
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-09-01" } });
    expect((field(dialog, "End date") as HTMLInputElement).value).toBe("2027-05-31");
  });

  it("a second OPT gets the one-per-degree-level hint (and is allowed)", async () => {
    const first = await openPeriodForm();
    expect(within(first).queryByText("OPT is normally one period per degree level.")).toBeNull();
    cleanup();
    const second = await openPeriodForm([mockupOpt]);
    expect(within(second).getByText("OPT is normally one period per degree level.")).toBeTruthy();
    expect((within(second).getByRole("button", { name: "Save period" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("mentions the STEM total in the limit help only near the OPT end", async () => {
    const dialog = await openPeriodForm();
    const help = () => field(dialog, "Unemployment limit").closest(".field")!.querySelector(".field-help")?.textContent;
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-10-01" } }); // ends Sep 30, 2027
    expect(help()).toBeUndefined();
    fireEvent.change(field(dialog, "End date"), { target: { value: "2027-04-19" } }); // 120 days away: not yet
    expect(help()).toBeUndefined();
    fireEvent.change(field(dialog, "End date"), { target: { value: "2027-03-20" } }); // 90 days away
    expect(help()).toBe("It becomes 150 in total once you add STEM OPT.");
  });
});

describe("Add a period form", () => {
  it("offers every type in step 1, shows the limit read-only, and shows an overlap from the API", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [mockupOpt] };
    mocked.createPeriod.mockRejectedValue(
      new ApiRequestError(
        409,
        "period_overlap",
        "These dates overlap your OPT period (Oct 1, 2026 to Sep 30, 2027). OPT periods cannot overlap, including pre-completion OPT and STEM OPT.",
      ),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add period" }));
    // Every type can be chosen in step 1 (stage 3).
    const radios = within(screen.getByRole("dialog", { name: "What are you adding?" })).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => [r.value, r.disabled])).toEqual([
      ["opt", false],
      ["pre_completion_opt", false],
      ["stem_opt", false],
      ["cpt", false],
      ["other", false],
    ]);
    const dialog = pickType("OPT");
    const limit = field(dialog, "Unemployment limit") as HTMLInputElement;
    expect([limit.value, limit.readOnly]).toEqual(["90 days", true]);

    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-01-01" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    expect(await within(dialog).findByText(/These dates overlap your OPT period/)).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Add a period" })).toBeTruthy(); // stays open
  });
});

describe("rules age and the watch list", () => {
  it("says when the rules were last checked", async () => {
    renderPage();
    const note = (await screen.findByText(ESTIMATE_NOTE)).closest("[role=note]")!;
    expect(note.textContent).toContain("Rules last checked Dec 21, 2026.");
    expect(note.className).not.toContain("stale");
  });

  it("warns more strongly from 3 months after the check (Mar 21, 2027)", async () => {
    vi.setSystemTime(new Date(2027, 2, 20, 10, 0)); // Mar 20: still fresh
    renderPage();
    expect((await screen.findByText(ESTIMATE_NOTE)).closest("[role=note]")!.className).not.toContain("stale");
    cleanup();

    vi.setSystemTime(new Date(2027, 2, 21, 10, 0));
    renderPage();
    const note = (await screen.findByText(ESTIMATE_NOTE)).closest("[role=note]")!;
    expect(note.className).toContain("auth-note-bar--stale");
    expect(note.textContent).toContain(
      "These rules were last checked on Dec 21, 2026, more than 3 months ago, and may have changed. Confirm everything with your DSO before relying on these numbers.",
    );
  });

  it("the rules dialog lists pending changes with who reports each", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [mockupOpt] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog", { name: "What counts toward unemployment days" });
    expect(within(dialog).getByText("Pending changes we are watching")).toBeTruthy();
    expect(within(dialog).getByText("Reported by law firms and universities, not yet confirmed on a government page.")).toBeTruthy();
    expect(within(dialog).getByText("Reported by ICE (SEVP) on the broadcast messages themselves.")).toBeTruthy();
    expect(within(dialog).getByText("ICE says these notices are on hold by a court order. Ask your DSO.")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "SEVP Broadcast Message 2608-01: Reminder of DSO liability for CPT authorization" })).toBeTruthy();
    expect(within(dialog).queryByText(/Kobick|AAU|plaintiff|26-CV-14520/i)).toBeNull(); // ICE's words only
    expect(within(dialog).getByText("Pre-completion OPT and CPT have no unemployment counter.")).toBeTruthy();
    expect(dialog.textContent).not.toMatch(/\$|70,000/); // no fee amounts
    expect(dialog.textContent).not.toMatch(/30 days after (the |your )?program end/i);
    for (const link of within(dialog).getAllByRole("link")) {
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.getAttribute("href")).toMatch(/^https:\/\//);
    }
  });

  it("the cap-gap row is confirmed: no status note, sourced to the Help Hub and the final rule", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [mockupOpt] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog", { name: "What counts toward unemployment days" });
    const row = within(dialog).getByText(/cap-gap can extend OPT or STEM OPT until April 1/).closest("li")!;
    expect(row.textContent).not.toMatch(/Partly confirmed|Not confirmed/);
    const links = within(row as HTMLElement).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([
      "SEVIS Help Hub: F-1 Cap Gap Extension",
      "Federal Register: Modernizing H-1B Requirements final rule (89 FR 103054), effective Jan 17, 2025",
    ]);
    expect(links[1]!.getAttribute("href")).toBe(
      "https://www.federalregister.gov/documents/2024/12/18/2024-29354/modernizing-h-1b-requirements-providing-flexibility-in-the-f-1-program-and-program-improvements",
    );
  });
});

describe("first-visit setup flow (docs/mockups/Authorization · setup flow), today Dec 20, 2026", () => {
  beforeEach(() => {
    server = { enabled: true, setup: null, periods: [] };
    mocked.saveSetup.mockImplementation(async (input: Record<string, unknown>) => {
      server.setup =
        "skipped" in input
          ? SKIPPED
          : {
              situation: input.situation as AuthorizationSetup["situation"],
              programEndDate: (input.programEndDate as string | null | undefined) ?? null,
              requestedStartDate: (input.requestedStartDate as string | null | undefined) ?? null,
              skippedAt: null,
              updatedAt: "2026-12-20T12:00:00.000Z",
            };
      return server.setup;
    });
    mocked.createPeriod.mockImplementation(async (input: { startDate: string; endDate: string | null }) => {
      const period = { ...mockupOpt, ...input, jobs: [] };
      server.periods = [period];
      return period;
    });
  });

  async function choose(label: string) {
    fireEvent.click(await screen.findByLabelText(label));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
  }
  const dateField = (label: string) =>
    screen.getByText(label, { selector: ".field-label, .field-label *" }).closest(".field")!.querySelector("input")!;

  const setupDialog = () => screen.getByRole("dialog") as HTMLDialogElement;
  // How a browser delivers Escape to a modal <dialog>: a cancel event, then
  // the dialog closes. (happy-dom does not turn the key into these itself;
  // the real key is checked in Chrome.)
  const pressEscape = (dialog: HTMLDialogElement) => {
    dialog.dispatchEvent(new Event("cancel"));
    dialog.close();
  };

  it("opens by itself on the first visit, as a modal over the dimmed empty state", async () => {
    renderPage();
    const dialog = (await screen.findByRole("dialog", { name: "Where are you right now?" })) as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(dialog.className).toBe("dialog"); // the same dialog and styling as Add job
    expect(within(dialog).getByText("Step 1 of 3")).toBeTruthy();
    // Behind it: the normal empty state and the estimate note.
    expect(screen.getByText("Nothing here yet.")).toBeTruthy();
    expect(screen.getByText(ESTIMATE_NOTE)).toBeTruthy();
    expect(mocked.saveSetup).not.toHaveBeenCalled();
  });

  it("Escape counts as a skip: saved, closed, and it does not come back by itself", async () => {
    renderPage();
    const dialog = (await screen.findByRole("dialog", { name: "Where are you right now?" })) as HTMLDialogElement;
    pressEscape(dialog);
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ skipped: true }));
    expect(mocked.saveSetup).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Nothing here yet.")).toBeTruthy();

    // A later visit with the skip saved: no dialog.
    cleanup();
    renderPage();
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a click on the backdrop counts as a skip; the × button too", async () => {
    renderPage();
    const dialog = (await screen.findByRole("dialog", { name: "Where are you right now?" })) as HTMLDialogElement;
    // A click on the dialog element outside its box is the backdrop.
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue(new DOMRect(400, 100, 560, 500));
    fireEvent.click(dialog, { clientX: 450, clientY: 150 }); // its own padding: stays open
    expect(dialog.open).toBe(true);
    fireEvent.click(dialog, { clientX: 20, clientY: 20 }); // outside: the backdrop
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ skipped: true }));
    expect(dialog.open).toBe(false);

    cleanup();
    server.setup = null;
    mocked.saveSetup.mockClear();
    renderPage();
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ skipped: true }));
  });

  it("focus moves into the dialog and returns to where it was when it closes", async () => {
    server.setup = SKIPPED;
    renderPage();
    const opener = await screen.findByRole("button", { name: "Answer a few questions instead" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = setupDialog();
    expect(dialog.contains(document.activeElement)).toBe(true);
    pressEscape(dialog);
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("closing 'Change answers' without saving keeps the saved answers", async () => {
    server.setup = { ...SKIPPED, skippedAt: null, situation: "student", programEndDate: "2027-05-15" };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Change answers" }));
    pressEscape(setupDialog());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocked.saveSetup).not.toHaveBeenCalled();
    expect(screen.getByText(/You could apply for OPT from/)).toBeTruthy();
  });

  it("step 1: the question, six answers in order, STEM coming soon, Next only after a choice", async () => {
    renderPage();
    const first = await screen.findByRole("dialog", { name: "Where are you right now?" });
    expect(within(first).getByRole("heading", { name: "Where are you right now?" })).toBeTruthy();
    expect(first.textContent).toContain("Pick the closest one. You can skip this and add things yourself later.");
    const radios = within(first).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => r.closest("label")!.textContent)).toEqual([
      "I'm still a student",
      "I've graduated and haven't applied for OPT",
      "I've applied and I'm waiting for my EAD",
      "I have my EAD card",
      "I'm on STEM OPT",
      "I'm not sure",
    ]);
    expect(radios[4]!.disabled).toBe(false); // STEM OPT is selectable now
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Skip for now saves the skip and shows the empty state, which can reopen the questions", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Skip for now" }));
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    expect(mocked.saveSetup).toHaveBeenCalledWith({ skipped: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Answer a few questions instead" }));
    expect(await screen.findByRole("dialog", { name: "Where are you right now?" })).toBeTruthy();
  });

  it("graduated, not applied: the approved card 2 wording and the mockup's dates", async () => {
    renderPage();
    await choose("I've graduated and haven't applied for OPT");
    expect(screen.getByText("Step 2 of 3 · Graduated, not applied yet")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your program end date" })).toBeTruthy();
    expect(screen.getByText("Use the end date on your I-20.")).toBeTruthy();
    fireEvent.change(dateField("Program end date"), { target: { value: "2026-12-12" } });

    const card = screen.getByRole("region", { name: "When to apply for OPT (estimates)" });
    expect(card.textContent).toContain("Counted from your program end date, Dec 12, 2026.");
    const rows = [...card.querySelectorAll(".setup-rows > div")].map((row) =>
      [...row.querySelectorAll("dt > span, dd > *")].map((el) => el.textContent),
    );
    expect(rows).toEqual([
      ["Safer date to aim for", "Apply before this", "Jan 11, 2027", "22 days left"],
      ["Usual last day to apply", "60 days after program end", "Feb 10, 2027", "52 days left"],
      ["Earliest you could apply", "90 days before program end", "Sep 13, 2026", "already open"],
    ]);
    expect(
      screen.getByText(
        "Why two dates? Under the usual rule you can apply up to 60 days after your program end date. A 2026 rule would have cut your grace period to 30 days. A court reportedly cancelled it in November, and an appeal is possible. So aim for the safer date, and talk to your DSO now.",
      ),
    ).toBeTruthy();
    // Never called a deadline, and never a 30-day OPT deadline.
    expect(document.body.textContent).not.toMatch(/deadline/i);

    await nextThenNeither();
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "graduated_not_applied", programEndDate: "2026-12-12" }));
    // Afterwards the page keeps showing the dates, with a way to change them.
    const summary = (await screen.findByRole("heading", { name: "Graduated, not applied yet" })).closest("section")!;
    expect(within(summary).getByText("Jan 11, 2027")).toBeTruthy();
    expect(within(summary).getByRole("button", { name: "Change answers" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/deadline/i);
  });

  it("'I don't know yet' computes nothing and saves no date", async () => {
    renderPage();
    await choose("I've graduated and haven't applied for OPT");
    fireEvent.change(dateField("Program end date"), { target: { value: "2026-12-12" } });
    fireEvent.click(screen.getByLabelText("I don't know yet"));
    expect(dateField("Program end date").disabled).toBe(true);
    expect(screen.queryByRole("region", { name: "When to apply for OPT (estimates)" })).toBeNull();
    expect(screen.getByText("Add your program end date to see when to apply.")).toBeTruthy();
    await nextThenNeither();
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "graduated_not_applied", programEndDate: null }));
    expect(await screen.findByText("Add your program end date to see when to apply.")).toBeTruthy();
  });

  it("a date or the box is required", async () => {
    renderPage();
    await choose("I'm still a student");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Enter the date, or tick I don't know yet.")).toBeTruthy();
    expect(mocked.saveSetup).not.toHaveBeenCalled();
  });

  it("still a student: the program end date only, then the filing window opens date", async () => {
    renderPage();
    await choose("I'm still a student");
    expect(screen.getByText("Step 2 of 3 · Still a student")).toBeTruthy();
    expect(document.querySelectorAll("input[type=date]")).toHaveLength(1); // no requested start date
    expect(screen.queryByRole("region", { name: "When to apply for OPT (estimates)" })).toBeNull();
    fireEvent.change(dateField("Program end date"), { target: { value: "2027-05-15" } });
    await nextThenNeither();
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "student", programEndDate: "2027-05-15" }));
    expect(await screen.findByText(/You could apply for OPT from Feb 14, 2027 \(an estimate\)\./)).toBeTruthy();
  });

  it("still a student: the saved panel says CPT and pre-completion OPT go in as periods (step 3 asks in the survey)", async () => {
    const LINE = "If you have CPT or pre-completion OPT, add it as a period.";
    renderPage();
    await choose("I'm still a student");
    expect(within(screen.getByRole("dialog")).queryByText(LINE)).toBeNull();
    fireEvent.click(screen.getByLabelText("I don't know yet"));
    await nextThenNeither();
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "student", programEndDate: null }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(LINE)).toBeTruthy();
  });

  it("the CPT line is only for students", async () => {
    renderPage();
    await choose("I've graduated and haven't applied for OPT");
    expect(screen.queryByText(/If you have CPT or pre-completion OPT/)).toBeNull();
  });

  it("applied, waiting: the program end date is required, the requested start may be unknown", async () => {
    renderPage();
    await choose("I've applied and I'm waiting for my EAD");
    expect(screen.getByRole("heading", { name: "Your dates so far" })).toBeTruthy();
    expect(screen.getByText("Not started yet")).toBeTruthy();
    expect(screen.queryByText(/Dogear won't count anything/)).toBeNull(); // copy audit
    fireEvent.click(screen.getByLabelText("I don't know it yet"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Enter your program end date.")).toBeTruthy();

    fireEvent.change(dateField("Program end date"), { target: { value: "2026-12-12" } });
    await nextThenNeither();
    await waitFor(() =>
      expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "applied_waiting", programEndDate: "2026-12-12", requestedStartDate: null }),
    );
  });

  it("I have my EAD card: the card's dates become the OPT period, then the answer is saved", async () => {
    renderPage();
    await choose("I have my EAD card");
    expect(screen.getByRole("heading", { name: "Dates on your card" })).toBeTruthy();
    fireEvent.change(dateField("Start date"), { target: { value: "2026-10-01" } });
    expect(dateField("End date").value).toBe("2027-09-30");
    expect(screen.getByText("Check your EAD card. It can be shorter.")).toBeTruthy();
    expect(screen.getByText("Dogear shows days without a job as an estimate. Confirm with your DSO.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "have_ead" }));
    expect(mocked.createPeriod).toHaveBeenCalledWith({ type: "opt", startDate: "2026-10-01", endDate: "2027-09-30", note: null });
    expect(mocked.createPeriod.mock.invocationCallOrder[0]!).toBeLessThan(mocked.saveSetup.mock.invocationCallOrder[0]!);
    // The card's start is in the past: the same "your jobs" step follows.
    expect(await screen.findByRole("heading", { name: "Did you work during this period?" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/I'll add them later/));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("Unemployment days")).toBeTruthy();
    expect(mocked.saveSetup).toHaveBeenCalledTimes(1); // the answer, never a skip on top
  });

  it("I have my EAD card: Escape on the jobs step only closes; the saved answer is not overwritten by a skip", async () => {
    renderPage();
    await choose("I have my EAD card");
    fireEvent.change(dateField("Start date"), { target: { value: "2026-10-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    const dialog = (await screen.findByRole("dialog", { name: "Did you work during this period?" })) as HTMLDialogElement;
    dialog.dispatchEvent(new Event("cancel"));
    dialog.close();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocked.saveSetup).toHaveBeenCalledTimes(1);
    expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "have_ead" });
  });

  it("I have my EAD card: if the period is refused, nothing is saved and the reason shows", async () => {
    mocked.createPeriod.mockRejectedValue(new ApiRequestError(409, "period_overlap", "These dates overlap your OPT period."));
    renderPage();
    await choose("I have my EAD card");
    fireEvent.change(dateField("Start date"), { target: { value: "2026-10-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    expect(await screen.findByText("These dates overlap your OPT period.")).toBeTruthy();
    expect(mocked.saveSetup).not.toHaveBeenCalled();
  });

  it("not sure: no dates, points to the DSO and the rules", async () => {
    renderPage();
    await choose("I'm not sure");
    expect(document.querySelectorAll("input[type=date]")).toHaveLength(0);
    expect(screen.getByText(/Your school's international office \(your DSO\) can tell you/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /See what counts toward unemployment days/ }));
    expect(screen.getByRole("dialog", { name: "What counts toward unemployment days" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog", { name: "What counts toward unemployment days" })).getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "not_sure" }));
  });

  it("every step 2 has Back, which keeps the choice", async () => {
    renderPage();
    for (const label of [
      "I'm still a student",
      "I've graduated and haven't applied for OPT",
      "I've applied and I'm waiting for my EAD",
      "I have my EAD card",
      "I'm not sure",
    ]) {
      await choose(label);
      expect(screen.getByText(/^Step 2 of [23]/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(await screen.findByRole("dialog", { name: "Where are you right now?" })).toBeTruthy();
      expect((screen.getByLabelText(label) as HTMLInputElement).checked).toBe(true);
    }
  });

  it("Change answers reopens the flow with the saved answers", async () => {
    server.setup = { ...SKIPPED, skippedAt: null, situation: "graduated_not_applied", programEndDate: "2026-12-12" };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Change answers" }));
    expect((screen.getByLabelText("I've graduated and haven't applied for OPT") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(dateField("Program end date").value).toBe("2026-12-12");
  });
});

describe("bug 1: setup date checks (today Dec 20, 2026)", () => {
  beforeEach(() => {
    server = { enabled: true, setup: null, periods: [] };
    mocked.saveSetup.mockImplementation(async (input: Record<string, unknown>) => {
      server.setup = { ...SKIPPED, skippedAt: null, situation: input.situation as AuthorizationSetup["situation"], programEndDate: (input.programEndDate as string | null) ?? null };
      return server.setup;
    });
  });
  const dateField = (label: string) =>
    within(screen.getByRole("dialog")).getByText(label, { selector: ".field-label, .field-label *" }).closest(".field")!.querySelector("input")!;
  async function step2(answer: string) {
    renderPage();
    fireEvent.click(await screen.findByLabelText(answer));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
  }
  const PASSED = "That date has passed. If you've finished your program, go back and choose 'I've graduated and haven't applied for OPT'.";
  const NOT_YET = "That date hasn't happened yet. If you're still a student, go back and choose that.";

  it("still a student: a past program end date is refused, and nothing is saved", async () => {
    await step2("I'm still a student");
    fireEvent.change(dateField("Program end date"), { target: { value: "2026-12-19" } });
    expect(screen.getByText(PASSED)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(mocked.saveSetup).not.toHaveBeenCalled();
    expect(screen.getByText(PASSED)).toBeTruthy();

    fireEvent.change(dateField("Program end date"), { target: { value: "2026-12-20" } }); // today is fine
    expect(screen.queryByText(PASSED)).toBeNull();
    await nextThenNeither();
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "student", programEndDate: "2026-12-20" }));
  });

  it("graduated, not applied: a future program end date is refused, with no dates shown", async () => {
    await step2("I've graduated and haven't applied for OPT");
    fireEvent.change(dateField("Program end date"), { target: { value: "2027-01-05" } });
    expect(screen.getByText(NOT_YET)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "When to apply for OPT (estimates)" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(mocked.saveSetup).not.toHaveBeenCalled();
  });

  it("applied, waiting: a future program end date is fine", async () => {
    await step2("I've applied and I'm waiting for my EAD");
    fireEvent.change(dateField("Program end date"), { target: { value: "2027-05-15" } });
    fireEvent.click(screen.getByLabelText("I don't know it yet"));
    await nextThenNeither();
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "applied_waiting", programEndDate: "2027-05-15", requestedStartDate: null }));
  });

  it("a student whose filing window has opened: 'You can apply for OPT now. The window opened <date> (an estimate).'", async () => {
    // Program end Feb 1, 2027: the window opened Nov 3, 2026, before today.
    server.setup = { ...SKIPPED, skippedAt: null, situation: "student", programEndDate: "2027-02-01" };
    renderPage();
    expect(await screen.findByText(/You can apply for OPT now\. The window opened Nov 3, 2026 \(an estimate\)\./)).toBeTruthy();
    expect(screen.queryByText(/You could apply for OPT from/)).toBeNull();
  });

  it("a student whose window opens later keeps 'You could apply for OPT from <date>'", async () => {
    server.setup = { ...SKIPPED, skippedAt: null, situation: "student", programEndDate: "2027-05-15" };
    renderPage();
    expect(await screen.findByText(/You could apply for OPT from Feb 14, 2027 \(an estimate\)\./)).toBeTruthy();
  });
});

describe("bug 3: no decisions on a stale cache", () => {
  it("does not open the setup survey because of old 'empty' data when the account has a period", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    queryClient.setQueryData(["authorization"], { enabled: true, setup: null, periods: [] });
    server = { enabled: true, setup: null, periods: [mockupOpt] };
    renderPage(queryClient);
    expect(await screen.findByText("Unemployment days")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocked.saveSetup).not.toHaveBeenCalled();
  });
});

describe("the survey's 'On STEM OPT' branch (docs/mockups/Setup · on STEM OPT), today Dec 20, 2026", () => {
  const STEM_HINT = "Without this number, Dogear counts your days on STEM OPT but shows no days left.";
  const PRIOR = "Unemployment days you had already used before STEM OPT";

  beforeEach(() => {
    server = { enabled: true, setup: null, periods: [] };
    mocked.saveSetup.mockImplementation(async (input: Record<string, unknown>) => {
      server.setup = { ...SKIPPED, skippedAt: null, situation: input.situation as AuthorizationSetup["situation"] };
      return server.setup;
    });
    mocked.createPeriod.mockImplementation(async (input: Record<string, unknown>) => {
      const created = { ...mockupOpt, id: "stem-new", ...input, jobs: [] } as AuthorizationPeriodWithJobs;
      server.periods = [created];
      return created;
    });
  });

  const inDialog = (label: string) =>
    within(screen.getByRole("dialog")).getByText(label, { selector: ".field-label, .field-label *" }).closest(".field")!.querySelector("input")! as HTMLInputElement;
  async function stemStep() {
    renderPage();
    fireEvent.click(await screen.findByLabelText("I'm on STEM OPT"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    return screen.getByRole("dialog", { name: "Your STEM OPT dates" });
  }

  it("step 2 as in the mockup: its own step line, dates, the days field, the box and the hint", async () => {
    const dialog = await stemStep();
    expect(within(dialog).getByText("Step 2 of 2 · I'm on STEM OPT")).toBeTruthy();
    expect(dialog.textContent).toContain("Copy both dates from your card. Check it, because it can differ from 24 months.");
    expect(inDialog(PRIOR).closest(".field")!.textContent).toContain("Ask your DSO. They can see it in SEVIS.");
    expect(within(dialog).getByLabelText("I don't know, ask my DSO")).toBeTruthy();
    expect(within(dialog).getByText(STEM_HINT).classList.contains("setup-note")).toBe(true);
    expect(within(dialog).getByRole("button", { name: "Save and see my timeline" })).toBeTruthy();
  });

  it("suggests the end (start + 24 months - 1 day) and never replaces a typed one", async () => {
    await stemStep();
    fireEvent.change(inDialog("Start date"), { target: { value: "2027-02-01" } });
    expect(inDialog("End date").value).toBe("2029-01-31");
    fireEvent.change(inDialog("End date"), { target: { value: "2028-12-31" } });
    fireEvent.change(inDialog("Start date"), { target: { value: "2027-01-15" } });
    expect(inDialog("End date").value).toBe("2028-12-31");
  });

  it("43 typed: the STEM period first (with the number), then the answer", async () => {
    await stemStep();
    fireEvent.change(inDialog("Start date"), { target: { value: "2027-02-01" } });
    fireEvent.change(inDialog(PRIOR), { target: { value: "43" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    await waitFor(() => expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "on_stem" }));
    expect(mocked.createPeriod).toHaveBeenCalledWith({
      type: "stem_opt",
      startDate: "2027-02-01",
      endDate: "2029-01-31",
      note: null,
      priorUnemploymentDays: 43,
    });
    expect(mocked.createPeriod.mock.invocationCallOrder[0]!).toBeLessThan(mocked.saveSetup.mock.invocationCallOrder[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); // starts in the future: no jobs step
  });

  it("'I don't know, ask my DSO' clears and disables the field and saves it as unknown, never 0", async () => {
    await stemStep();
    fireEvent.change(inDialog("Start date"), { target: { value: "2027-02-01" } });
    fireEvent.change(inDialog(PRIOR), { target: { value: "12" } });
    fireEvent.click(screen.getByLabelText("I don't know, ask my DSO"));
    expect(inDialog(PRIOR).disabled).toBe(true);
    expect(inDialog(PRIOR).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ priorUnemploymentDays: null })));
  });

  it("asks for the number or the box; above 90 shows the DSO message; neither saves", async () => {
    await stemStep();
    fireEvent.change(inDialog("Start date"), { target: { value: "2027-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    expect(await screen.findByText("Enter the number, or tick I don't know, ask my DSO.")).toBeTruthy();
    fireEvent.change(inDialog(PRIOR), { target: { value: "91" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    expect(await screen.findByText("OPT allows at most 90 days. If you had more, talk to your DSO.")).toBeTruthy();
    expect(mocked.createPeriod).not.toHaveBeenCalled();
    expect(mocked.saveSetup).not.toHaveBeenCalled();
  });

  it("the period rules apply: the firm limit refuses, past 24 months only warns", async () => {
    await stemStep();
    fireEvent.change(inDialog("Start date"), { target: { value: "2027-02-01" } });
    fireEvent.click(screen.getByLabelText("I don't know, ask my DSO"));
    fireEvent.change(inDialog("End date"), { target: { value: "2029-02-01" } });
    expect(screen.getByText("STEM OPT usually lasts 24 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.")).toBeTruthy();
    fireEvent.change(inDialog("End date"), { target: { value: "2030-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    expect(await screen.findByText("That's longer than any STEM OPT period we know of. Check the dates on your EAD card.")).toBeTruthy();
    expect(mocked.createPeriod).not.toHaveBeenCalled();
  });

  it("if the period is refused (an overlap), the answer is not saved and the reason shows", async () => {
    mocked.createPeriod.mockRejectedValue(new ApiRequestError(409, "period_overlap", "These dates overlap your OPT period."));
    await stemStep();
    fireEvent.change(inDialog("Start date"), { target: { value: "2027-02-01" } });
    fireEvent.click(screen.getByLabelText("I don't know, ask my DSO"));
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    expect(await screen.findByText("These dates overlap your OPT period.")).toBeTruthy();
    expect(mocked.saveSetup).not.toHaveBeenCalled();
  });

  it("a STEM period that has started is followed by the jobs step; Escape there never saves a skip", async () => {
    await stemStep();
    fireEvent.change(inDialog("Start date"), { target: { value: "2026-10-01" } });
    fireEvent.change(inDialog(PRIOR), { target: { value: "43" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see my timeline" }));
    const step = (await screen.findByRole("dialog", { name: "Did you work during this period?" })) as HTMLDialogElement;
    expect(within(step).getByText("Period saved · STEM OPT · Oct 1, 2026 – Sep 30, 2028")).toBeTruthy();
    step.dispatchEvent(new Event("cancel"));
    step.close();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocked.saveSetup).toHaveBeenCalledTimes(1);
    expect(mocked.saveSetup).toHaveBeenCalledWith({ situation: "on_stem" });
  });

  it("Back returns to step 1 with STEM OPT still chosen", async () => {
    await stemStep();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((await screen.findByLabelText("I'm on STEM OPT") as HTMLInputElement).checked).toBe(true);
  });
});

// Fix round 1: "Where things stand" in the right tense (today Dec 20, 2026).
describe("date wording follows the user's day", () => {
  it("an OPT that ended reads 'OPT ended'", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [{ ...mockupOpt, startDate: "2025-10-01", endDate: "2026-09-30", jobs: [] }] };
    renderPage();
    const standing = (await screen.findByText("Where things stand")).closest("section")!;
    expect(within(standing).getByText("OPT ended")).toBeTruthy();
    expect(within(standing).queryByText("OPT ends")).toBeNull();
  });
  it("an OPT ending today still reads 'OPT ends'", async () => {
    server = { enabled: true, setup: SKIPPED, periods: [{ ...mockupOpt, startDate: "2025-12-21", endDate: "2026-12-20", jobs: [] }] };
    renderPage();
    const standing = (await screen.findByText("Where things stand")).closest("section")!;
    expect(within(standing).getByText("OPT ends")).toBeTruthy();
  });
});
