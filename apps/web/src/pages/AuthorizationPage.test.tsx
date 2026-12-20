// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse, EmploymentRecord } from "@dogear/shared";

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
    updateMe: vi.fn(),
  },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api, ApiRequestError } from "../lib/api";
import { ToastProvider } from "../lib/toast";
import { AuthorizationPage, ESTIMATE_NOTE } from "./AuthorizationPage";

type Mocked = { [K in keyof typeof api]: ReturnType<typeof vi.fn> };
const mocked = api as unknown as Mocked;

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
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  jobs: [globex],
};

let server: AuthorizationResponse;

beforeEach(() => {
  // Only Date is faked (timers stay real for React Query): today is Dec 20, 2026.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 20, 10, 0));
  server = { enabled: true, setup: null, periods: [] };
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
function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
  within(dialog).getByText(label, { selector: ".field-label, .field-label *" }).closest("label")!.querySelector("input, select, textarea")!;

describe("empty state", () => {
  it("shows the estimate note, the invitation and the four tiles", async () => {
    renderPage();
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    expect(screen.getByText(ESTIMATE_NOTE)).toBeTruthy();
    expect(screen.getByText("You can bring this page back any time from Settings.")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector(".auth-type")?.textContent)).toEqual([
      "OPT",
      "STEM OPT",
      "CPT",
      "Other",
    ]);
    expect(screen.getByText(/For cap-gap, extend your OPT end date instead/)).toBeTruthy();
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
    server = { enabled: false, setup: null, periods: [mockupOpt] };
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
    server = { enabled: true, setup: null, periods: [mockupOpt] };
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

    const card = screen.getByRole("article", { name: "OPT, Oct 1, 2026 – Sep 30, 2027" });
    expect(within(card).getByText("Active")).toBeTruthy();
    expect(within(card).getByText("Oct 1 – Nov 16, 2026")).toBeTruthy();
    expect(within(card).getByText("47 days")).toBeTruthy();
    expect(within(card).getByText("Counts as employed")).toBeTruthy();
    expect(card.textContent).toContain("Nov 17, 2026 – present · 40 hours a week · Paid · Related to my field of study");
    expect(screen.getByText(ESTIMATE_NOTE)).toBeTruthy();
  });

  it("mentions STEM's 150 total once the OPT ends within 120 days", async () => {
    // Ends Apr 19, 2027: 120 days after Dec 20, 2026.
    server = { enabled: true, setup: null, periods: [{ ...mockupOpt, endDate: "2027-04-19" }] };
    renderPage();
    const days = (await screen.findByText("Unemployment days")).closest("section")!;
    expect(days.textContent).toContain("With STEM OPT the limit becomes 150 in total, which would leave 103.");
  });

  it("warns in words when the limit is at risk", async () => {
    // No job: Oct 1 to Dec 20 = 81 used, 9 left.
    server = { enabled: true, setup: null, periods: [{ ...mockupOpt, jobs: [] }] };
    renderPage();
    const standing = (await screen.findByText("Where things stand")).closest("section")!;
    expect(within(standing).getByText("Limit at risk")).toBeTruthy();
    expect(within(standing).getByText("Not employed: the count is running")).toBeTruthy();
  });

  it("no longer offers delete all on the page (it lives in Settings)", async () => {
    server = { enabled: true, setup: null, periods: [mockupOpt] };
    renderPage();
    await screen.findByText("Info and resources");
    expect(screen.queryByRole("button", { name: /Delete all/ })).toBeNull();
  });
});

describe("Add a job form", () => {
  async function openJobForm() {
    server = { enabled: true, setup: null, periods: [{ ...mockupOpt, jobs: [] }] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add job" }));
    return screen.getByRole("dialog", { name: "Add a job" });
  }

  it("starts with neither box ticked, and shows the updated help text", async () => {
    const dialog = await openJobForm();
    expect((within(dialog).getByLabelText("I still work here") as HTMLInputElement).checked).toBe(false);
    expect((within(dialog).getByLabelText("Related to my field of study") as HTMLInputElement).checked).toBe(false);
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

    fireEvent.click(within(dialog).getByLabelText("Related to my field of study"));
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
    server = { enabled: true, setup: null, periods };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: periods.length ? "+ Add period" : "+ Add a period" }));
    return screen.getByRole("dialog", { name: "Add a period" });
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
    server = { enabled: true, setup: null, periods: [{ ...mockupOpt, endDate: "2027-05-31" }] };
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
    const help = () => field(dialog, "Unemployment limit").closest("label")!.querySelector(".field-help")!.textContent;
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-10-01" } }); // ends Sep 30, 2027
    expect(help()).toBe("Set from the type.");
    fireEvent.change(field(dialog, "End date"), { target: { value: "2027-04-19" } }); // 120 days away
    expect(help()).toBe("Set from the type. It becomes 150 in total once you add STEM OPT.");
  });
});

describe("Add a period form", () => {
  it("offers OPT now, shows the limit read-only, and shows an overlap from the API", async () => {
    server = { enabled: true, setup: null, periods: [mockupOpt] };
    mocked.createPeriod.mockRejectedValue(
      new ApiRequestError(409, "period_overlap", "These dates overlap your OPT period (Oct 1, 2026 to Sep 30, 2027). OPT and STEM OPT periods cannot overlap."),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add period" }));
    const dialog = screen.getByRole("dialog", { name: "Add a period" });

    const radios = within(dialog).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => [r.value, r.checked, r.disabled])).toEqual([
      ["opt", true, false],
      ["stem_opt", false, true],
      ["cpt", false, true],
      ["other", false, true],
    ]);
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
    expect(note.textContent).toContain("Rules last checked Dec 19, 2026.");
    expect(note.className).not.toContain("stale");
  });

  it("warns more strongly from 3 months after the check (Mar 19, 2027)", async () => {
    vi.setSystemTime(new Date(2027, 2, 18, 10, 0)); // Mar 18: still fresh
    renderPage();
    expect((await screen.findByText(ESTIMATE_NOTE)).closest("[role=note]")!.className).not.toContain("stale");
    cleanup();

    vi.setSystemTime(new Date(2027, 2, 19, 10, 0));
    renderPage();
    const note = (await screen.findByText(ESTIMATE_NOTE)).closest("[role=note]")!;
    expect(note.className).toContain("auth-note-bar--stale");
    expect(note.textContent).toContain(
      "These rules were last checked on Dec 19, 2026, more than 3 months ago, and may have changed. Confirm everything with your DSO before relying on these numbers.",
    );
  });

  it("the rules dialog lists pending changes with who reports each", async () => {
    server = { enabled: true, setup: null, periods: [mockupOpt] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog", { name: "What counts toward unemployment days" });
    expect(within(dialog).getByText("Pending changes we are watching")).toBeTruthy();
    expect(within(dialog).getByText("Reported by law firms and universities, not yet confirmed on a government page.")).toBeTruthy();
    expect(within(dialog).getByText("Reported by ICE (SEVP) on the broadcast message itself.")).toBeTruthy();
    expect(within(dialog).getByText("Pre-completion OPT and CPT have no unemployment counter.")).toBeTruthy();
    expect(dialog.textContent).not.toMatch(/\$|70,000/); // no fee amounts
    expect(dialog.textContent).not.toMatch(/30 days after (the |your )?program end/i);
    for (const link of within(dialog).getAllByRole("link")) {
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.getAttribute("href")).toMatch(/^https:\/\//);
    }
  });
});
