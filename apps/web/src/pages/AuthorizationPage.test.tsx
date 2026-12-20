// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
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
  server = { enabled: true, periods: [] };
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

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: "/authorization", element: <ToastProvider><AuthorizationPage /></ToastProvider> }],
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
    expect(screen.getByText("If you hide it, it stays in the sidebar, so you can bring it back any time.")).toBeTruthy();
    expect(screen.queryByText(/from Settings/)).toBeNull();
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector(".auth-type")?.textContent)).toEqual([
      "OPT",
      "STEM OPT",
      "CPT",
      "Other",
    ]);
    expect(screen.getByText(/For cap-gap, extend your OPT end date instead/)).toBeTruthy();
  });

  it("'This does not apply to me' hides the page, and Undo brings it back", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "This does not apply to me" }));
    expect(await screen.findByText("Authorization is hidden.")).toBeTruthy();
    expect(mocked.updateMe).toHaveBeenLastCalledWith({ authorizationEnabled: false });
    expect(screen.queryByText(ESTIMATE_NOTE)).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    expect(mocked.updateMe).toHaveBeenLastCalledWith({ authorizationEnabled: true });
  });
});

describe("hidden state", () => {
  it("keeps the data, offers Show it again and delete all", async () => {
    server = { enabled: false, periods: [mockupOpt] };
    renderPage();
    expect(await screen.findByText("Your periods and jobs are kept. Show the page again to see your days.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete all work authorization data" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show it again" }));
    expect(await screen.findByText("Unemployment days")).toBeTruthy();
  });
});

describe("with the mockup's data (OPT Oct 1, 2026 to Sep 30, 2027; Globex from Nov 17), today Dec 20, 2026", () => {
  it("shows the mockup's numbers", async () => {
    server = { enabled: true, periods: [mockupOpt] };
    renderPage();
    const days = (await screen.findByText("Unemployment days")).closest("section")!;
    expect(days.textContent).toContain("47 of 90 used");
    expect(days.textContent).toContain("43 left");
    expect(days.textContent).toContain("Counting every day from Oct 1, 2026, weekends included.");
    expect(days.textContent).toContain("With STEM OPT the limit becomes 150 in total, which would leave 103.");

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

  it("warns in words when the limit is at risk", async () => {
    // No job: Oct 1 to Dec 20 = 81 used, 9 left.
    server = { enabled: true, periods: [{ ...mockupOpt, jobs: [] }] };
    renderPage();
    const standing = (await screen.findByText("Where things stand")).closest("section")!;
    expect(within(standing).getByText("Limit at risk")).toBeTruthy();
    expect(within(standing).getByText("Not employed: the count is running")).toBeTruthy();
  });

  it("delete all says what it removes, and empties the page", async () => {
    server = { enabled: true, periods: [mockupOpt] };
    mocked.deleteAllAuthorization.mockImplementation(async () => {
      server.periods = [];
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Delete all data" }));
    const dialog = screen.getByRole("dialog", { name: "Delete all work authorization data?" });
    expect(dialog.textContent).toContain("This removes 1 period and 1 job from Dogear. It cannot be undone.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete all" }));
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    expect(mocked.deleteAllAuthorization).toHaveBeenCalledOnce();
  });
});

describe("Add a job form", () => {
  async function openJobForm() {
    server = { enabled: true, periods: [{ ...mockupOpt, jobs: [] }] };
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

describe("Add a period form", () => {
  it("offers OPT now, shows the limit read-only, and shows an overlap from the API", async () => {
    server = { enabled: true, periods: [mockupOpt] };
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
