// @vitest-environment happy-dom
// Home: greeting, Today, the OPT bar (both states and every edge), Closing
// soon. The clock is fixed at Sunday, Dec 27, 2026, 9:00 AM local time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import type { ApplicationListItem, AuthorizationPeriodWithJobs, CalendarResponse, EmploymentRecord } from "@dogear/shared";

vi.mock("../lib/api", async () => ({
  api: { getMe: vi.fn(), listApplications: vi.fn(), getCalendar: vi.fn(), getAuthorization: vi.fn(), createApplication: vi.fn(), getActivity: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { HomePage } from "./HomePage";

const mocked = api as unknown as Record<"getMe" | "listApplications" | "getCalendar" | "getAuthorization" | "getActivity", ReturnType<typeof vi.fn>>;
const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const stamp = "2026-12-01T00:00:00.000Z";

const job = (over: Partial<ApplicationListItem>): ApplicationListItem => ({
  id: "j1",
  company: "Acme",
  roleTitle: "Data Analyst",
  jobUrl: null,
  source: null,
  currentStatus: "applied",
  closedReason: null,
  nextFollowUpOn: null,
  closesOn: null,
  optFit: "unknown",
  sponsorship: "unknown",
  workAuthNote: null,
  linkedinCompanyUrl: null,
  notes: null,
  createdAt: stamp,
  updatedAt: stamp,
  lastActivityAt: local(26, 10),
  nextInterview: null,
  peopleCount: 0,
  ...over,
});
const period = (over: Partial<AuthorizationPeriodWithJobs> = {}): AuthorizationPeriodWithJobs => ({
  id: "p",
  type: "opt",
  startDate: "2026-12-16",
  endDate: "2027-12-15",
  note: null,
  priorUnemploymentDays: null,
  employer: null,
  workSchedule: null,
  createdAt: stamp,
  updatedAt: stamp,
  jobs: [],
  ...over,
});
const employment = (over: Partial<EmploymentRecord> = {}): EmploymentRecord => ({
  id: "e",
  employer: "Globex",
  jobTitle: null,
  startDate: "2026-12-20",
  endDate: null,
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  createdAt: stamp,
  updatedAt: stamp,
  ...over,
});
const emptyCalendar: CalendarResponse = { interviews: [], followUps: [], personFollowUps: [], events: [] };

type Setup = {
  name?: string | null;
  enabled?: boolean;
  jobs?: ApplicationListItem[];
  calendar?: Partial<CalendarResponse>;
  periods?: AuthorizationPeriodWithJobs[];
};

function ShowLocation() {
  const location = useLocation();
  return <p>{`At ${location.pathname} from ${(location.state as { from?: string } | null)?.from ?? "nowhere"}`}</p>;
}

function renderHome({ name = null, enabled = true, jobs = [], calendar = {}, periods = [] }: Setup = {}) {
  mocked.getMe.mockResolvedValue({ id: "u", email: null, profile: { name, targetRoles: [], authorizationEnabled: enabled, createdAt: stamp } });
  mocked.listApplications.mockResolvedValue({ applications: jobs, hasMore: false, nextCursor: null });
  mocked.getCalendar.mockResolvedValue({ ...emptyCalendar, ...calendar });
  mocked.getAuthorization.mockResolvedValue({ enabled, periods, setup: null });
  mocked.getActivity.mockResolvedValue({ jobs: [], interviews: [] });
  const router = createMemoryRouter(
    [
      { path: "/", element: <HomePage /> },
      { path: "/tracker", element: <ShowLocation /> },
      { path: "/tracker/:id", element: <ShowLocation /> },
      { path: "/authorization", element: <ShowLocation /> },
      { path: "/calendar", element: <ShowLocation /> },
    ],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const today = () => screen.findByRole("region", { name: "Today" });
const optBar = () => screen.queryByRole("region", { name: /^(OPT|STEM OPT)$/ });
const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
async function loaded() {
  await waitFor(() => expect(mocked.listApplications).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 27, 9, 0));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("greeting", () => {
  it("greets by the local hour and the first word of your name, with the date", async () => {
    renderHome({ name: "  Sam Rivera " });
    expect(await screen.findByRole("heading", { level: 1, name: "Good morning, Sam" })).toBeTruthy();
    expect(screen.getByText(/Sunday, Dec 27/)).toBeTruthy();
  });

  it("no name: just the greeting", async () => {
    renderHome();
    expect(await screen.findByRole("heading", { level: 1, name: "Good morning" })).toBeTruthy();
  });

  it("evening after 6 PM", async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 19, 30));
    renderHome({ name: "Sam" });
    expect(await screen.findByRole("heading", { level: 1, name: "Good evening, Sam" })).toBeTruthy();
  });

  it('"N things could use you today" counts every row, and is hidden at zero', async () => {
    const saved = [1, 2, 3, 4].map((n) => job({ id: `s${n}`, company: `Saved ${n}`, currentStatus: "saved", lastActivityAt: local(10 + n, 10) }));
    renderHome({ jobs: [...saved, job({ id: "f", nextFollowUpOn: "2026-12-24" })] });
    await loaded();
    expect(await screen.findByText(/5 things could use you today/)).toBeTruthy();
    cleanup();
    renderHome({ jobs: [job({ id: "f", nextFollowUpOn: "2026-12-27" })] });
    expect(await screen.findByText(/1 thing could use you today/)).toBeTruthy();
    cleanup();
    renderHome({ jobs: [job({})] });
    await loaded();
    expect(screen.queryByText(/could use you today/)).toBeNull();
  });
});

describe("Today", () => {
  it("shows each kind of row with its tag, title and muted line, in the approved order", async () => {
    renderHome({
      jobs: [
        job({ id: "late", company: "Acme", roleTitle: "Data Analyst", nextFollowUpOn: "2026-12-24" }),
        job({ id: "wait", company: "Contoso", roleTitle: "Data Analyst", currentStatus: "saved", lastActivityAt: local(21, 10) }),
      ],
      calendar: {
        interviews: [
          { id: "i1", applicationId: "nw", company: "Northwind Health", roleTitle: "Analyst", scheduledAt: local(28, 14), type: "technical", durationMinutes: null, linkOrLocation: null, notes: null },
        ],
        personFollowUps: [{ personId: "p1", name: "Dana Whitfield", status: "messaged", followUpOn: "2026-12-27", applicationId: "late", company: "Acme", roleTitle: "Data Analyst" }],
      },
    });
    const card = await today();
    await waitFor(() => expect(within(card).getAllByRole("link")).toHaveLength(4));
    const rows = within(card).getAllByRole("link").map(text);
    expect(rows).toEqual([
      "Follow-up Acme · Data Analyst Follow-up date was Dec 24",
      "Follow-up Dana Whitfield · Acme Follow-up date is today",
      "Interview Northwind Health · Analyst Tomorrow, 2:00 PM",
      "Waiting Contoso · Data Analyst Saved 6 days ago, not applied yet",
    ]);
  });

  it("an interview later today reads Today; one this morning is gone", async () => {
    renderHome({
      calendar: {
        interviews: [
          { id: "a", applicationId: "x", company: "Early Co", roleTitle: "Analyst", scheduledAt: local(27, 8), type: "other", durationMinutes: null, linkOrLocation: null, notes: null },
          { id: "b", applicationId: "y", company: "Late Co", roleTitle: "Analyst", scheduledAt: local(27, 15, 30), type: "other", durationMinutes: null, linkOrLocation: null, notes: null },
        ],
      },
    });
    const card = await today();
    await waitFor(() => expect(within(card).getAllByRole("link")).toHaveLength(1));
    expect(text(within(card).getByRole("link"))).toBe("Interview Late Co · Analyst Today, 3:30 PM");
  });

  it("a waiting job with a closing date says so", async () => {
    renderHome({ jobs: [job({ id: "w", company: "Contoso", currentStatus: "saved", lastActivityAt: local(20, 10), closesOn: "2026-12-31" })] });
    const card = await today();
    await waitFor(() => expect(within(card).getAllByRole("link")).toHaveLength(1));
    expect(text(within(card).getByRole("link"))).toContain("Saved 7 days ago · closes Dec 31"); // fix round 1: a verb in the right tense
  });

  it("every row opens its job with the from-Home marker", async () => {
    renderHome({ jobs: [job({ id: "late", nextFollowUpOn: "2026-12-24" })] });
    const card = await today();
    const link = await within(card).findByRole("link");
    expect(link.getAttribute("href")).toBe("/tracker/late");
    fireEvent.click(link);
    expect(await screen.findByText("At /tracker/late from home")).toBeTruthy();
  });

  it('"N more saved jobs" links to the Saved filter', async () => {
    const saved = [1, 2, 3, 4, 5].map((n) => job({ id: `s${n}`, company: `Saved ${n}`, currentStatus: "saved", lastActivityAt: local(10 + n, 10) }));
    renderHome({ jobs: saved });
    const card = await today();
    const more = await within(card).findByRole("link", { name: "2 more saved jobs" });
    expect(more.getAttribute("href")).toBe("/tracker?status=saved");
    expect(within(card).getAllByRole("link")).toHaveLength(4); // 3 rows and the link
  });
});

describe("OPT bar", () => {
  it("not working: days used and left, ticks at 60 and 80, the end date, the DSO line", async () => {
    renderHome({ periods: [period()] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    const bar = optBar()!;
    expect(text(bar)).toContain("12 of 90 unemployment days used · 78 left");
    expect(text(bar)).toContain("OPT ends Dec 15, 2027");
    expect(text(bar)).toContain("Every calendar day counts. This is an estimate, confirm with your DSO.");
    expect([...bar.querySelectorAll(".opt-bar-tick-label")].map((t) => t.textContent)).toEqual(["60", "80"]);
    expect(text(bar)).not.toContain("Working at");
  });

  it("not working with few days left: the warning word, not color alone", async () => {
    renderHome({ periods: [period({ startDate: "2026-10-07" })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(text(optBar())).toContain("82 of 90 unemployment days used · 8 left");
    expect(text(optBar())).toContain("Limit at risk");
  });

  it("working: the employer, the period end and days left, a plain bar, the quiet count, the short DSO line", async () => {
    renderHome({ periods: [period({ jobs: [employment()] })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    const bar = optBar()!;
    expect(text(bar)).toContain("Working at Globex");
    expect(text(bar)).toContain("OPT ends Dec 15, 2027 · 353 days left");
    expect(text(bar)).toContain("Unemployment days used so far: 4 of 90");
    expect(text(bar)).toContain("Estimate, confirm with your DSO.");
    expect(text(bar)).not.toContain("Every calendar day counts");
    expect(bar.querySelectorAll(".opt-bar-tick, .opt-bar-tick-label")).toHaveLength(0);
  });

  it("working at two: the first and how many more", async () => {
    renderHome({
      periods: [period({ jobs: [employment({ id: "a", employer: "Globex", hoursPerWeek: 10 }), employment({ id: "b", employer: "Initech", startDate: "2026-12-22", hoursPerWeek: 10 })] })],
    });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(text(optBar())).toContain("Working at Globex and 1 more");
  });

  it("STEM OPT with the days before it known: the 150 total and ticks at 120 and 140", async () => {
    renderHome({ periods: [period({ id: "s", type: "stem_opt", endDate: "2028-12-15", priorUnemploymentDays: 43 })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(text(optBar())).toContain("55 of 150 unemployment days used · 95 left");
    expect(text(optBar())).toContain("STEM OPT ends Dec 15, 2028");
    expect([...optBar()!.querySelectorAll(".opt-bar-tick-label")].map((t) => t.textContent)).toEqual(["120", "140"]);
  });

  it("STEM OPT with the days before it unknown: no total, no ticks, a link to Authorization", async () => {
    renderHome({ periods: [period({ id: "s", type: "stem_opt", endDate: "2028-12-15" })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(text(optBar())).toContain("12 days used on STEM OPT so far · days left unknown");
    expect(optBar()!.querySelectorAll(".opt-bar-tick-label")).toHaveLength(0);
    expect(within(optBar()!).getByRole("link", { name: "Open Authorization" }).getAttribute("href")).toBe("/authorization");
  });

  it("no end date saved: what is known, and a link to Authorization", async () => {
    renderHome({ periods: [period({ endDate: null })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(text(optBar())).toContain("12 of 90 unemployment days used · 78 left");
    expect(text(optBar())).toContain("No end date saved");
    expect(within(optBar()!).getByRole("link", { name: "Open Authorization" })).toBeTruthy();
  });

  it("hidden while the Authorization module is hidden (and its data is not even read)", async () => {
    renderHome({ enabled: false, periods: [period()] });
    await loaded();
    expect(optBar()).toBeNull();
    expect(mocked.getAuthorization).not.toHaveBeenCalled();
  });

  it("hidden outside any running period", async () => {
    renderHome({ periods: [period({ startDate: "2027-01-04", endDate: "2028-01-03" })] });
    await waitFor(() => expect(mocked.getAuthorization).toHaveBeenCalled());
    await loaded();
    expect(optBar()).toBeNull();
  });

  it("never shows counts of the fit answers", async () => {
    renderHome({ periods: [period()], jobs: [job({ optFit: "yes" }), job({ id: "j2", optFit: "no" })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(document.body.textContent).not.toMatch(/open to OPT|active jobs|unknown ·/i);
  });
});

describe("Closing soon", () => {
  it("chips for Saved jobs closing within a week, each opening its job", async () => {
    renderHome({
      jobs: [
        job({ id: "c1", company: "Contoso", currentStatus: "saved", closesOn: "2026-12-31" }),
        job({ id: "c2", company: "Fabrikam", currentStatus: "saved", closesOn: "2027-01-03" }),
        job({ id: "c3", company: "Too Late Co", currentStatus: "saved", closesOn: "2027-01-04" }),
        job({ id: "c4", company: "Applied Co", currentStatus: "applied", closesOn: "2026-12-30" }),
      ],
    });
    const section = await screen.findByRole("region", { name: "Closing soon" });
    const chips = within(section).getAllByRole("link");
    expect(chips.map(text)).toEqual(["Contoso · Dec 31", "Fabrikam · Jan 3"]);
    expect(chips[0]!.getAttribute("href")).toBe("/tracker/c1");
  });

  it("hidden when none", async () => {
    renderHome({ jobs: [job({})] });
    await loaded();
    expect(screen.queryByRole("region", { name: "Closing soon" })).toBeNull();
  });
});

describe("the page", () => {
  it("has no inline style attributes and never says deadline", async () => {
    renderHome({ name: "Sam", periods: [period()], jobs: [job({ id: "c1", company: "Contoso", currentStatus: "saved", closesOn: "2026-12-31", lastActivityAt: local(1, 10) })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(document.querySelectorAll("[style]")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/deadline/i);
  });

  it("phone order in the page: greeting, Today, OPT bar, Closing soon", async () => {
    renderHome({ periods: [period()], jobs: [job({ id: "c1", company: "Contoso", currentStatus: "saved", closesOn: "2026-12-31" })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    await screen.findByRole("region", { name: "Closing soon" });
    const order = [...document.querySelectorAll(".home-greeting, .home-today, .home-opt, .home-closing")].map((el) => el.className.split(" ")[0]);
    expect(order).toEqual(["home-greeting", "home-today", "home-opt", "home-closing"]);
  });
});

describe("answers to the slice B questions", () => {
  it('"N more in the Calendar" when more than 6 follow-ups and interviews are due', async () => {
    const followUps = (n: number) => Array.from({ length: n }, (_, i) => job({ id: `f${i}`, company: `Due ${i}`, nextFollowUpOn: `2026-12-${String(10 + i)}` }));
    renderHome({ jobs: followUps(7) });
    const card = await today();
    const more = await within(card).findByRole("link", { name: "1 more in the Calendar" });
    expect(more.getAttribute("href")).toBe("/calendar?view=agenda");
    cleanup();
    renderHome({ jobs: followUps(6) });
    const six = await today();
    await waitFor(() => expect(within(six).getAllByRole("link")).toHaveLength(6));
    expect(within(six).queryByText(/more in the Calendar/)).toBeNull();
  });

  it("no Add job button in the header; the Get started card's Add job opens Add a job", async () => {
    renderHome();
    const header = (await screen.findByRole("heading", { level: 1 })).closest("header")!;
    const card = await screen.findByRole("region", { name: "Get started" });
    expect(within(header).queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /\+ Add job/ })).toBeNull();
    const buttons = within(card).getAllByRole("button", { name: "Add job" });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.className).toContain("button-primary");
    fireEvent.click(buttons[0]!);
    expect(await screen.findByRole("dialog", { name: "Add a job" })).toBeTruthy();
  });
});

describe("new-user Home", () => {
  const getStarted = () => screen.queryByRole("region", { name: "Get started" });
  const steps = () => [...getStarted()!.querySelectorAll("li")].map((li) => ({ text: text(li), done: li.classList.contains("setup-step--done") }));

  it("Get started: no jobs, module on, nothing set up: two open steps, the Add job button and the Open link", async () => {
    renderHome();
    await waitFor(() => expect(getStarted()).not.toBeNull());
    await waitFor(() => expect(mocked.getAuthorization).toHaveBeenCalled());
    expect(steps()).toEqual([
      { text: "Add your first job Add job", done: false },
      { text: "Set up your work authorization Open", done: false },
    ]);
    const card = getStarted()!;
    expect(within(card).getAllByRole("button", { name: "Add job" })).toHaveLength(1);
    expect(within(card).getByRole("link", { name: "Open" }).getAttribute("href")).toBe("/authorization");
  });

  it("one job: step 1 is checked off (no button), step 2 still open", async () => {
    renderHome({ jobs: [job({})] });
    await waitFor(() => expect(getStarted()).not.toBeNull());
    await waitFor(() => expect(steps()[0]!.done).toBe(true));
    expect(steps()[0]!.text).toBe("Done: Add your first job");
    expect(within(getStarted()!).queryByRole("button", { name: "Add job" })).toBeNull();
    expect(steps()[1]).toEqual({ text: "Set up your work authorization Open", done: false });
  });

  it("authorization set up but no jobs: step 2 checked off", async () => {
    renderHome({ periods: [period()] });
    await waitFor(() => expect(getStarted()).not.toBeNull());
    await waitFor(() => expect(steps()[1]!.done).toBe(true));
    expect(steps()[1]!.text).toBe("Done: Set up your work authorization");
    expect(steps()[0]!.done).toBe(false);
  });

  it("module hidden: just step 1; and with a job, the card is gone", async () => {
    renderHome({ enabled: false });
    await waitFor(() => expect(getStarted()).not.toBeNull());
    expect(steps().map((st) => st.text)).toEqual(["Add your first job Add job"]);
    cleanup();
    renderHome({ enabled: false, jobs: [job({})] });
    await loaded();
    expect(getStarted()).toBeNull();
  });

  it("every visible step done: the card disappears", async () => {
    renderHome({ jobs: [job({})], periods: [period()] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(getStarted()).toBeNull();
  });

  it("Today: no jobs at all shows the dashed empty state; jobs with nothing due keep 'Nothing needs you today.'", async () => {
    renderHome();
    const card = await today();
    expect(await within(card).findByText("Follow-ups, interviews and saved jobs that need you will show up here.")).toBeTruthy();
    expect(card.querySelector(".home-ghost")).not.toBeNull();
    expect(within(card).queryByText("Nothing needs you today.")).toBeNull();
    cleanup();
    renderHome({ jobs: [job({})] });
    const withJobs = await today();
    expect(await within(withJobs).findByText("Nothing needs you today.")).toBeTruthy();
    expect(within(withJobs).queryByText(/will show up here/)).toBeNull();
  });

  const placeholder = () => screen.queryByRole("region", { name: "Unemployment days" });

  it("OPT placeholder: module on and no period ever set up: no number, an empty bar with no ticks, Set up, the DSO line", async () => {
    renderHome();
    await waitFor(() => expect(placeholder()).not.toBeNull());
    const card = placeholder()!;
    expect([...card.querySelectorAll("p, a")].map(text)).toEqual([
      "Unemployment days",
      "Set up",
      "Every calendar day counts. This is an estimate, confirm with your DSO.",
    ]);
    expect(within(card).getByRole("link", { name: "Set up" }).getAttribute("href")).toBe("/authorization");
    expect(card.querySelector(".opt-bar-track")).not.toBeNull();
    expect(card.querySelectorAll(".opt-bar-fill, .opt-bar-tick, .opt-bar-tick-label")).toHaveLength(0);
    expect(text(card)).not.toMatch(/\d/);
  });

  it("OPT placeholder: not with the module hidden, and not once a period exists (the approved bar rules apply)", async () => {
    renderHome({ enabled: false });
    await loaded();
    expect(placeholder()).toBeNull();
    cleanup();
    renderHome({ periods: [period()] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    expect(placeholder()).toBeNull();
    cleanup();
    // A period that has not started: no bar and no placeholder.
    renderHome({ periods: [period({ startDate: "2027-01-04", endDate: "2028-01-03" })] });
    await waitFor(() => expect(mocked.getAuthorization).toHaveBeenCalled());
    await loaded();
    expect(placeholder()).toBeNull();
    expect(optBar()).toBeNull();
  });

  it("a brand-new user sees greeting, Get started, the Today placeholder and the OPT placeholder, in that order, with no inline styles", async () => {
    renderHome();
    await waitFor(() => expect(placeholder()).not.toBeNull());
    await waitFor(() => expect(getStarted()).not.toBeNull());
    const order = [...document.querySelectorAll(".home-greeting, .home-start, .home-today, .home-opt, .home-closing")].map((el) => el.className.split(" ")[0]);
    expect(order).toEqual(["home-greeting", "home-start", "home-today", "home-opt"]);
    expect(document.querySelectorAll("[style]")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/deadline/i);
  });
});

describe("slice C: the Activity card on Home", () => {
  it("comes after the OPT bar in the page (phone order), before Closing soon", async () => {
    renderHome({ periods: [period()], jobs: [job({ id: "c1", company: "Contoso", currentStatus: "saved", closesOn: "2026-12-31" })] });
    await waitFor(() => expect(optBar()).not.toBeNull());
    await screen.findByRole("region", { name: "Activity" });
    await screen.findByRole("region", { name: "Closing soon" });
    const order = [...document.querySelectorAll(".home-greeting, .home-today, .home-opt, .home-activity, .home-closing")].map((el) => el.className.split(" ")[0]);
    expect(order).toEqual(["home-greeting", "home-today", "home-opt", "home-activity", "home-closing"]);
  });

  it("a brand-new user sees the ghost chart, with no Analytics link", async () => {
    renderHome();
    const card = await screen.findByRole("region", { name: "Activity" });
    await waitFor(() => expect(card.querySelector(".chart-baseline--dashed")).not.toBeNull());
    expect(within(card).queryByRole("link")).toBeNull();
  });
});

describe("focus keys (for returning focus after the drawer closes)", () => {
  it("Today rows and Closing soon chips carry a focus key", async () => {
    renderHome({ jobs: [job({ id: "f", nextFollowUpOn: "2026-12-24" }), job({ id: "c1", company: "Contoso", currentStatus: "saved", closesOn: "2026-12-31" })] });
    const card = await today();
    const row = await within(card).findAllByRole("link");
    expect(row[0]!.getAttribute("data-focus-key")).toMatch(/^today:/);
    const chips = await screen.findByRole("region", { name: "Closing soon" });
    expect(within(chips).getAllByRole("link")[0]!.getAttribute("data-focus-key")).toBe("closing:c1");
  });

  it("the greeting h1 can take focus from code (tabindex -1)", async () => {
    renderHome();
    expect((await screen.findByRole("heading", { level: 1 })).getAttribute("tabindex")).toBe("-1");
  });
});
