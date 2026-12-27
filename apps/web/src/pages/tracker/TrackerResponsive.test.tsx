// @vitest-environment happy-dom
// Responsive slice 2: the Tracker on phone (under 700), tablet (700 to 1100)
// and desktop (over 1100). Widths are emulated by stubbing matchMedia (the
// app's queries come from lib/breakpoints.ts); the CSS is checked at the end
// and in Chrome.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { ApplicationListItem, ApplicationStatus } from "@dogear/shared";

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => ({ status: "signed_in", session: { user: { email: "test@example.com" } } }),
}));
vi.mock("../../lib/api", async () => ({
  api: { listApplications: vi.fn(), getApplication: vi.fn(), changeStatus: vi.fn(), updateApplication: vi.fn(), deleteApplication: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../lib/api-client")>("../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../lib/api";
import { PendingDeleteProvider } from "../../lib/pending-delete";
import { ToastProvider } from "../../lib/toast";
import { TrackerPage } from "../TrackerPage";

const mocked = api as unknown as Record<"listApplications", ReturnType<typeof vi.fn>>;

function emulateWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const job = (id: string, company: string, roleTitle: string, currentStatus: ApplicationStatus, extra: Partial<ApplicationListItem> = {}): ApplicationListItem => ({
  id,
  company,
  roleTitle,
  jobUrl: null,
  source: null,
  currentStatus,
  closedReason: null,
  nextFollowUpOn: null,
  closesOn: null,
  optFit: "unknown",
  sponsorship: "unknown",
  workAuthNote: null,
  notes: null,
  createdAt: inDays(-2),
  updatedAt: inDays(-2),
  lastActivityAt: inDays(-2),
  nextInterview: null,
  peopleCount: 0,
  ...extra,
});

// Five stages with jobs; Screen is empty.
let jobs: ApplicationListItem[];
beforeEach(() => {
  localStorage.clear();
  jobs = [
    job("s1", "Hooli", "Software engineer", "saved"),
    job("a1", "Acme", "Backend engineer", "applied", { source: "referral" }),
    job("a2", "Initech", "Data engineer", "applied", { source: "recruiter" }),
    job("a3", "Wayne", "Platform engineer", "applied"),
    job("i1", "Umbrella", "Software engineer", "interview", { nextInterview: { scheduledAt: inDays(2), type: "technical" } }),
    job("o1", "Pied Piper", "Frontend engineer", "offer"),
    job("c1", "Soylent", "QA engineer", "closed", { closedReason: "rejected" }),
  ];
  mocked.listApplications.mockReset();
  mocked.listApplications.mockImplementation(async () => ({ applications: structuredClone(jobs), hasMore: false, nextCursor: null }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderTracker(path = "/tracker") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: "/tracker",
        element: (
          <ToastProvider>
            <PendingDeleteProvider>
              <TrackerPage />
            </PendingDeleteProvider>
          </ToastProvider>
        ),
        children: [{ path: ":id", element: <p>Drawer</p> }],
      },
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

const loaded = () => screen.findByText(/^Showing 7 of 7 jobs$/);
// A stage heading's button, named "Applied, 3 jobs" (the test DOM puts a space
// before the comma: it treats spans as blocks when computing names).
const stage = (name: string, n: number) =>
  screen.getByRole("button", { name: new RegExp(`^${name} ?, ${n} ${n === 1 ? "job" : "jobs"}$`) });

// --- Phone -------------------------------------------------------------------------

describe("phone: header, controls and the count row", () => {
  beforeEach(() => emulateWidth(390));

  it("search plus one Filters button (no Status/Source menus, no chips); the count row holds Board | Table", async () => {
    renderTracker();
    await loaded();
    expect(screen.getByRole("searchbox", { name: "Search jobs" })).toBeTruthy();
    const filters = screen.getByRole("button", { name: /^Filters/ });
    expect(filters.textContent).toBe("Filters");
    expect(document.querySelector("summary.menu-trigger")).toBeNull();
    expect(screen.queryByRole("button", { name: "No reply" })).toBeNull();
    const row = document.querySelector(".tracker-countrow")!;
    expect(row.textContent).toContain("Showing 7 of 7 jobs");
    expect(within(row as HTMLElement).getByRole("group", { name: "View" })).toBeTruthy();
  });
});

describe("phone: the board is a list grouped by stage", () => {
  beforeEach(() => emulateWidth(390));

  it("one heading per stage with jobs (name and count), empty stages hidden, all open; no columns", async () => {
    renderTracker();
    await loaded();
    const headings = [...document.querySelectorAll<HTMLButtonElement>(".stage-toggle")];
    expect(headings.map((h) => [h.querySelector(".stage-name")!.firstChild!.textContent, h.querySelector(".stage-count")!.textContent])).toEqual([
      ["Saved", "1"],
      ["Applied", "3"],
      ["Interview", "1"],
      ["Offer", "1"],
      ["Closed", "1"],
    ]);
    for (const [name, n] of [["Saved", 1], ["Applied", 3], ["Interview", 1], ["Offer", 1], ["Closed", 1]] as const) {
      expect(stage(name, n).getAttribute("aria-expanded")).toBe("true");
    }
    expect(stage("Applied", 3).getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByRole("button", { name: /^Screen/ })).toBeNull(); // empty: hidden
    expect(document.querySelector(".tray, .rail")).toBeNull();
    // Cards under the heading: the same board cards, full width.
    const applied = document.getElementById(stage("Applied", 3).getAttribute("aria-controls")!)!;
    expect(within(applied).getAllByRole("article")).toHaveLength(3);
    expect(within(applied).getByRole("link", { name: "Backend engineer" }).getAttribute("href")).toBe("/tracker/a1");
    expect(within(applied).getByLabelText("Change status for Backend engineer at Acme")).toBeTruthy();
  });

  it("a heading folds and unfolds its stage; the fold is remembered", async () => {
    renderTracker();
    await loaded();
    const applied = stage("Applied", 3);
    fireEvent.click(applied);
    expect(applied.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Backend engineer")).toBeNull();
    expect(localStorage.getItem("dogear.tracker.folds")).toBe(JSON.stringify(["applied"]));
    cleanup();
    renderTracker();
    await loaded();
    expect(stage("Applied", 3).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(stage("Applied", 3));
    expect(screen.getByText("Backend engineer")).toBeTruthy();
  });

  it("blocked storage: all stages open, folding still works for the visit", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    renderTracker();
    await loaded();
    const applied = stage("Applied", 3);
    expect(applied.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(applied);
    expect(applied.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("phone: the Filters sheet", () => {
  beforeEach(() => emulateWidth(390));

  async function openSheet() {
    renderTracker();
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    return screen.getByRole("dialog", { name: "Filters" });
  }

  it("opens as a modal sheet with Status and Source chips, two toggles, Clear all and Show N jobs; focus moves in", async () => {
    const sheet = await openSheet();
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(sheet.contains(document.activeElement)).toBe(true);
    const status = within(sheet).getByRole("group", { name: "Status" });
    expect(within(status).getAllByRole("button").map((b) => b.textContent)).toEqual(["Saved", "Applied", "Screen", "Interview", "Offer", "Closed"]);
    const source = within(sheet).getByRole("group", { name: "Source" });
    expect(within(source).getAllByRole("button").map((b) => b.textContent)).toEqual(["Referral", "Cold apply", "Recruiter", "Not set"]);
    expect(within(sheet).getByRole("button", { name: "No reply" }).getAttribute("aria-pressed")).toBe("false");
    expect(within(sheet).getByRole("button", { name: "Has upcoming interview" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Close" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Clear all" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Show 7 jobs" })).toBeTruthy();
  });

  it("chips toggle and Show N jobs updates live; the button counts active filters; Show closes and focus returns", async () => {
    const sheet = await openSheet();
    fireEvent.click(within(sheet).getByRole("button", { name: "Applied" }));
    expect(within(sheet).getByRole("button", { name: "Applied" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(within(sheet).getByRole("button", { name: "Show 3 jobs" })).toBeTruthy());
    fireEvent.click(within(sheet).getByRole("button", { name: "Interview" }));
    await waitFor(() => expect(within(sheet).getByRole("button", { name: "Show 4 jobs" })).toBeTruthy());
    fireEvent.click(within(sheet).getByRole("button", { name: "Referral" }));
    await waitFor(() => expect(within(sheet).getByRole("button", { name: "Show 1 job" })).toBeTruthy());
    fireEvent.click(within(sheet).getByRole("button", { name: "Show 1 job" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull());
    const button = screen.getByRole("button", { name: /^Filters/ });
    expect(button.textContent).toBe("Filters3");
    expect(document.activeElement).toBe(button);
    expect(screen.getByText("Showing 1 of 7 jobs")).toBeTruthy();
  });

  it("Clear all resets the sheet's filters (status, source, toggles)", async () => {
    const sheet = await openSheet();
    fireEvent.click(within(sheet).getByRole("button", { name: "Offer" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Has upcoming interview" }));
    await waitFor(() => expect(within(sheet).getByRole("button", { name: "Show 0 jobs" })).toBeTruthy());
    fireEvent.click(within(sheet).getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(within(sheet).getByRole("button", { name: "Show 7 jobs" })).toBeTruthy());
    expect(within(sheet).queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });

  it("Esc closes it, and focus returns to the Filters button", async () => {
    const sheet = await openSheet();
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Filters/ }));
  });

  it("a tap on the dim area above the sheet closes it; × closes it", async () => {
    let sheet = await openSheet();
    fireEvent.click(sheet.querySelector(".sheet-scrim")!);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    sheet = screen.getByRole("dialog", { name: "Filters" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull());
  });
});

describe("phone and tablet: the table becomes cards", () => {
  for (const width of [390, 900]) {
    it(`at ${width}px: company, role, status pill and the key date; the card opens the job`, async () => {
      emulateWidth(width);
      const router = renderTracker("/tracker?view=table");
      await loaded();
      expect(document.querySelector("table")).toBeNull();
      const cards = screen.getAllByRole("link").filter((l) => l.classList.contains("job-card"));
      expect(cards).toHaveLength(7);
      const umbrella = cards.find((c) => c.textContent!.includes("Umbrella"))!;
      expect(umbrella.querySelector(".job-card-role")!.textContent).toBe("Software engineer");
      expect(umbrella.querySelector(".status-pill")!.textContent).toBe("Interview");
      expect(umbrella.querySelector(".job-card-date")!.textContent).toMatch(/^Interview /); // the upcoming interview
      const acme = cards.find((c) => c.textContent!.includes("Acme"))!;
      expect(acme.querySelector(".job-card-date")!.textContent).toBe("Updated 2 days ago");
      fireEvent.click(acme);
      await waitFor(() => expect(router.state.location.pathname).toBe("/tracker/a1"));
      expect(router.state.location.search).toBe("?view=table");
    });
  }
});

// --- Tablet ------------------------------------------------------------------------

describe("tablet: real columns that scroll sideways inside the board", () => {
  beforeEach(() => emulateWidth(900));

  it("all six stages as columns, an empty one says 'None yet', no folded strips, no fold buttons, no inline sizes", async () => {
    renderTracker();
    await loaded();
    const board = document.querySelector<HTMLElement>(".board")!;
    expect(board.className).toContain("board--scroll");
    expect(board.getAttribute("style")).toBeNull();
    expect([...board.querySelectorAll(".tray")].map((t) => t.getAttribute("data-column"))).toEqual(["saved", "applied", "screen", "interview", "offer", "closed"]);
    expect(board.querySelector(".rail")).toBeNull();
    expect(board.querySelector(".tray-fold")).toBeNull();
    expect(within(board.querySelector<HTMLElement>('[data-column="screen"]')!).getByText("None yet")).toBeTruthy();
  });

  it("controls: search, Status, Source and More (No reply, Has upcoming interview); More counts what is on", async () => {
    renderTracker("/tracker?noReply=1");
    await screen.findByText(/^Showing \d of 7 jobs$/);
    const triggers = [...document.querySelectorAll("summary.menu-trigger")].map((s) => s.textContent!.replace("▾", "").trim());
    expect(triggers).toEqual(["Status", "Source", "More · 1"]);
    const more = document.querySelectorAll("details.menu")[2]!;
    expect(within(more as HTMLElement).getByRole("checkbox", { name: "No reply" })).toHaveProperty("checked", true);
    expect(within(more as HTMLElement).getByRole("checkbox", { name: "Has upcoming interview" })).toHaveProperty("checked", false);
    expect(screen.queryByRole("button", { name: "No reply" })).toBeNull(); // no separate chips on tablet
    expect(document.querySelector(".tracker-countrow")!.querySelector('[aria-label="View"]')).toBeTruthy();
  });

  it("More's checkboxes toggle the same filters", async () => {
    renderTracker();
    await loaded();
    const more = document.querySelectorAll("details.menu")[2] as HTMLElement;
    fireEvent.click(within(more).getByRole("checkbox", { name: "Has upcoming interview" }));
    await waitFor(() => expect(screen.getByText("Showing 1 of 7 jobs")).toBeTruthy());
  });
});

// --- Desktop: unchanged ------------------------------------------------------------

describe("desktop: unchanged", () => {
  beforeEach(() => emulateWidth(1440));

  it("trays share the width, empty Screen folds into a rail, chips and menus as before, the real table", async () => {
    renderTracker();
    await loaded();
    const board = document.querySelector<HTMLElement>(".board")!;
    expect(board.className).not.toContain("board--scroll");
    expect(board.getAttribute("style")).toBeNull(); // CSS now, not an inline grid template
    expect(board.querySelector('.rail[data-column="screen"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "No reply" })).toBeTruthy();
    expect([...document.querySelectorAll("summary.menu-trigger")].map((s) => s.textContent!.replace("▾", "").trim())).toEqual(["Status", "Source"]);
    expect(screen.queryByRole("button", { name: /^Filters/ })).toBeNull();
    cleanup();
    renderTracker("/tracker?view=table");
    await loaded();
    expect(document.querySelector("table.jobs-table")).toBeTruthy();
  });
});

describe("the empty Tracker", () => {
  it("phone, tablet and desktop: the empty state, no board", async () => {
    jobs = [];
    for (const width of [390, 900, 1440]) {
      emulateWidth(width);
      renderTracker();
      expect(await screen.findByText("No jobs yet")).toBeTruthy();
      expect(screen.queryByText(/Use Add job at the top/)).toBeNull(); // copy sweep
      expect(document.querySelector(".board, .stage-list")).toBeNull();
      cleanup();
    }
  });
});

// --- Styles ------------------------------------------------------------------------
const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
// Every @media block with this query, joined (a query can appear more than once).
const block = (query: string) => {
  const parts: string[] = [];
  for (let start = css.indexOf(`@media ${query} {`); start >= 0; start = css.indexOf(`@media ${query} {`, start + 1)) {
    let depth = 0;
    for (let i = css.indexOf("{", start); i < css.length; i++) {
      if (css[i] === "{") depth++;
      if (css[i] === "}" && --depth === 0) {
        parts.push(css.slice(start, i + 1));
        break;
      }
    }
  }
  return parts.join("\n");
};
// Every rule naming this selector (alone or first in a selector list), joined.
const rule = (selector: string, within = css) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[\\s,}])${escaped}\\s*(?:,[^{}]*)?\\{([^}]*)\\}`, "gm");
  return [...within.matchAll(re)].map((m) => m[1]).join("\n");
};

describe("styles", () => {
  it("tablet columns: a fixed readable width, sideways scroll inside the board, a soft fade on the right", () => {
    expect(rule(".board--scroll")).toMatch(/overflow-x:\s*auto/);
    // The board must be the containing block of its absolutely positioned bits
    // (hidden labels, the card status selects), or they widen the page.
    expect(rule(".board--scroll")).toMatch(/position:\s*relative/);
    expect(rule(".board--scroll .tray")).toMatch(/flex:\s*0 0 236px|width:\s*236px/);
    expect(rule(".board-frame--scroll::after")).toMatch(/linear-gradient/);
  });

  it("the menu's flip classes beat the base panel rule (higher specificity, so order cannot undo them)", () => {
    expect(rule(".menu-panel.menu-panel--end")).toMatch(/left:\s*auto/);
    expect(rule(".menu-panel.menu-panel--end")).toMatch(/right:\s*0/);
    expect(rule(".menu-panel.menu-panel--fill")).toMatch(/position:\s*fixed/);
  });

  it("the desktop board lays out with CSS (flex), rails fixed at the rail width", () => {
    expect(rule(".board")).toMatch(/display:\s*flex/);
    expect(rule(".rail")).toMatch(/flex:\s*0 0 var\(--rail-width\)/);
  });

  it("the Filters sheet sits right on the tab bar: its bottom is the tab bar's height plus the safe area", () => {
    const sheet = rule(".bottom-sheet"); // the shared sheet (components/BottomSheet.tsx)
    expect(sheet).toMatch(/bottom:\s*calc\(var\(--tabbar-height\)\s*\+\s*env\(safe-area-inset-bottom\)\)/);
    expect(rule(".bottom-sheet::backdrop")).toMatch(/background:\s*transparent/);
  });

  it("the drawer is the full screen width on a phone", () => {
    const drawer = rule(".dialog.drawer", block("(max-width: 699px)"));
    expect(drawer).toMatch(/width:\s*100vw/);
    expect(drawer).toMatch(/max-width:\s*100vw/);
  });

  it("Tracker tap targets are at least 44px: menus, chips, stage headings, sheet chips and buttons", () => {
    expect(rule(".menu-trigger")).toMatch(/min-height:\s*44px/);
    expect(rule(".chip")).toMatch(/min-height:\s*44px/);
    expect(rule(".menu-option")).toMatch(/min-height:\s*44px/);
    expect(rule(".stage-toggle")).toMatch(/min-height:\s*44px/);
    expect(rule(".sheet-chip")).toMatch(/min-height:\s*44px/);
    expect(rule(".tray-fold")).toMatch(/(min-)?width:\s*44px/);
    expect(rule(".filters-button")).toMatch(/min-height:\s*44px/);
  });
});
