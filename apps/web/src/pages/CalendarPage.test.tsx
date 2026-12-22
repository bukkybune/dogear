// @vitest-environment happy-dom
// The Calendar page (mockups "Calendar · month view", "· agenda view",
// "· add event and colors"). Today is Tue, Dec 22, 2026, 10 am local time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type {
  AuthorizationResponse,
  CalendarCategory,
  CalendarEvent,
  CalendarResponse,
} from "@dogear/shared";

vi.mock("../lib/api", async () => ({
  api: {
    getCalendar: vi.fn(),
    listCalendarCategories: vi.fn(),
    createCalendarEvent: vi.fn(),
    updateCalendarEvent: vi.fn(),
    deleteCalendarEvent: vi.fn(),
    createCalendarCategory: vi.fn(),
    updateCalendarCategory: vi.fn(),
    deleteCalendarCategory: vi.fn(),
    updateApplication: vi.fn(),
    getAuthorization: vi.fn(),
  },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { ToastProvider } from "../lib/toast";
import { CalendarPage } from "./CalendarPage";

type Fn = ReturnType<typeof vi.fn>;
const mocked = api as unknown as Record<keyof typeof api, Fn>;

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const STAMP = "2026-12-01T00:00:00.000Z";

// --- An in-memory server --------------------------------------------------------
let server: {
  interviews: CalendarResponse["interviews"];
  followUps: CalendarResponse["followUps"];
  events: CalendarEvent[];
  categories: CalendarCategory[];
  authorization: AuthorizationResponse;
};
let nextId = 1;

const builtins = (): CalendarCategory[] => [
  { id: "cat-i", builtin: "interviews", name: null, color: "clay", eventCount: 0, createdAt: STAMP },
  { id: "cat-f", builtin: "follow_ups", name: null, color: "straw", eventCount: 0, createdAt: STAMP },
  { id: "cat-a", builtin: "authorization", name: null, color: "sage", eventCount: 0, createdAt: STAMP },
];
const own = (id: string, name: string, color: CalendarCategory["color"]): CalendarCategory => ({ id, builtin: null, name, color, eventCount: 0, createdAt: STAMP });
const ev = (id: string, title: string, date: string, time: string | null, categoryId: string | null = null): CalendarEvent => ({
  id,
  title,
  date,
  time,
  categoryId,
  note: null,
  createdAt: STAMP,
  updatedAt: STAMP,
});

// The mockups' sample data.
function mockupData() {
  server.interviews = [
    { id: "iv-hooli", applicationId: "app-hooli", company: "Hooli", roleTitle: "Software engineer", scheduledAt: at(2026, 12, 8, 10), type: "technical", durationMinutes: 60, linkOrLocation: null, notes: null },
    { id: "iv-umbrella", applicationId: "app-umbrella", company: "Umbrella", roleTitle: "Software engineer", scheduledAt: at(2026, 12, 24, 14), type: "technical", durationMinutes: 45, linkOrLocation: "https://meet.example/umbrella", notes: "Ask about the team" },
    { id: "iv-stark", applicationId: "app-stark", company: "Stark", roleTitle: "Software engineer", scheduledAt: at(2026, 12, 30, 11), type: "onsite", durationMinutes: 60, linkOrLocation: "Room 4B, 1 Main St", notes: null },
  ];
  server.followUps = [
    { applicationId: "app-initech-old", company: "Initech", roleTitle: "Data engineer", nextFollowUpOn: "2026-12-03", currentStatus: "applied", notes: null },
    { applicationId: "app-acme", company: "Acme", roleTitle: "Backend engineer", nextFollowUpOn: "2026-12-18", currentStatus: "applied", notes: null },
    { applicationId: "app-initech", company: "Initech", roleTitle: "Data engineer", nextFollowUpOn: "2026-12-23", currentStatus: "applied", notes: null },
    { applicationId: "app-globex", company: "Globex", roleTitle: "Product engineer", nextFollowUpOn: "2026-12-24", currentStatus: "screen", notes: "Recruiter said early January" },
    { applicationId: "app-wayne", company: "Wayne", roleTitle: "Platform engineer", nextFollowUpOn: "2026-12-28", currentStatus: "applied", notes: null },
  ];
  server.authorization = {
    enabled: true,
    setup: null,
    periods: [
      { id: "opt", type: "opt", startDate: "2026-01-02", endDate: "2027-01-01", note: null, priorUnemploymentDays: null, employer: null, workSchedule: null, createdAt: STAMP, updatedAt: STAMP, jobs: [] },
    ],
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 22, 10, 0));
  server = { interviews: [], followUps: [], events: [], categories: builtins(), authorization: { enabled: true, setup: null, periods: [] } };
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getCalendar.mockImplementation(async (from: string, to: string): Promise<CalendarResponse> => ({
    interviews: structuredClone(server.interviews),
    followUps: server.followUps.filter((f) => f.nextFollowUpOn >= from && f.nextFollowUpOn <= to),
    events: server.events.filter((e) => e.date >= from && e.date <= to),
  }));
  mocked.listCalendarCategories.mockImplementation(async () => ({
    categories: server.categories.map((c) => ({ ...c, eventCount: server.events.filter((e) => e.categoryId === c.id).length })),
  }));
  mocked.getAuthorization.mockImplementation(async () => structuredClone(server.authorization));
  mocked.createCalendarEvent.mockImplementation(async (input: Partial<CalendarEvent>) => {
    const e = { ...ev(`ev-${nextId++}`, input.title!, input.date!, input.time ?? null, input.categoryId ?? null), note: input.note ?? null };
    server.events.push(e);
    return e;
  });
  mocked.updateCalendarEvent.mockImplementation(async (id: string, input: Partial<CalendarEvent>) => {
    const e = server.events.find((x) => x.id === id)!;
    Object.assign(e, input);
    return e;
  });
  mocked.deleteCalendarEvent.mockImplementation(async (id: string) => {
    server.events = server.events.filter((e) => e.id !== id);
  });
  mocked.createCalendarCategory.mockImplementation(async (input: { name: string; color: CalendarCategory["color"] }) => {
    const c = own(`cat-${nextId++}`, input.name, input.color);
    server.categories.push(c);
    return c;
  });
  mocked.updateCalendarCategory.mockImplementation(async (id: string, input: Partial<CalendarCategory>) => {
    const c = server.categories.find((x) => x.id === id)!;
    Object.assign(c, input);
    return c;
  });
  mocked.deleteCalendarCategory.mockImplementation(async (id: string) => {
    server.categories = server.categories.filter((c) => c.id !== id);
    for (const e of server.events) if (e.categoryId === id) e.categoryId = null;
  });
  mocked.updateApplication.mockImplementation(async (id: string, input: { nextFollowUpOn: null }) => {
    if (input.nextFollowUpOn === null) server.followUps = server.followUps.filter((f) => f.applicationId !== id);
    return {};
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderPage(path = "/calendar") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/calendar", element: <ToastProvider><CalendarPage /></ToastProvider> },
      { path: "/tracker/:id", element: <p>Tracker page</p> },
      { path: "/authorization", element: <p>Authorization page</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const grid = () => screen.findByRole("table", { name: /December 2026|January 2027|November 2026/ });
const dayButton = (name: RegExp) => screen.getByRole("button", { name });
// The day's cell (its classes, number and chips); the chips are buttons of their own beside the day's button.
const dayCell = (name: RegExp) => dayButton(name).closest<HTMLElement>(".cal-day")!;
const dayPanel = () => screen.getByRole("region", { name: /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), / });

describe("month view: the grid", () => {
  it("December 2026: Sun Nov 29 to Sat Jan 2 (5 weeks), today outlined, past days shaded, other months faded", async () => {
    mockupData();
    renderPage();
    const table = await grid();
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
    expect(table.querySelectorAll(".cal-day-select")).toHaveLength(35);
    const today = dayButton(/^Tuesday, December 22, 2026/);
    expect(today.getAttribute("aria-current")).toBe("date");
    expect(dayCell(/^Tuesday, December 22, 2026/).textContent).toContain("Today");
    expect(dayCell(/^Monday, December 21, 2026/).className).toContain("cal-day-past");
    expect(dayCell(/^Wednesday, December 23, 2026/).className).not.toContain("cal-day-past");
    expect(dayCell(/^Sunday, November 29, 2026/).className).toContain("cal-day-outside");
    // The 1st of the next month carries its month ("Jan 1").
    expect(dayCell(/^Friday, January 1, 2027/).textContent).toContain("Jan 1");
  });

  it("chips with the mockup's words, colored by class (never a style attribute)", async () => {
    mockupData();
    renderPage();
    await grid();
    await waitFor(() => expect(dayCell(/^Thursday, December 24, 2026/).textContent).toContain("2 PM Umbrella"));
    const thu = dayCell(/^Thursday, December 24, 2026/);
    expect(thu.textContent).toContain("Globex");
    expect(dayCell(/^Tuesday, December 8, 2026/).textContent).toContain("10 AM Hooli");
    expect(dayCell(/^Friday, January 1, 2027/).textContent).toContain("OPT ends");
    expect(dayButton(/^Thursday, December 24, 2026/).getAttribute("aria-label")).toBe("Thursday, December 24, 2026, 2 items");
    const umbrella = within(thu).getByText("2 PM Umbrella");
    expect(umbrella.className).toContain("cal-c-clay");
    expect(within(thu).getByText("Globex").className).toContain("cal-c-straw");
    expect(within(dayCell(/^Friday, January 1, 2027/)).getByText("OPT ends").className).toContain("cal-chip-estimate");
    expect(document.querySelectorAll("[style]").length).toBe(0);
  });

  it("previous, next and Today move the month and ask for its weeks", async () => {
    renderPage();
    await grid();
    expect(mocked.getCalendar).toHaveBeenCalledWith("2026-11-29", "2027-01-02");
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(await screen.findByRole("heading", { name: "January 2027" })).toBeTruthy();
    await waitFor(() => expect(mocked.getCalendar).toHaveBeenCalledWith("2026-12-27", "2027-02-06"));
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(await screen.findByRole("heading", { name: "November 2026" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(await screen.findByRole("heading", { name: "December 2026" })).toBeTruthy();
    expect(dayPanel().getAttribute("aria-label")).toBe("Tue, Dec 22");
  });
});

describe("month view: the day panel", () => {
  it("today is selected first; clicking a day shows its items (interview, follow-up) with their links", async () => {
    mockupData();
    renderPage();
    await grid();
    expect(dayPanel().getAttribute("aria-label")).toBe("Tue, Dec 22");
    expect(within(dayPanel()).getByText("Nothing on this day.")).toBeTruthy();
    fireEvent.click(dayButton(/^Thursday, December 24, 2026/));
    const panel = dayPanel();
    expect(panel.getAttribute("aria-label")).toBe("Thu, Dec 24");
    expect(dayButton(/^Thursday, December 24, 2026/).getAttribute("aria-pressed")).toBe("true");
    expect(within(panel).getByText("Interview")).toBeTruthy();
    expect(panel.textContent).toContain("2:00 PM · 45 min");
    expect(panel.textContent).toContain("Software engineer · Technical");
    const links = within(panel).getAllByRole("link", { name: "Open in Tracker" });
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/tracker/app-umbrella", "/tracker/app-globex"]);
    expect(within(panel).getByRole("button", { name: "Mark done: Globex follow-up" })).toBeTruthy();
  });

  it("an authorization date says it is an estimate and links to Authorization; it has no edit", async () => {
    mockupData();
    renderPage();
    await grid();
    fireEvent.click(dayButton(/^Friday, January 1, 2027/));
    const panel = dayPanel();
    expect(within(panel).getByText("OPT period ends")).toBeTruthy();
    expect(panel.textContent).toContain("Estimate, confirm with your DSO");
    expect(within(panel).getByRole("link", { name: "Open Authorization" }).getAttribute("href")).toBe("/authorization");
    expect(within(panel).queryByRole("button", { name: /Edit/ })).toBeNull();
  });

  it("no authorization dates while the module is hidden", async () => {
    mockupData();
    server.authorization.enabled = false;
    renderPage();
    await grid();
    await waitFor(() => expect(dayCell(/^Thursday, December 24, 2026/).textContent).toContain("Globex"));
    expect(dayCell(/^Friday, January 1, 2027/).textContent).not.toContain("OPT ends");
    expect(screen.queryByText("Authorization dates (estimates)")).toBeNull();
  });

  it("Mark done clears the follow-up date and the follow-up leaves the calendar", async () => {
    mockupData();
    renderPage();
    await grid();
    fireEvent.click(dayButton(/^Thursday, December 24, 2026/));
    fireEvent.click(within(dayPanel()).getByRole("button", { name: "Mark done: Globex follow-up" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("app-globex", { nextFollowUpOn: null }));
    await waitFor(() => expect(dayCell(/^Thursday, December 24, 2026/).textContent).not.toContain("Globex"));
  });
});

describe("agenda view", () => {
  it("Overdue (missed follow-ups only), Today, This week, Later, next 60 days (the mockup)", async () => {
    mockupData();
    renderPage("/calendar?view=agenda");
    const agenda = await screen.findByRole("region", { name: "Agenda" });
    await waitFor(() => expect(within(agenda).getByRole("region", { name: "Overdue" })).toBeTruthy());
    const overdue = within(agenda).getByRole("region", { name: "Overdue" });
    expect(overdue.textContent).toContain("Missed follow-ups"); // mockup "agenda rows open a card"
    expect(within(overdue).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("Dec 3"),
      expect.stringContaining("Dec 18"),
    ]);
    // Rows show the role only; the rest is in the card.
    expect(overdue.textContent).toContain("Backend engineer");
    expect(overdue.textContent).not.toContain("days ago");
    expect(overdue.textContent).not.toContain("Hooli"); // a past interview is not overdue

    const today = within(agenda).getByRole("region", { name: "Today" });
    expect(today.textContent).toContain("Tue, Dec 22");
    expect(today.textContent).toContain("Nothing today.");

    const week = within(agenda).getByRole("region", { name: "This week" });
    expect(week.textContent).toContain("Dec 23 – 27");
    expect(within(week).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Wed 23.*Follow-up.*Initech.*Data engineer/),
      expect.stringMatching(/^Thu 242:00 PMInterviewUmbrellaSoftware engineer$/),
      expect.stringMatching(/^Thu 24.*Follow-up.*Globex/),
    ]);

    const later = within(agenda).getByRole("region", { name: "Later" });
    expect(later.textContent).toContain("Dec 28 onward");
    const rows = within(later).getAllByRole("listitem");
    expect(rows.map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Mon 28.*Wayne/),
      expect.stringMatching(/^Wed 3011:00 AMInterviewStarkSoftware engineer$/),
      expect.stringMatching(/^Fri Jan 1AuthorizationOPT endsEstimate$/),
    ]);
    // Rows open a card; the links moved into it. Only follow-ups keep Mark done on the row.
    for (const row of rows) expect(within(row).queryByRole("link")).toBeNull();
    expect(within(rows[0]!).getByRole("button", { name: "Mark done: Wayne follow-up" })).toBeTruthy();
    expect(within(rows[1]!).queryByRole("button", { name: /Mark done/ })).toBeNull();
    expect(within(rows[2]!).queryByRole("button", { name: /Mark done/ })).toBeNull();
  });

  it("updated mockup: no 'Coming up' title and no 'Next 60 days' note; the card starts with the first group heading", async () => {
    mockupData();
    renderPage("/calendar?view=agenda");
    const agenda = await screen.findByRole("region", { name: "Agenda" });
    await waitFor(() => expect(within(agenda).getByRole("region", { name: "Overdue" })).toBeTruthy());
    expect(agenda.textContent).not.toContain("Coming up");
    expect(agenda.textContent).not.toContain("Next 60 days");
    expect(within(agenda).queryByRole("heading", { level: 2 })).toBeNull();
    expect(agenda.firstElementChild!.querySelector("h3")!.textContent).toBe("Overdue");
  });

  it("asks for a range that ends 60 days ahead", async () => {
    renderPage("/calendar?view=agenda");
    await screen.findByRole("region", { name: "Agenda" });
    await waitFor(() => expect(mocked.getCalendar).toHaveBeenCalledWith("2026-01-17", "2027-02-20"));
  });

  it("Mark done from Overdue removes the row", async () => {
    mockupData();
    renderPage("/calendar?view=agenda");
    const overdue = await screen.findByRole("region", { name: "Overdue" });
    fireEvent.click(within(overdue).getByRole("button", { name: "Mark done: Acme follow-up" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Overdue" }).textContent).not.toContain("Acme"));
  });

  it("the view toggle switches between Month and Agenda", async () => {
    renderPage();
    await grid();
    const toggle = screen.getByRole("group", { name: "View" });
    expect(within(toggle).getByRole("button", { name: "Month" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(toggle).getByRole("button", { name: "Agenda" }));
    expect(await screen.findByRole("region", { name: "Agenda" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("own events", () => {
  async function openAdd() {
    fireEvent.click(screen.getByRole("button", { name: "+ Add event" }));
    return screen.getByRole("dialog", { name: "Add event" });
  }
  // A field's label also holds its error message once one shows, so match its start.
  const input = (dialog: HTMLElement, label: string) => within(dialog).getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement;

  it("add: title, date, time, category, note; it shows on its day", async () => {
    const NETWORKING = "6f1c2b9e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";
    server.categories.push(own(NETWORKING, "Networking", "blue"));
    renderPage();
    await grid();
    const dialog = await openAdd();
    expect(input(dialog, "Date").value).toBe("2026-12-22"); // the selected day
    fireEvent.change(input(dialog, "Title"), { target: { value: "Coffee chat with Dana" } });
    fireEvent.change(input(dialog, "Date"), { target: { value: "2026-12-29" } });
    expect(within(dialog).getByRole("switch", { name: "Has a time" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.change(input(dialog, "Time"), { target: { value: "10:00" } });
    await waitFor(() => expect(within(dialog).getByRole("option", { name: "Networking" })).toBeTruthy());
    fireEvent.change(within(dialog).getByLabelText("Category"), { target: { value: NETWORKING } });
    fireEvent.change(within(dialog).getByLabelText("Note (optional)"), { target: { value: "Bring questions" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save event" }));
    await waitFor(() =>
      expect(mocked.createCalendarEvent).toHaveBeenCalledWith({
        title: "Coffee chat with Dana",
        date: "2026-12-29",
        time: "10:00",
        categoryId: NETWORKING,
        note: "Bring questions",
      }),
    );
    await waitFor(() => expect(dayCell(/^Tuesday, December 29, 2026/).textContent).toContain("10 AM Coffee chat with Dana"));
    expect(within(dayCell(/^Tuesday, December 29, 2026/)).getByText("10 AM Coffee chat with Dana").className).toContain("cal-c-blue");
  });

  it("an all-day event: 'Has a time' off sends no time; a blank title is refused", async () => {
    renderPage();
    await grid();
    const dialog = await openAdd();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save event" }));
    expect(await within(dialog).findByText("Enter a title.")).toBeTruthy();
    expect(mocked.createCalendarEvent).not.toHaveBeenCalled();
    fireEvent.change(input(dialog, "Title"), { target: { value: "Career fair" } });
    fireEvent.click(within(dialog).getByRole("switch", { name: "Has a time" }));
    expect(input(dialog, "Time").disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Save event" }));
    await waitFor(() =>
      expect(mocked.createCalendarEvent).toHaveBeenCalledWith({ title: "Career fair", date: "2026-12-22", time: null, categoryId: null, note: null }),
    );
  });

  it("'+ Add event on this day' starts on the selected day", async () => {
    renderPage();
    await grid();
    fireEvent.click(dayButton(/^Wednesday, December 30, 2026/));
    fireEvent.click(within(dayPanel()).getByRole("button", { name: "+ Add event on this day" }));
    expect(input(screen.getByRole("dialog", { name: "Add event" }), "Date").value).toBe("2026-12-30");
  });

  it("edit and delete an own event from the day panel; no category is stone", async () => {
    server.events = [ev("e1", "Career fair", "2026-12-22", null)];
    renderPage();
    await grid();
    await waitFor(() => expect(within(dayPanel()).getByText("Career fair")).toBeTruthy());
    expect(within(dayCell(/^Tuesday, December 22, 2026/)).getByText("Career fair").className).toContain("cal-c-stone");
    fireEvent.click(within(dayPanel()).getByRole("button", { name: "Edit Career fair" }));
    const dialog = screen.getByRole("dialog", { name: "Edit event" });
    fireEvent.change(input(dialog, "Title"), { target: { value: "Spring career fair" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save event" }));
    await waitFor(() => expect(mocked.updateCalendarEvent).toHaveBeenCalledWith("e1", expect.objectContaining({ title: "Spring career fair" })));
    await waitFor(() => expect(within(dayPanel()).getByText("Spring career fair")).toBeTruthy());

    fireEvent.click(within(dayPanel()).getByRole("button", { name: "Edit Spring career fair" }));
    const again = screen.getByRole("dialog", { name: "Edit event" });
    fireEvent.click(within(again).getByRole("button", { name: "Delete event" }));
    fireEvent.click(within(again).getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(mocked.deleteCalendarEvent).toHaveBeenCalledWith("e1"));
    await waitFor(() => expect(within(dayPanel()).queryByText("Spring career fair")).toBeNull());
  });

  it("interviews and follow-ups have no Edit here (they are edited in the Tracker)", async () => {
    mockupData();
    renderPage();
    await grid();
    fireEvent.click(dayButton(/^Thursday, December 24, 2026/));
    expect(within(dayPanel()).queryByRole("button", { name: /^Edit/ })).toBeNull();
  });
});

describe("Calendar colors", () => {
  async function openColors() {
    fireEvent.click(await screen.findByRole("button", { name: "Calendar colors" }));
    return screen.getByRole("dialog", { name: "Calendar colors" });
  }
  const row = (dialog: HTMLElement, name: string) =>
    within(dialog).getAllByRole("listitem").find((li) => li.querySelector(".cal-cat-name")?.textContent === name)!;

  it("built-ins: 'Built in', Change color only, never Rename or Delete; picking a swatch recolors everywhere", async () => {
    mockupData();
    renderPage();
    await grid();
    const dialog = await openColors();
    const interviews = row(dialog, "Interviews");
    expect(interviews.textContent).toContain("Built in");
    expect(row(dialog, "Authorization dates").textContent).toContain("Built in, estimates");
    for (const name of ["Interviews", "Follow-ups", "Authorization dates"]) {
      expect(within(row(dialog, name)).queryByRole("button", { name: /^Rename/ })).toBeNull();
      expect(within(row(dialog, name)).queryByRole("button", { name: /^Delete/ })).toBeNull();
    }
    fireEvent.click(within(interviews).getByRole("button", { name: "Change color for Interviews" }));
    const picker = within(dialog).getByRole("radiogroup", { name: "Color for Interviews" });
    const swatches = within(picker).getAllByRole("radio");
    expect(swatches.map((s) => s.getAttribute("aria-label"))).toEqual(["Clay", "Straw", "Sage", "Blue", "Lilac", "Peach", "Rose", "Stone"]);
    expect(within(picker).getByRole("radio", { name: "Clay" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(picker).getByRole("radio", { name: "Lilac" }));
    await waitFor(() => expect(mocked.updateCalendarCategory).toHaveBeenCalledWith("cat-i", { color: "lilac" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(within(dayCell(/^Thursday, December 24, 2026/)).getByText("2 PM Umbrella").className).toContain("cal-c-lilac"));
    expect(screen.getByText("Interviews").closest("li")!.querySelector(".cal-swatch")!.className).toContain("cal-c-lilac");
  });

  it("own categories: add, rename, recolor", async () => {
    renderPage();
    await grid();
    const dialog = await openColors();
    fireEvent.click(within(dialog).getByRole("button", { name: "+ New category" }));
    fireEvent.change(within(dialog).getByLabelText("Category name"), { target: { value: "Networking" } });
    fireEvent.click(within(within(dialog).getByRole("radiogroup", { name: "Color for the new category" })).getByRole("radio", { name: "Blue" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add category" }));
    await waitFor(() => expect(mocked.createCalendarCategory).toHaveBeenCalledWith({ name: "Networking", color: "blue" }));
    await waitFor(() => expect(row(dialog, "Networking").textContent).toContain("Yours"));

    fireEvent.click(within(row(dialog, "Networking")).getByRole("button", { name: "Rename Networking" }));
    fireEvent.change(within(dialog).getByLabelText("New name for Networking"), { target: { value: "Coffee chats" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(mocked.updateCalendarCategory).toHaveBeenCalledWith(expect.any(String), { name: "Coffee chats" }));
    await waitFor(() => expect(row(dialog, "Coffee chats")).toBeTruthy());

    fireEvent.click(within(row(dialog, "Coffee chats")).getByRole("button", { name: "Change color for Coffee chats" }));
    fireEvent.click(within(within(dialog).getByRole("radiogroup", { name: "Color for Coffee chats" })).getByRole("radio", { name: "Rose" }));
    await waitFor(() => expect(mocked.updateCalendarCategory).toHaveBeenCalledWith(expect.any(String), { color: "rose" }));
  });

  it("delete: with events it asks first and they become 'No category'; without events it goes at once", async () => {
    server.categories.push(own("cat-n", "Networking", "blue"), own("cat-p", "Personal", "stone"));
    server.events = [ev("e1", "Coffee chat", "2026-12-22", "10:00", "cat-n")];
    renderPage();
    await grid();
    const dialog = await openColors();
    await waitFor(() => expect(row(dialog, "Networking")).toBeTruthy());

    fireEvent.click(within(row(dialog, "Personal")).getByRole("button", { name: "Delete Personal" }));
    await waitFor(() => expect(mocked.deleteCalendarCategory).toHaveBeenCalledWith("cat-p"));

    fireEvent.click(within(row(dialog, "Networking")).getByRole("button", { name: "Delete Networking" }));
    expect(mocked.deleteCalendarCategory).not.toHaveBeenCalledWith("cat-n");
    expect(dialog.textContent).toContain("Delete Networking? Its 1 event will have no category.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete category" }));
    await waitFor(() => expect(mocked.deleteCalendarCategory).toHaveBeenCalledWith("cat-n"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(within(dayCell(/^Tuesday, December 22, 2026/)).getByText("10 AM Coffee chat").className).toContain("cal-c-stone"));
  });

  it("shows the API's message when a name is taken", async () => {
    const { ApiRequestError } = await import("../lib/api-client");
    mocked.createCalendarCategory.mockRejectedValueOnce(
      new ApiRequestError(409, "category_exists", "You already have a category with that name."),
    );
    renderPage();
    await grid();
    const dialog = await openColors();
    fireEvent.click(within(dialog).getByRole("button", { name: "+ New category" }));
    fireEvent.change(within(dialog).getByLabelText("Category name"), { target: { value: "Interviews" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add category" }));
    expect(await within(dialog).findByText("You already have a category with that name.")).toBeTruthy();
  });
});

// --- Agenda rows open a card beside the row ----------------------------------------
describe("agenda: rows open a card", () => {
  const rowOf = (text: string) => screen.getAllByRole("listitem").find((li) => li.classList.contains("cal-tile") && li.textContent!.includes(text))!;
  const tileButton = (text: string) => rowOf(text).querySelector<HTMLButtonElement>(".cal-tile-main")!;
  async function openAgenda() {
    mockupData();
    renderPage("/calendar?view=agenda");
    await screen.findByRole("region", { name: "Overdue" });
  }
  const card = () => screen.getByRole("dialog");

  it("each row is one button tile; Mark done is the only other control, on follow-up rows", async () => {
    await openAgenda();
    const tiles = document.querySelectorAll(".cal-tile");
    expect(tiles.length).toBeGreaterThan(5);
    for (const tile of tiles) {
      const buttons = within(tile as HTMLElement).getAllByRole("button");
      expect(buttons[0]!.className).toContain("cal-tile-main");
      expect(buttons[0]!.getAttribute("aria-haspopup")).toBe("dialog");
      expect(buttons[0]!.getAttribute("aria-expanded")).toBe("false");
      expect(buttons.slice(1).every((b) => b.textContent === "Mark done")).toBe(true);
    }
  });

  it("interview card: pill, company, role, full date and time range, Type, Where (a link), Notes, Open in Tracker", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Umbrella"));
    const c = card();
    expect(c.getAttribute("aria-labelledby")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Umbrella" })).toBe(c);
    expect(c.getAttribute("aria-modal")).toBeNull(); // non-modal, no backdrop
    expect(c.textContent).toContain("Interview");
    expect(c.textContent).toContain("Software engineer");
    expect(c.textContent).toContain("Thursday, Dec 24, 2026 · 2:00 – 2:45 PM");
    const field = (term: string) => [...c.querySelectorAll("dt")].find((dt) => dt.textContent === term)?.nextElementSibling;
    expect(field("Type")!.textContent).toBe("Technical");
    const where = within(field("Where") as HTMLElement).getByRole("link", { name: "https://meet.example/umbrella" });
    expect(where.getAttribute("href")).toBe("https://meet.example/umbrella");
    expect(where.getAttribute("target")).toBe("_blank");
    expect(where.getAttribute("rel")).toBe("noopener noreferrer");
    expect(field("Notes")!.textContent).toBe("Ask about the team");
    expect(within(c).getByRole("link", { name: "Open in Tracker" }).getAttribute("href")).toBe("/tracker/app-umbrella");
    // Focus moved into the card; the tile shows it is open.
    expect(c.contains(document.activeElement)).toBe(true);
    expect(rowOf("Umbrella").className).toContain("cal-tile-open");
    expect(tileButton("Umbrella").getAttribute("aria-expanded")).toBe("true");
  });

  it("Where: an address stays plain text; only rows with a value show", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Stark"));
    const c = card();
    const terms = [...c.querySelectorAll("dt")].map((dt) => dt.textContent);
    expect(terms).toEqual(["Type", "Where"]); // no notes
    expect(c.textContent).toContain("Room 4B, 1 Main St");
    expect(within(c).queryByRole("link", { name: /Room 4B/ })).toBeNull();
  });

  it("Where: a javascript: value stays plain text, never a link", async () => {
    mockupData();
    server.interviews[1]!.linkOrLocation = "javascript:alert(1)";
    renderPage("/calendar?view=agenda");
    await screen.findByRole("region", { name: "Overdue" });
    fireEvent.click(tileButton("Umbrella"));
    const c = card();
    expect(c.textContent).toContain("javascript:alert(1)");
    expect([...c.querySelectorAll("a")].some((a) => (a.getAttribute("href") ?? "").toLowerCase().startsWith("javascript"))).toBe(false);
    expect(within(c).queryByRole("link", { name: "javascript:alert(1)" })).toBeNull();
  });

  it("follow-up card: pill, company, role, full date, Status, Notes; Mark done (closes the card) and Open in Tracker", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Globex"));
    const c = card();
    expect(c.textContent).toContain("Follow-up");
    expect(c.textContent).toContain("Product engineer");
    expect(c.textContent).toContain("Thursday, Dec 24, 2026");
    const field = (term: string) => [...c.querySelectorAll("dt")].find((dt) => dt.textContent === term)?.nextElementSibling;
    expect(field("Status")!.textContent).toBe("Screen");
    expect(field("Notes")!.textContent).toBe("Recruiter said early January");
    expect(within(c).getByRole("link", { name: "Open in Tracker" }).getAttribute("href")).toBe("/tracker/app-globex");
    fireEvent.click(within(c).getByRole("button", { name: "Mark done: Globex follow-up" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("app-globex", { nextFollowUpOn: null }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("Globex follow-up marked done.")).toBeTruthy();
  });

  it("overdue card has the Overdue pill", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Acme"));
    expect(card().querySelector(".cal-tag-overdue")!.textContent).toBe("Overdue");
    expect(card().textContent).toContain("Friday, Dec 18, 2026");
  });

  it("authorization card: pill, title, full date, the estimate line, Open Authorization", async () => {
    await openAgenda();
    fireEvent.click(tileButton("OPT ends"));
    const c = screen.getByRole("dialog", { name: "OPT period ends" });
    expect(c.textContent).toContain("Authorization");
    expect(c.textContent).toContain("Friday, Jan 1, 2027");
    // Mockup: subtitle "Authorization dates", the estimate line as a Note row, Open Authorization as the main button.
    expect(c.querySelector(".cal-card-sub")!.textContent).toBe("Authorization dates");
    const note = [...c.querySelectorAll("dt")].find((dt) => dt.textContent === "Note")!.nextElementSibling!;
    expect(note.textContent).toBe("Estimate, confirm with your DSO");
    const open = within(c).getByRole("link", { name: "Open Authorization" });
    expect(open.getAttribute("href")).toBe("/authorization");
    expect(open.className).toContain("button-primary");
  });

  it("own event card keeps Edit and Delete", async () => {
    mockupData();
    server.events = [{ ...ev("e1", "Coffee chat", "2026-12-29", "10:00"), note: "Bring questions" }];
    renderPage("/calendar?view=agenda");
    await screen.findByRole("region", { name: "Overdue" });
    fireEvent.click(tileButton("Coffee chat"));
    const c = screen.getByRole("dialog", { name: "Coffee chat" });
    expect(c.textContent).toContain("Tuesday, Dec 29, 2026 · 10:00 AM");
    expect(c.textContent).toContain("Bring questions");
    fireEvent.click(within(c).getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("dialog", { name: "Edit event" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog", { name: "Edit event" })).getByRole("button", { name: "Cancel" }));
    fireEvent.click(tileButton("Coffee chat"));
    const again = screen.getByRole("dialog", { name: "Coffee chat" });
    fireEvent.click(within(again).getByRole("button", { name: "Delete" }));
    fireEvent.click(within(again).getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(mocked.deleteCalendarEvent).toHaveBeenCalledWith("e1"));
  });

  it("Esc closes it and focus returns to the row", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Umbrella"));
    expect(card()).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(tileButton("Umbrella"));
    expect(rowOf("Umbrella").className).not.toContain("cal-tile-open");
  });

  it("the × button (labelled Close) closes it", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Umbrella"));
    fireEvent.click(within(card()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(tileButton("Umbrella"));
  });

  it("a click outside closes it; a click inside does not", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Umbrella"));
    fireEvent.click(card().querySelector("h2")!);
    expect(screen.queryByRole("dialog")).toBeTruthy();
    fireEvent.click(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("clicking another row moves the card there (one card at a time)", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Umbrella"));
    fireEvent.click(tileButton("Stark"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Stark" })).toBeTruthy();
    expect(rowOf("Umbrella").className).not.toContain("cal-tile-open");
    expect(rowOf("Stark").className).toContain("cal-tile-open");
  });

  it("Mark done on a row does not open the card", async () => {
    await openAgenda();
    fireEvent.click(within(rowOf("Wayne")).getByRole("button", { name: "Mark done: Wayne follow-up" }));
    await waitFor(() => expect(mocked.updateApplication).toHaveBeenCalledWith("app-wayne", { nextFollowUpOn: null }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("month view: chips select their day (no card)", () => {
  it("clicking a chip selects its day and shows it in the day panel; no card opens", async () => {
    mockupData();
    renderPage();
    await grid();
    const cell = dayCell(/^Thursday, December 24, 2026/);
    await waitFor(() => expect(within(cell).getByText("2 PM Umbrella")).toBeTruthy());
    fireEvent.click(within(cell).getByText("2 PM Umbrella"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(dayPanel().getAttribute("aria-label")).toBe("Thu, Dec 24");
    expect(dayButton(/^Thursday, December 24, 2026/).getAttribute("aria-pressed")).toBe("true");
    // The day panel keeps its links.
    expect(within(dayPanel()).getAllByRole("link", { name: "Open in Tracker" })).toHaveLength(2);
  });

  it("chips are not buttons and not tab stops; each day keeps one button", async () => {
    mockupData();
    renderPage();
    const table = await grid();
    await waitFor(() => expect(within(dayCell(/^Thursday, December 24, 2026/)).getByText("Globex")).toBeTruthy());
    expect(table.querySelectorAll("button.cal-chip")).toHaveLength(0);
    expect(table.querySelectorAll(".cal-chip[tabindex]")).toHaveLength(0);
    expect(within(table).getAllByRole("button")).toHaveLength(35);
    for (const chip of table.querySelectorAll(".cal-chip")) expect(chip.closest("[aria-hidden='true']")).toBeTruthy();
  });

  it("clicking anywhere in a day cell selects it", async () => {
    mockupData();
    renderPage();
    await grid();
    fireEvent.click(dayCell(/^Wednesday, December 30, 2026/));
    expect(dayPanel().getAttribute("aria-label")).toBe("Wed, Dec 30");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});


describe("cards follow the mockup's buttons", () => {
  const rowOf = (text: string) => screen.getAllByRole("listitem").find((li) => li.classList.contains("cal-tile") && li.textContent!.includes(text))!;
  const tileButton = (text: string) => rowOf(text).querySelector<HTMLButtonElement>(".cal-tile-main")!;
  async function openAgenda() {
    mockupData();
    renderPage("/calendar?view=agenda");
    await screen.findByRole("region", { name: "Overdue" });
  }

  it("interview: Open in Tracker is the main (filled) button; × is a labelled bordered button", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Umbrella"));
    const c = screen.getByRole("dialog");
    expect(within(c).getByRole("link", { name: "Open in Tracker" }).className).toContain("button-primary");
    expect(within(c).getByRole("button", { name: "Close" }).className).toContain("cal-card-close");
  });

  it("follow-up: Mark done is the main button, Open in Tracker the second", async () => {
    await openAgenda();
    fireEvent.click(tileButton("Globex"));
    const c = screen.getByRole("dialog");
    expect(within(c).getByRole("button", { name: "Mark done: Globex follow-up" }).className).toContain("button-primary");
    expect(within(c).getByRole("link", { name: "Open in Tracker" }).className).toContain("button-secondary");
  });

  it("the agenda row's time sits under its day, with no dot", async () => {
    await openAgenda();
    expect(rowOf("Umbrella").querySelector(".cal-agenda-date")!.textContent).toBe("Thu 242:00 PM");
  });
});
