// @vitest-environment happy-dom
// STEM OPT on the Authorization page, from docs/mockups/Authorization · with
// STEM OPT and · STEM, days before unknown. Today is Mar 1, 2027 (the
// mockups' date). The worked example: OPT Feb 1, 2026 to Jan 31, 2027 with
// 43 days used; STEM OPT from Feb 1, 2027 with 29 days used so far.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse, AuthorizationSetup, EmploymentRecord } from "@dogear/shared";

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

const job = (id: string, employer: string, startDate: string, endDate: string | null, hoursPerWeek: number): EmploymentRecord => ({
  id,
  employer,
  jobTitle: "Software engineer",
  startDate,
  endDate,
  hoursPerWeek,
  paid: true,
  relatedToField: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});
const period = (
  id: string,
  type: AuthorizationPeriodWithJobs["type"],
  startDate: string,
  endDate: string | null,
  jobs: EmploymentRecord[] = [],
  priorUnemploymentDays: number | null = null,
): AuthorizationPeriodWithJobs => ({
  id,
  type,
  startDate,
  endDate,
  note: null,
  priorUnemploymentDays,
  employer: null,
  workSchedule: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  jobs,
});

// The worked example's OPT: 43 days used (Feb 1 to Mar 1, 2026; Jul 1 to Jul 14, 2026).
const workedOpt = period("opt-1", "opt", "2026-02-01", "2027-01-31", [
  job("acme", "Acme Co", "2026-03-02", "2026-06-30", 40),
  job("globex", "Globex", "2026-07-15", "2027-01-31", 25),
]);
const stemPeriod = (prior: number | null = null, start = "2027-02-01", end = "2029-01-31") =>
  period("stem-1", "stem_opt", start, end, [], prior);

const SKIPPED: AuthorizationSetup = {
  situation: null,
  programEndDate: null,
  requestedStartDate: null,
  skippedAt: "2026-12-19T12:00:00.000Z",
  updatedAt: "2026-12-19T12:00:00.000Z",
};

let server: AuthorizationResponse;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2027, 2, 1, 10, 0)); // Mar 1, 2027
  server = { enabled: true, setup: SKIPPED, periods: [] };
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getAuthorization.mockImplementation(async () => structuredClone(server));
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
const stemCard = () => openJobs(screen.getByRole("article", { name: "STEM OPT, Feb 1, 2027 – Jan 31, 2029" }));
const PRIOR_LABEL = "Unemployment days you had already used before this STEM period";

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

describe("step 1: Add period form with STEM OPT", () => {
  async function openForm(periods: AuthorizationPeriodWithJobs[]) {
    server.periods = periods;
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: periods.length ? "+ Add period" : "+ Add a period" }));
    return pickType("STEM OPT");
  }

  it("STEM OPT can be chosen; its limit reads 150 days in total", async () => {
    const dialog = await openForm([]);
    expect(within(dialog).getByText("STEM OPT", { selector: ".auth-type" })).toBeTruthy();
    const limit = field(dialog, "Unemployment limit");
    expect(limit.value).toBe("150 days in total");
    expect(limit.closest("label")!.querySelector(".field-help")!.textContent).toBe("Set from the type. Includes the days used on your OPT.");
  });

  it("asks for the days used before STEM (STEM only), with the DSO help; empty is saved as not known", async () => {
    const dialog = await openForm([]);
    const prior = field(dialog, PRIOR_LABEL);
    expect(prior.closest("label")!.textContent).toContain("Ask your DSO. They can see it in SEVIS.");
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-02-01" } });
    expect(field(dialog, "End date").value).toBe("2029-01-31"); // 24 months - 1 day
    mocked.createPeriod.mockResolvedValue(stemPeriod());
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() =>
      expect(mocked.createPeriod).toHaveBeenCalledWith({
        type: "stem_opt",
        startDate: "2027-02-01",
        endDate: "2029-01-31",
        note: null,
        priorUnemploymentDays: null,
      }),
    );
  });

  it("saves a typed number, and refuses more than 90 with the DSO message", async () => {
    const dialog = await openForm([]);
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-02-01" } });
    fireEvent.change(field(dialog, PRIOR_LABEL), { target: { value: "91" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    expect(await within(dialog).findByText("OPT allows at most 90 days. If you had more, talk to your DSO.")).toBeTruthy();
    expect(mocked.createPeriod).not.toHaveBeenCalled();

    fireEvent.change(field(dialog, PRIOR_LABEL), { target: { value: "43" } });
    mocked.createPeriod.mockResolvedValue(stemPeriod(43));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ priorUnemploymentDays: 43 })));
  });

  it("is not asked for OPT", async () => {
    const dialog = await openForm([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Change type" }));
    const optForm = pickType("OPT");
    expect(within(optForm).queryByText(PRIOR_LABEL)).toBeNull();
  });

  it("is replaced by the paired OPT's days when an OPT period comes right before (D-S10)", async () => {
    const dialog = await openForm([workedOpt]);
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2027-02-01" } });
    expect(within(dialog).queryByText(PRIOR_LABEL)).toBeNull();
    // Copy audit: no line explaining it; the field is simply not asked (How Dogear counts says why).
    expect(within(dialog).queryByText(/Dogear uses your OPT period's days/)).toBeNull();
  });
});

describe("step 1: the STEM OPT period card", () => {
  it("paired OPT (the mockup): 72 of 150 days, two-part bar, Before STEM OPT from your OPT period", async () => {
    server.periods = [workedOpt, stemPeriod()];
    renderPage();
    await screen.findByText("Before STEM OPT");
    const card = stemCard();
    expect(within(card).getByText("Active")).toBeTruthy();
    expect(card.textContent).toContain("72 of 150 days");
    expect(card.textContent).toContain("estimate, confirm with your DSO");
    expect(within(card).getByRole("img", { name: "43 days before STEM OPT and 29 days during STEM OPT, of 150" })).toBeTruthy();
    expect(within(card).getByText("43 before STEM OPT")).toBeTruthy();
    expect(within(card).getByText("29 during STEM OPT")).toBeTruthy();

    const before = within(card).getByRole("region", { name: "Before STEM OPT" });
    expect(before.textContent).toContain("43 days");
    expect(within(before).getByText("From your OPT period")).toBeTruthy();
    expect(before.textContent).toContain("Feb 1, 2026 – Jan 31, 2027");
    expect(before.textContent).not.toContain("Dogear uses"); // copy audit

    expect(within(card).getByRole("heading", { name: "Days without a job on STEM OPT" })).toBeTruthy();
    expect(within(card).getByText("Feb 1 – Mar 1, 2027")).toBeTruthy();
    expect(within(card).getByText("29 days")).toBeTruthy();
    // Jobs fold: no jobs yet, so the row reads "Jobs None yet" and there is nothing to open. The STEM
    // job rule lives inside the open fold (and in the Add job dialog's help), so it is not on this card.
    expect(within(card).getByText("None yet")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /^Jobs\b/ })).toBeNull();
  });

  it("typed number, no OPT: 'You entered this', counted from the STEM start", async () => {
    server.periods = [stemPeriod(43)];
    renderPage();
    await screen.findByText("Before STEM OPT");
    const before = within(stemCard()).getByRole("region", { name: "Before STEM OPT" });
    expect(before.textContent).toContain("43 days");
    expect(within(before).getByText("You entered this")).toBeTruthy();
    expect(stemCard().textContent).toContain("72 of 150 days");
  });

  it("unknown (the second mockup): days used only, 'Not known yet', two ways to add, never a number left", async () => {
    server.periods = [stemPeriod(null)];
    renderPage();
    await screen.findByText("Before STEM OPT");
    const card = stemCard();
    expect(card.textContent).toContain("29 days used");
    expect(card.textContent).toContain("on STEM OPT, estimate, confirm with your DSO");
    expect(card.textContent).not.toContain("of 150 days");
    expect(card.textContent).not.toMatch(/\d+ left/);

    const before = within(card).getByRole("region", { name: "Before STEM OPT" });
    expect(within(before).getByText("Not known yet")).toBeTruthy();
    expect(within(before).getByText("Needed for days left")).toBeTruthy();
    expect(before.textContent).toContain("The 150 days include the days you used on OPT. Add either of these:");
    expect(before.textContent).toContain("Not sure? Ask your DSO. They can see it in SEVIS.");

    fireEvent.click(within(before).getByRole("button", { name: "Type the number of days" }));
    const edit = screen.getByRole("dialog", { name: "Edit period" });
    expect(document.activeElement).toBe(field(edit, PRIOR_LABEL));
    fireEvent.click(within(edit).getByRole("button", { name: "Cancel" }));

    fireEvent.click(within(before).getByRole("button", { name: "Add my OPT period" }));
    const add = screen.getByRole("dialog", { name: "Add a period" });
    expect(within(add).getByText("OPT", { selector: ".auth-type" })).toBeTruthy(); // skips step 1
  });

  it("when the OPT and the typed number differ, the OPT wins and a note says so", async () => {
    server.periods = [workedOpt, stemPeriod(40)];
    renderPage();
    await screen.findByText("Before STEM OPT");
    expect(within(stemCard()).getByText("Dogear uses your OPT period's 43 days. You entered 40.")).toBeTruthy();
  });

  it("a gap between OPT and STEM: the approved note, with the number of days", async () => {
    // OPT ends Jan 31, 2027; STEM starts Mar 1, 2027: February's 28 days are a gap.
    server.periods = [workedOpt, period("stem-1", "stem_opt", "2027-03-01", "2029-02-28")];
    renderPage();
    await screen.findByText("Before STEM OPT");
    const card = openJobs(screen.getByRole("article", { name: "STEM OPT, Mar 1, 2027 – Feb 28, 2029" }));
    expect(
      within(card).getByText(
        "These 28 days between your OPT and STEM OPT aren't counted. If your OPT was extended while your STEM application was pending, extend your OPT end date so those days count. Ask your DSO.",
      ),
    ).toBeTruthy();
  });
});

describe("step 2: summary cards for STEM OPT", () => {
  const days = () => screen.getByRole("region", { name: "Unemployment days" });
  const standing = () => screen.getByRole("region", { name: "Where things stand" });
  const row = (label: string) => within(standing()).getByText(label).closest("div")!.querySelector("dd")!.textContent;

  it("known, from the paired OPT (the mockup, Mar 1, 2027): 72 of 150 used, 78 left", async () => {
    server.periods = [workedOpt, stemPeriod()];
    renderPage();
    await screen.findByRole("region", { name: "Unemployment days" });
    expect(days().textContent).toContain("72 of 150 used");
    expect(within(days()).getByText("78 left")).toBeTruthy();
    expect(within(days()).getByRole("img", { name: "43 days before STEM OPT and 29 days during STEM OPT, of 150" })).toBeTruthy();
    expect(days().textContent).toContain(
      "STEM OPT allows 150 days in total, including the 43 you used on OPT. Counting every day from Feb 1, 2026, weekends included.",
    );
    expect(row("Right now")).toBe("Not employed: the count is running");
    expect(row("Unemployment limit")).toBe("Not at risk");
    expect(row("STEM OPT ends")).toBe("Jan 31, 2029");
    // The STEM card is the current one, so it comes first.
    expect(screen.getAllByRole("article")[0]!.getAttribute("aria-label")).toBe("STEM OPT, Feb 1, 2027 – Jan 31, 2029");
  });

  it("known, from a typed number: counted from the STEM start", async () => {
    server.periods = [stemPeriod(43)];
    renderPage();
    await screen.findByRole("region", { name: "Unemployment days" });
    expect(days().textContent).toContain("72 of 150 used");
    expect(days().textContent).toContain(
      "STEM OPT allows 150 days in total, including the 43 you used on OPT. Counting every day from Feb 1, 2027, weekends included.",
    );
  });

  it("unknown (the second mockup): days used so far, 'Days left: unknown', and a way to add them", async () => {
    server.periods = [stemPeriod(null)];
    renderPage();
    await screen.findByRole("region", { name: "Unemployment days" });
    expect(days().textContent).toContain("29 days used on STEM OPT so far");
    expect(within(days()).getByText("Days left: unknown")).toBeTruthy();
    expect(days().textContent).not.toMatch(/of 150 used|\d+ left/);
    expect(days().textContent).toContain(
      "STEM OPT allows 150 days in total, including the days you used on OPT. Add your OPT days to see how many you have left.",
    );
    expect(row("Unemployment limit")).toBe("Unknown until you add your OPT days");
    expect(standing().textContent).not.toContain("Not at risk");

    // It leads to "Before STEM OPT", which holds both ways to add them.
    fireEvent.click(within(days()).getByRole("button", { name: "Add your OPT days" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(within(stemCard()).getByRole("region", { name: "Before STEM OPT" }));
  });

  it("unknown, but 141 STEM days by Jun 21, 2027: certainly at risk", async () => {
    vi.setSystemTime(new Date(2027, 5, 21, 10, 0));
    server.periods = [stemPeriod(null)];
    renderPage();
    await screen.findByRole("region", { name: "Unemployment days" });
    expect(row("Unemployment limit")).toBe("Limit at risk");
  });
});

describe("step 2: the STEM window nudge in 'Where things stand'", () => {
  // OPT Apr 1, 2026 to Mar 31, 2027, employed throughout: the window opens Dec 31, 2026.
  const steadyOpt = period("opt-2", "opt", "2026-04-01", "2027-03-31", [job("j", "Initech", "2026-04-01", null, 40)]);
  const NUDGE =
    "If your degree is STEM-eligible, you may be able to apply for the 24-month STEM OPT extension from Dec 31, 2026, 90 days before your OPT ends. Ask your DSO.";

  async function standingOn(day: Date, periods: AuthorizationPeriodWithJobs[]) {
    vi.setSystemTime(day);
    server.periods = periods;
    renderPage();
    return screen.findByRole("region", { name: "Where things stand" });
  }

  it("shows from the day the window opens, as a possibility, never a rule", async () => {
    const standing = await standingOn(new Date(2026, 11, 31, 10, 0), [steadyOpt]);
    expect(within(standing).getByText("STEM OPT window")).toBeTruthy();
    expect(within(standing).getByText("Open now")).toBeTruthy();
    expect(within(standing).getByText(NUDGE)).toBeTruthy();
  });

  it("not the day before the window opens", async () => {
    const standing = await standingOn(new Date(2026, 11, 30, 10, 0), [steadyOpt]);
    expect(within(standing).queryByText("STEM OPT window")).toBeNull();
  });

  it("not once a STEM period exists", async () => {
    const standing = await standingOn(new Date(2027, 0, 15, 10, 0), [steadyOpt, stemPeriod(null, "2027-04-01", "2029-03-31")]);
    expect(within(standing).queryByText("STEM OPT window")).toBeNull();
  });

  it("not after the OPT has ended", async () => {
    const standing = await standingOn(new Date(2027, 3, 1, 10, 0), [steadyOpt]);
    expect(within(standing).queryByText("STEM OPT window")).toBeNull();
  });
});

describe("bug fixes from Chrome testing", () => {
  const OPT_FROM_STEM_HINT = "Your OPT usually ends the day before STEM OPT starts. Check your EAD card.";

  it("1. 'Add your OPT days' scrolls to 'Before STEM OPT' (both choices are there) and opens no dialog", async () => {
    server.periods = [stemPeriod(null)];
    renderPage();
    const summary = await screen.findByRole("region", { name: "Unemployment days" });
    fireEvent.click(within(summary).getByRole("button", { name: "Add your OPT days" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const before = within(stemCard()).getByRole("region", { name: "Before STEM OPT" });
    expect(document.activeElement).toBe(before);
  });

  it("1 + 3. 'Add my OPT period' opens the Add dialog with OPT chosen, both dates empty, and the hint", async () => {
    server.periods = [stemPeriod(null)];
    renderPage();
    await screen.findByText("Before STEM OPT");
    fireEvent.click(within(stemCard()).getByRole("button", { name: "Add my OPT period" }));
    const add = screen.getByRole("dialog", { name: "Add a period" });
    expect(screen.queryByRole("dialog", { name: "Edit period" })).toBeNull();
    expect(within(add).getByText("OPT", { selector: ".auth-type" })).toBeTruthy(); // skips step 1
    // Neither date is guessed; the hint says where the end usually falls.
    expect(field(add, "Start date").value).toBe("");
    expect(field(add, "End date").value).toBe("");
    expect(within(add).getByText(OPT_FROM_STEM_HINT)).toBeTruthy();
    // A start date suggests an end, like every other path.
    fireEvent.change(field(add, "Start date"), { target: { value: "2026-02-01" } });
    expect(field(add, "End date").value).toBe("2027-01-31");
    expect(within(add).getByText("Check your EAD card. It can be shorter.")).toBeTruthy();
    expect(within(add).getByText(OPT_FROM_STEM_HINT)).toBeTruthy(); // the STEM hint stays
    mocked.createPeriod.mockResolvedValue(workedOpt);
    fireEvent.click(within(add).getByRole("button", { name: "Save period" }));
    await waitFor(() =>
      expect(mocked.createPeriod).toHaveBeenCalledWith({ type: "opt", startDate: "2026-02-01", endDate: "2027-01-31", note: null }),
    );
  });

  it("2. the edit dialog shows the type as plain text, and never sends a type", async () => {
    server.periods = [stemPeriod(null)];
    renderPage();
    await screen.findByText("Before STEM OPT");
    fireEvent.click(within(stemCard()).getByRole("button", { name: /^Edit Feb 1, 2027/ }));
    const edit = screen.getByRole("dialog", { name: "Edit period" });
    expect(within(edit).queryAllByRole("radio")).toHaveLength(0);
    expect(within(edit).getByText("Type")).toBeTruthy();
    expect(within(edit).getByText("STEM OPT").closest(".auth-type-readonly")).toBeTruthy();
    expect(within(edit).getByText("To change the type, delete this period and add a new one.")).toBeTruthy();
    mocked.updatePeriod.mockResolvedValue(stemPeriod(12));
    fireEvent.change(field(edit, PRIOR_LABEL), { target: { value: "12" } });
    fireEvent.click(within(edit).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.updatePeriod).toHaveBeenCalled());
    expect(mocked.updatePeriod.mock.calls[0]![1]).not.toHaveProperty("type");
  });

  it("4. soft warnings past 12 months (OPT) and 24 months (STEM), never at exactly, never blocking", async () => {
    server.periods = [];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add a period" }));
    const add = pickType("OPT");
    const OPT_WARNING = "OPT usually lasts 12 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.";
    const STEM_WARNING = "STEM OPT usually lasts 24 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.";

    fireEvent.change(field(add, "Start date"), { target: { value: "2026-02-01" } });
    fireEvent.change(field(add, "End date"), { target: { value: "2027-01-31" } }); // exactly 12 months
    expect(within(add).queryByText(OPT_WARNING)).toBeNull();
    fireEvent.change(field(add, "End date"), { target: { value: "2027-02-01" } });
    expect(within(add).getByText(OPT_WARNING)).toBeTruthy();
    mocked.createPeriod.mockResolvedValue(workedOpt);
    fireEvent.click(within(add).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ endDate: "2027-02-01" })));

    cleanup();
    mocked.createPeriod.mockClear();
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add a period" }));
    const stemAdd = pickType("STEM OPT");
    fireEvent.change(field(stemAdd, "Start date"), { target: { value: "2027-02-01" } });
    fireEvent.change(field(stemAdd, "End date"), { target: { value: "2029-01-31" } }); // exactly 24 months
    expect(within(stemAdd).queryByText(STEM_WARNING)).toBeNull();
    fireEvent.change(field(stemAdd, "End date"), { target: { value: "2029-02-01" } });
    expect(within(stemAdd).getByText(STEM_WARNING)).toBeTruthy();
    mocked.createPeriod.mockResolvedValue(stemPeriod());
    fireEvent.click(within(stemAdd).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ endDate: "2029-02-01" })));
  });
});

describe("job dates against the period (today Mar 1, 2027)", () => {
  // An OPT from Dec 22, 2025 to Dec 21, 2026.
  const opt2026 = period("opt-26", "opt", "2025-12-22", "2026-12-21");
  const OUTSIDE = "These dates are outside your OPT period (Dec 22, 2025 – Dec 21, 2026). Pick dates inside it.";
  const BEFORE_WARNING =
    "This job starts before your OPT start date (Dec 22, 2025). You can't work on OPT before the start date on your EAD card. If this is a typo, fix it.";

  async function openJobForm(target: AuthorizationPeriodWithJobs, label: string) {
    server.periods = [target];
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: label }));
    fireEvent.click(within(card).getByRole("button", { name: "+ Add job" }));
    return screen.getByRole("dialog", { name: "Add a job" });
  }
  function fill(dialog: HTMLElement, start: string, end: string | null) {
    fireEvent.change(field(dialog, "Employer"), { target: { value: "Micro" } });
    fireEvent.change(field(dialog, "Start date"), { target: { value: start } });
    if (end) fireEvent.change(field(dialog, "End date"), { target: { value: end } });
    else fireEvent.click(within(dialog).getByLabelText("I still work here"));
    fireEvent.change(field(dialog, "Hours a week"), { target: { value: "40" } });
    // "Related to my field of study" is ticked by default.
  }

  it("no overlap: the message with the real type and dates, and nothing is sent", async () => {
    const dialog = await openJobForm(opt2026, "OPT, Dec 22, 2025 – Dec 21, 2026");
    fill(dialog, "2027-03-30", "2027-04-10");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save job" }));
    expect(await within(dialog).findByText(OUTSIDE)).toBeTruthy();
    expect(mocked.createJob).not.toHaveBeenCalled();
  });

  it("shows the server's 422 message too (if the period changed meanwhile)", async () => {
    const { ApiRequestError } = await import("../lib/api");
    mocked.createJob.mockRejectedValue(new ApiRequestError(422, "job_outside_period", OUTSIDE));
    const dialog = await openJobForm(opt2026, "OPT, Dec 22, 2025 – Dec 21, 2026");
    fill(dialog, "2026-03-01", "2026-06-30");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save job" }));
    expect(await within(dialog).findByText(OUTSIDE)).toBeTruthy();
  });

  it("OPT: a job starting before the period gets the yellow warning, and still saves", async () => {
    const dialog = await openJobForm(opt2026, "OPT, Dec 22, 2025 – Dec 21, 2026");
    fill(dialog, "2025-11-01", "2026-01-15");
    expect(within(dialog).getByText(BEFORE_WARNING).classList.contains("field-warning")).toBe(true);
    mocked.createJob.mockResolvedValue(job("new", "Micro", "2025-11-01", "2026-01-15", 40));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(mocked.createJob).toHaveBeenCalledWith("opt-26", expect.objectContaining({ startDate: "2025-11-01" })));
  });

  it("no warning on the start date itself, for a job that only continues past the end, or on STEM OPT", async () => {
    let dialog = await openJobForm(opt2026, "OPT, Dec 22, 2025 – Dec 21, 2026");
    fill(dialog, "2025-12-22", null);
    expect(within(dialog).queryByText(BEFORE_WARNING)).toBeNull();
    fireEvent.change(field(dialog, "Start date"), { target: { value: "2026-11-01" } });
    expect(within(dialog).queryByText(BEFORE_WARNING)).toBeNull();
    cleanup();

    dialog = await openJobForm(stemPeriod(), "STEM OPT, Feb 1, 2027 – Jan 31, 2029");
    fill(dialog, "2026-12-01", null);
    expect(within(dialog).queryByText(/starts before your/)).toBeNull();
  });

  it("after saving, a job that starts before the period says only the days inside it count", async () => {
    server.periods = [{ ...opt2026, jobs: [job("early", "Micro", "2025-11-01", "2026-01-15", 40)] }];
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Dec 22, 2025 – Dec 21, 2026" }));
    expect(within(card).queryByText(/Starts before this period/)).toBeNull(); // copy audit: no counting explanation
  });

  it("a period edited around an existing job keeps the job, marked as not counted", async () => {
    server.periods = [{ ...opt2026, startDate: "2026-07-01", jobs: [job("old", "Micro", "2026-03-01", "2026-06-30", 40)] }];
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Jul 1 – Dec 21, 2026" }));
    expect(within(card).getByText("Outside this period's dates: not counted here.")).toBeTruthy();
  });
});

describe("step 3: 'Did you work during this period?' after adding a period (today Mar 1, 2027)", () => {
  // The worked example's OPT: Feb 1, 2026 to Jan 31, 2027, saved with no jobs.
  const savedOpt = period("opt-new", "opt", "2026-02-01", "2027-01-31");

  beforeEach(() => {
    mocked.createPeriod.mockImplementation(async (input: { type: AuthorizationPeriodWithJobs["type"]; startDate: string; endDate: string | null }) => {
      const created = { ...savedOpt, id: `p-${input.type}-${input.startDate}`, ...input, priorUnemploymentDays: null, jobs: [] };
      server.periods = [...server.periods, created];
      return created;
    });
    mocked.createJob.mockImplementation(async (periodId: string, input: Omit<EmploymentRecord, "id" | "createdAt" | "updatedAt">) => {
      const created = { ...input, id: `j-${input.employer}`, jobTitle: input.jobTitle ?? null, endDate: input.endDate ?? null, createdAt: "", updatedAt: "" } as EmploymentRecord;
      server.periods = server.periods.map((p) => (p.id === periodId ? { ...p, jobs: [...p.jobs, created] } : p));
      return created;
    });
  });

  async function addPeriodThroughForm(type: "OPT" | "STEM OPT", start: string, end: string) {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: server.periods.length ? "+ Add period" : "+ Add a period" }));
    const dialog = pickType(type);
    fireEvent.change(field(dialog, "Start date"), { target: { value: start } });
    fireEvent.change(field(dialog, "End date"), { target: { value: end } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save period" }));
  }
  const jobsStep = () => screen.findByRole("dialog", { name: "Did you work during this period?" });
  async function addJobInStep(employer: string, start: string, end: string, hours: string) {
    const form = await screen.findByRole("dialog", { name: "Add a job" });
    fireEvent.change(field(form, "Employer"), { target: { value: employer } });
    fireEvent.change(field(form, "Job title"), { target: { value: "Software engineer" } });
    fireEvent.change(field(form, "Start date"), { target: { value: start } });
    fireEvent.change(field(form, "End date"), { target: { value: end } });
    fireEvent.change(field(form, "Hours a week"), { target: { value: hours } });
    // "Related to my field of study" is ticked by default.
    fireEvent.click(within(form).getByRole("button", { name: "Save job" }));
  }
  const NO_JOBS_BLOCK = "Every day counts until you add the jobs you had. If you didn't work, this number is right.";

  it("shows after saving an OPT that has started: 'Period saved', Step 2 of 2, three choices, no Back", async () => {
    await addPeriodThroughForm("OPT", "2026-02-01", "2027-01-31");
    const step = await jobsStep();
    expect(within(step).getByText("Period saved · OPT · Feb 1, 2026 – Jan 31, 2027")).toBeTruthy();
    expect(within(step).queryByText(/Step \d of \d/)).toBeNull(); // no step numbers here
    expect(step.textContent).toContain("Days without a job count toward your 90 days. If you had a job, add it now.");
    const choices = within(step).getAllByRole("radio").map((r) => r.closest("label")!.textContent);
    expect(choices).toEqual([
      "Yes, I'll add my jobs nowOne at a time. You can add more later.",
      "No, I wasn't workingEvery day in this period counts.",
      "I'll add them laterEvery day counts until you add your jobs.",
    ]);
    expect(within(step).queryByRole("button", { name: "Back" })).toBeNull();
    expect((within(step).getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("not for a period that starts in the future: the dialog just closes", async () => {
    await addPeriodThroughForm("OPT", "2027-06-01", "2028-05-31");
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("also for a STEM OPT period that has started", async () => {
    await addPeriodThroughForm("STEM OPT", "2027-02-01", "2029-01-31");
    const step = await jobsStep();
    expect(within(step).getByText("Period saved · STEM OPT · Feb 1, 2027 – Jan 31, 2029")).toBeTruthy();
  });

  it.each([["No, I wasn't working"], ["I'll add them later"]])(
    "'%s' just closes the dialog, stores nothing more, and leaves the 'No jobs added yet' block",
    async (choice) => {
      await addPeriodThroughForm("OPT", "2026-02-01", "2027-01-31");
      const step = await jobsStep();
      fireEvent.click(within(step).getByLabelText(new RegExp(choice.replace(/'/g, "."))));
      fireEvent.click(within(step).getByRole("button", { name: "Continue" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(mocked.createJob).not.toHaveBeenCalled();
      expect(mocked.updatePeriod).not.toHaveBeenCalled();
      expect(mocked.saveSetup).not.toHaveBeenCalled();
      expect(await screen.findByText(NO_JOBS_BLOCK)).toBeTruthy();
    },
  );

  it("Yes: the job form in the dialog, then the list with a live total; two jobs make 43 of 90; Finish", async () => {
    await addPeriodThroughForm("OPT", "2026-02-01", "2027-01-31");
    const step = await jobsStep();
    fireEvent.click(within(step).getByLabelText(/Yes, I'll add my jobs now/));
    fireEvent.click(within(step).getByRole("button", { name: "Continue" }));

    const form = await screen.findByRole("dialog", { name: "Add a job" });
    expect(within(form).getByText("For your OPT · Feb 1, 2026 – Jan 31, 2027")).toBeTruthy();
    expect(form.textContent).not.toContain("Dogear counts only the days inside the period"); // copy audit
    await addJobInStep("Acme Co", "2026-03-02", "2026-06-30", "40");

    let list = await screen.findByRole("dialog", { name: "Your jobs in this period" });
    expect(within(list).getByText("Acme Co")).toBeTruthy();
    expect(within(list).queryByText(/Step \d of \d/)).toBeNull();
    await waitFor(() => expect(within(list).getByRole("region", { name: "With these jobs" }).textContent).toContain("244 of 90 days"));

    fireEvent.click(within(list).getByRole("button", { name: "+ Add another job" }));
    await addJobInStep("Globex", "2026-07-15", "2027-01-31", "25");
    list = await screen.findByRole("dialog", { name: "Your jobs in this period" });
    await waitFor(() => expect(within(list).getByRole("region", { name: "With these jobs" }).textContent).toContain("43 of 90 days"));
    expect(within(list).getAllByText("Counts as employed")).toHaveLength(2);

    fireEvent.click(within(list).getByRole("button", { name: "Finish" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(NO_JOBS_BLOCK)).toBeNull();
  });

  it("the same rules as the normal job form: no overlap is refused, with the real dates", async () => {
    await addPeriodThroughForm("OPT", "2026-02-01", "2027-01-31");
    const step = await jobsStep();
    fireEvent.click(within(step).getByLabelText(/Yes, I'll add my jobs now/));
    fireEvent.click(within(step).getByRole("button", { name: "Continue" }));
    await addJobInStep("Micro", "2027-03-30", "2027-04-10", "40");
    const form = screen.getByRole("dialog", { name: "Add a job" });
    expect(await within(form).findByText("These dates are outside your OPT period (Feb 1, 2026 – Jan 31, 2027). Pick dates inside it.")).toBeTruthy();
    expect(mocked.createJob).not.toHaveBeenCalled();
  });
});

describe("step 3: 'No jobs added yet' (the mockup: OPT Feb 1, 2026 to Jan 31, 2027, no jobs, today Mar 1, 2027)", () => {
  const noJobs = period("opt-empty", "opt", "2026-02-01", "2027-01-31");
  const OLD_RED = "Your entries show more than 90 days. Talk to your DSO now.";
  const NEW_RED = "Your entries show more than 90 days. If you had jobs, add them. If not, talk to your DSO now.";

  it("the block with the mockup's words; the number and 'Over the limit' stay; the new red line; the card's text", async () => {
    server.periods = [noJobs];
    renderPage();
    const days = await screen.findByRole("region", { name: "Unemployment days" });
    expect(days.textContent).toContain("365 of 90 used");
    expect(within(days).getByText("275 over")).toBeTruthy();
    const block = within(days).getByRole("region", { name: "No jobs added yet" });
    expect(block.textContent).toContain("Every day counts until you add the jobs you had. If you didn't work, this number is right.");
    const standing = screen.getByRole("region", { name: "Where things stand" });
    expect(within(standing).getByText("Over the limit")).toBeTruthy();
    expect(within(standing).getByText(NEW_RED)).toBeTruthy();
    // Jobs fold: the full-size card's empty row reads "Jobs None yet" (the summary block above says why it matters).
    expect(within(screen.getByRole("article")).getByText("None yet")).toBeTruthy();

    fireEvent.click(within(block).getByRole("button", { name: "Add my jobs" }));
    const form = screen.getByRole("dialog", { name: "Add a job" });
    expect(form).toBeTruthy();
  });

  it("gone once the period has a job, and the red line goes back to the usual text", async () => {
    server.periods = [{ ...noJobs, jobs: [job("j", "Acme Co", "2026-03-02", "2026-03-10", 40)] }];
    renderPage();
    const days = await screen.findByRole("region", { name: "Unemployment days" });
    expect(within(days).queryByRole("region", { name: "No jobs added yet" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Where things stand" })).getByText(OLD_RED)).toBeTruthy();
  });

  it("not for a period that has not started", async () => {
    server.periods = [period("future", "opt", "2027-06-01", "2028-05-31")];
    renderPage();
    const days = await screen.findByRole("region", { name: "Unemployment days" });
    expect(within(days).queryByRole("region", { name: "No jobs added yet" })).toBeNull();
  });

  it("also for a started STEM period with no jobs; the STEM card's Jobs row reads 'None yet'", async () => {
    server.periods = [stemPeriod(null)];
    renderPage();
    const days = await screen.findByRole("region", { name: "Unemployment days" });
    expect(within(days).getByRole("region", { name: "No jobs added yet" })).toBeTruthy();
    expect(within(stemCard()).getByText("None yet")).toBeTruthy();
  });
});

describe("firm length limit in the form", () => {
  const TOO_LONG_OPT = "That's longer than any OPT period we know of. Check the dates on your EAD card.";

  async function openAdd(type: "OPT" | "STEM OPT") {
    server.periods = [];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add a period" }));
    return pickType(type);
  }

  it("OPT over 24 months: the message, nothing sent; exactly 24 months saves (with the soft warning)", async () => {
    const add = await openAdd("OPT");
    fireEvent.change(field(add, "Start date"), { target: { value: "2026-02-01" } });
    fireEvent.change(field(add, "End date"), { target: { value: "2028-02-01" } });
    fireEvent.click(within(add).getByRole("button", { name: "Save period" }));
    expect(await within(add).findByText(TOO_LONG_OPT)).toBeTruthy();
    expect(mocked.createPeriod).not.toHaveBeenCalled();

    fireEvent.change(field(add, "End date"), { target: { value: "2028-01-31" } });
    expect(within(add).getByText("OPT usually lasts 12 months or less. Check your EAD card. If your DSO extended it for an H-1B (cap-gap), check your I-20 and keep your dates.")).toBeTruthy();
    mocked.createPeriod.mockResolvedValue(period("p", "opt", "2026-02-01", "2028-01-31"));
    fireEvent.click(within(add).getByRole("button", { name: "Save period" }));
    await waitFor(() => expect(mocked.createPeriod).toHaveBeenCalledWith(expect.objectContaining({ endDate: "2028-01-31" })));
  });

  it("STEM OPT over 36 months: refused, naming STEM OPT", async () => {
    const add = await openAdd("STEM OPT");
    fireEvent.change(field(add, "Start date"), { target: { value: "2027-02-01" } });
    fireEvent.change(field(add, "End date"), { target: { value: "2030-02-01" } });
    fireEvent.click(within(add).getByRole("button", { name: "Save period" }));
    expect(await within(add).findByText("That's longer than any STEM OPT period we know of. Check the dates on your EAD card.")).toBeTruthy();
    expect(mocked.createPeriod).not.toHaveBeenCalled();
  });
});

describe("item 2: the end date suggested for an OPT added before a STEM period (STEM starts Feb 1, 2027)", () => {
  async function openAddOptFromStem() {
    server.periods = [stemPeriod(null)];
    renderPage();
    await screen.findByText("Before STEM OPT");
    fireEvent.click(within(stemCard()).getByRole("button", { name: "Add my OPT period" }));
    return screen.getByRole("dialog", { name: "Add a period" });
  }

  it("is capped at the day before the STEM start when 12 months would reach it", async () => {
    const add = await openAddOptFromStem();
    fireEvent.change(field(add, "Start date"), { target: { value: "2026-03-01" } }); // 12 months: Feb 28, 2027
    expect(field(add, "End date").value).toBe("2027-01-31");
  });

  it("is left empty when the day before the STEM start falls before the start date", async () => {
    const add = await openAddOptFromStem();
    fireEvent.change(field(add, "Start date"), { target: { value: "2027-03-01" } });
    expect(field(add, "End date").value).toBe("");
  });

  it("never replaces an end date the person typed", async () => {
    const add = await openAddOptFromStem();
    fireEvent.change(field(add, "End date"), { target: { value: "2026-12-15" } });
    fireEvent.change(field(add, "Start date"), { target: { value: "2026-01-01" } });
    expect(field(add, "End date").value).toBe("2026-12-15");
  });

  it("the same cap applies when the OPT is added from + Add period with a STEM period on file", async () => {
    server.periods = [stemPeriod(null)];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add period" }));
    const add = pickType("OPT");
    fireEvent.change(field(add, "Start date"), { target: { value: "2026-03-01" } });
    expect(field(add, "End date").value).toBe("2027-01-31");
  });
});

describe("item 3: 'Related to my field of study' and why a job does not stop the count", () => {
  const RELATED_WARNING = "This job won't stop the count. Only work related to your field of study does. Ask your DSO if you're not sure.";
  const opt26 = (jobs: EmploymentRecord[]) => period("opt-a", "opt", "2026-10-01", "2027-09-30", jobs);

  it("is ticked by default in Add job; unticking shows the yellow line, and saving still works", async () => {
    server.periods = [opt26([])];
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Oct 1, 2026 – Sep 30, 2027" }));
    fireEvent.click(within(card).getByRole("button", { name: "+ Add job" }));
    const form = screen.getByRole("dialog", { name: "Add a job" });
    const related = within(form).getByLabelText("Related to my field of study") as HTMLInputElement;
    expect(related.checked).toBe(true);
    expect(within(form).queryByText(RELATED_WARNING)).toBeNull();
    fireEvent.click(related);
    expect(within(form).getByText(RELATED_WARNING).classList.contains("field-warning")).toBe(true);

    fireEvent.change(field(form, "Employer"), { target: { value: "Cafe" } });
    fireEvent.change(field(form, "Start date"), { target: { value: "2026-10-01" } });
    fireEvent.click(within(form).getByLabelText("I still work here"));
    fireEvent.change(field(form, "Hours a week"), { target: { value: "30" } });
    mocked.createJob.mockResolvedValue(job("cafe", "Cafe", "2026-10-01", null, 30));
    fireEvent.click(within(form).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(mocked.createJob).toHaveBeenCalledWith("opt-a", expect.objectContaining({ relatedToField: false })));
  });

  it("an existing job keeps its stored value when edited", async () => {
    server.periods = [opt26([{ ...job("j", "Cafe", "2026-10-01", null, 30), relatedToField: false }])];
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Oct 1, 2026 – Sep 30, 2027" }));
    fireEvent.click(within(card).getByRole("button", { name: "Edit Cafe" }));
    const form = screen.getByRole("dialog", { name: "Edit job" });
    expect((within(form).getByLabelText("Related to my field of study") as HTMLInputElement).checked).toBe(false);
    expect(within(form).getByText(RELATED_WARNING)).toBeTruthy();
  });

  it("the jobs step's form is ticked by default too", async () => {
    mocked.createPeriod.mockImplementation(async (input: { type: AuthorizationPeriodWithJobs["type"]; startDate: string; endDate: string | null }) => {
      const created = period("p-new", input.type, input.startDate, input.endDate);
      server.periods = [created];
      return created;
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add a period" }));
    const add = pickType("OPT");
    fireEvent.change(field(add, "Start date"), { target: { value: "2026-02-01" } });
    fireEvent.click(within(add).getByRole("button", { name: "Save period" }));
    const step = await screen.findByRole("dialog", { name: "Did you work during this period?" });
    fireEvent.click(within(step).getByLabelText(/Yes, I'll add my jobs now/));
    fireEvent.click(within(step).getByRole("button", { name: "Continue" }));
    const form = await screen.findByRole("dialog", { name: "Add a job" });
    expect((within(form).getByLabelText("Related to my field of study") as HTMLInputElement).checked).toBe(true);
  });

  it.each([
    ["a related 40-hour job", [job("a", "Acme", "2026-10-01", null, 40)], "Counts as employed"],
    ["not related", [{ ...job("a", "Acme", "2026-10-01", null, 40), relatedToField: false }], "Doesn't stop the count: not related to your field"],
    ["10 hours alone", [job("a", "Acme", "2026-10-01", null, 10)], "Doesn't stop the count: under 20 hours a week"],
    ["10 hours plus another 10", [job("a", "Acme", "2026-10-01", null, 10), job("b", "Bolt", "2026-10-01", null, 10)], "Counts with other jobs to reach 20 hours"],
    ["outside the period", [job("a", "Acme", "2026-01-01", "2026-06-30", 40)], "Doesn't stop the count: outside this period's dates"],
  ] as const)("OPT row tag: %s", async (_label, jobs, tag) => {
    server.periods = [opt26([...jobs])];
    renderPage();
    const card = openJobs(await screen.findByRole("article", { name: "OPT, Oct 1, 2026 – Sep 30, 2027" }));
    const row = within(card).getByText("Acme", { selector: "strong" }).closest("li")!;
    expect(within(row).getByText(tag)).toBeTruthy();
  });

  it.each([
    ["10 hours", job("a", "Acme", "2027-02-01", null, 10), "Doesn't stop the count: under 20 hours a week"],
    ["unpaid", { ...job("a", "Acme", "2027-02-01", null, 30), paid: false }, "Unpaid: may not count on STEM OPT"],
  ] as const)("STEM row tag: %s", async (_label, stemJob, tag) => {
    server.periods = [{ ...stemPeriod(null), jobs: [stemJob] }];
    renderPage();
    await screen.findByText("Before STEM OPT");
    const row = within(stemCard()).getByText("Acme", { selector: "strong" }).closest("li")!;
    expect(within(row).getByText(tag)).toBeTruthy();
  });
});
