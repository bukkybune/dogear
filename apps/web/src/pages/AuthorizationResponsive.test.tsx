// @vitest-environment happy-dom
// Responsive slice 4: the Authorization page on phone (under 700) and tablet
// (700 to 1100) (mockup "Authorization · phone and tablet"). Widths are
// emulated by stubbing matchMedia; the CSS is checked at the end and in
// Chrome. Today is Dec 22, 2026.
import { readFileSync } from "node:fs";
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

const job = (id: string, employer: string, startDate: string, endDate: string | null): EmploymentRecord => ({
  id,
  employer,
  jobTitle: "Software engineer",
  startDate,
  endDate,
  hoursPerWeek: 40,
  paid: true,
  relatedToField: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const SETUP: AuthorizationSetup = { situation: "have_ead", programEndDate: null, requestedStartDate: null, skippedAt: null, updatedAt: "2026-01-01T00:00:00.000Z" };

// An active OPT with a job, the STEM OPT after it, an ended CPT and an ended
// pre-completion OPT (so both totals cards show).
const OPT = period("opt", "opt", "2026-02-02", "2027-02-01", { jobs: [job("j1", "Acme Co", "2026-03-02", "2026-06-30")] });
const STEM = period("stem", "stem_opt", "2027-02-02", "2029-02-01");
const CPT = period("cpt", "cpt", "2025-05-19", "2025-08-08", { employer: "Umbrella", workSchedule: "full_time" });
const PRE = period("pre", "pre_completion_opt", "2025-09-01", "2025-12-31", { workSchedule: "part_time" });

let server: AuthorizationResponse;

function emulateWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 22, 10, 0));
  server = { enabled: true, setup: SETUP, periods: [OPT, STEM, CPT, PRE] };
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getAuthorization.mockImplementation(async () => structuredClone(server));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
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

const loaded = () => screen.findByRole("heading", { name: "Timeline" });
const headings = () => screen.getAllByRole("heading").map((h) => h.textContent!.trim());
const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("phone: one column in the mockup's order", () => {
  beforeEach(() => emulateWidth(390));

  it("header, note, Unemployment days, Where things stand, Your totals, CPT, pre-completion, Timeline, Periods, the cards, Info, How Dogear counts last", async () => {
    renderPage();
    await loaded();
    const h = headings();
    const at = (name: string) => {
      const i = h.findIndex((t) => t === name || t.startsWith(name));
      expect(i, name).toBeGreaterThanOrEqual(0);
      return i;
    };
    const order = ["Authorization", "Unemployment days", "Where things stand", "Your totals", "Full-time CPT so far", "Pre-completion OPT", "Timeline", "Periods", "Info and resources"].map(at);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(follows(document.querySelector(".page-header")!, document.querySelector(".auth-note-bar")!)).toBe(true);
    expect(follows(document.querySelector(".auth-note-bar")!, screen.getByRole("heading", { name: "Unemployment days" }))).toBe(true);
    // The period cards come under "Periods".
    const periods = screen.getByRole("heading", { name: "Periods" });
    for (const card of document.querySelectorAll(".auth-full > article")) expect(follows(periods, card)).toBe(true);
    // How Dogear counts: a folded row at the very bottom.
    const how = screen.getByRole("button", { name: "How Dogear counts" });
    expect(how.getAttribute("aria-expanded")).toBe("false");
    const sections = [...document.querySelectorAll(".authorization-page > section, .authorization-page > div, .authorization-page > header")];
    expect(sections[sections.length - 1]!.contains(how)).toBe(true);
    expect(screen.queryByText(/^These are estimates\. Confirm them with your DSO\.$/)).toBeNull();
    fireEvent.click(how);
    expect(how.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("These are estimates. Confirm them with your DSO.")).toBeTruthy();
  });

  it("Timeline: each track's label sits above its bar inside the chart (no label column); the switch is the shared 44px toggle", async () => {
    renderPage();
    await loaded();
    const timeline = screen.getByRole("region", { name: "Timeline" });
    expect(timeline.querySelector(".auth-timeline-labels")).toBeNull();
    const labels = [...timeline.querySelectorAll("svg .auth-track-label")];
    expect(labels.map((l) => l.textContent)).toEqual(["CPT", "Pre-completion OPT", "OPT", "STEM OPT"].filter((t) => labels.some((l) => l.textContent === t)));
    expect(labels.length).toBeGreaterThanOrEqual(2);
    for (const label of labels) {
      const g = label.closest("g")!;
      const bar = g.querySelector("rect")!;
      expect(Number(label.getAttribute("y"))).toBeLessThan(Number(bar.getAttribute("y")));
    }
    const sw = within(timeline).getByRole("group", { name: "Timeline range" });
    expect(sw.className).toContain("view-toggle");
  });

  it("the Jobs fold: folded, a count pill, + Add job visible, opens and closes inside the card", async () => {
    renderPage();
    await loaded();
    const card = document.querySelector<HTMLElement>('.auth-full > article[aria-label^="OPT,"]')!;
    const toggle = within(card).getByRole("button", { name: /^Jobs/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.querySelector(".auth-count-pill")!.textContent).toBe("1");
    expect(within(card).getByRole("button", { name: "+ Add job" })).toBeTruthy();
    expect(within(card).queryAllByText("Acme Co")).toHaveLength(0);
    fireEvent.click(toggle);
    expect(within(card).getAllByText("Acme Co").length).toBeGreaterThan(0);
    fireEvent.click(toggle);
    expect(within(card).queryAllByText("Acme Co")).toHaveLength(0);
    expect(within(card).getByRole("button", { name: "+ Add job" })).toBeTruthy();
  });
});

describe("tablet: pairs, a full-width Timeline with labels on the left, periods in two columns", () => {
  beforeEach(() => emulateWidth(900));

  it("Your totals and Periods headings; the label column beside the chart; How Dogear counts folded at the bottom", async () => {
    renderPage();
    await loaded();
    expect(screen.getByRole("heading", { name: "Your totals" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Periods" })).toBeTruthy();
    const timeline = screen.getByRole("region", { name: "Timeline" });
    expect(timeline.querySelector(".auth-timeline-labels")).toBeTruthy();
    expect(timeline.querySelector("svg .auth-track-label")).toBeNull();
    expect(screen.getByRole("button", { name: "How Dogear counts" }).getAttribute("aria-expanded")).toBe("false");
    expect(within(timeline).getByRole("group", { name: "Timeline range" }).className).toContain("view-toggle");
  });
});

describe("desktop: unchanged", () => {
  it("no Your totals or Periods headings, labels beside the chart, How Dogear counts open in Info and resources", async () => {
    emulateWidth(1440);
    renderPage();
    await loaded();
    expect(screen.queryByRole("heading", { name: "Your totals" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Periods" })).toBeNull();
    expect(screen.queryByRole("button", { name: "How Dogear counts" })).toBeNull();
    const info = screen.getByRole("region", { name: "Info and resources" });
    expect(within(info).getByRole("heading", { name: "How Dogear counts" })).toBeTruthy();
    expect(within(info).getByText("These are estimates. Confirm them with your DSO.")).toBeTruthy();
    const timeline = screen.getByRole("region", { name: "Timeline" });
    expect(timeline.querySelector(".auth-timeline-labels")).toBeTruthy();
    expect(within(timeline).getByRole("group", { name: "Timeline range" }).className).not.toContain("view-toggle");
  });
});

describe("every estimate keeps its words at every width", () => {
  it("the same 'estimate, confirm with your DSO' and 'estimate, your EAD card decides' lines at 390, 900 and 1440", async () => {
    const counts: number[] = [];
    for (const width of [390, 900, 1440]) {
      emulateWidth(width);
      renderPage();
      await loaded();
      const text = document.body.textContent!;
      counts.push(text.split("estimate, confirm with your DSO").length - 1);
      expect(text, String(width)).toContain("estimate, your EAD card decides");
      cleanup();
    }
    expect(counts[0]).toBeGreaterThanOrEqual(3);
    expect(new Set(counts).size).toBe(1);
  });
});

// --- Styles ------------------------------------------------------------------------
const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
const cssRule = (selector: string, within = css) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[\\s,}])${escaped}\\s*(?:,[^{}]*)?\\{([^}]*)\\}`, "gm");
  return [...within.matchAll(re)].map((m) => m[1]).join("\n");
};
const mediaBlocks = () => {
  const out: { query: string; body: string }[] = [];
  for (let i = css.indexOf("@media "); i >= 0; i = css.indexOf("@media ", i + 1)) {
    const open = css.indexOf("{", i);
    let depth = 0;
    for (let j = open; j < css.length; j++) {
      if (css[j] === "{") depth++;
      if (css[j] === "}" && --depth === 0) {
        out.push({ query: css.slice(i + 7, open).trim(), body: css.slice(open, j + 1) });
        break;
      }
    }
  }
  return out;
};
const inQuery = (query: string) => mediaBlocks().filter((b) => b.query === query).map((b) => b.body).join("\n");

describe("Authorization styles", () => {
  it("only the shared breakpoints (no 560 or 900 of its own)", () => {
    const shared = ["(max-width: 699px)", "(min-width: 700px) and (max-width: 1100px)", "(max-width: 1100px)", "(min-width: 1101px)"];
    for (const { query, body } of mediaBlocks()) {
      if (!/\.auth-/.test(body) || query.includes("prefers-reduced-motion")) continue;
      expect(shared, `an Authorization rule under @media ${query}`).toContain(query);
    }
  });

  it("phone: one column, the header on one line, the legend in two columns, Where things stand rows 44px", () => {
    const phone = inQuery("(max-width: 699px)");
    expect(cssRule(".auth-summary", phone)).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(cssRule(".auth-full", phone)).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(cssRule(".authorization-page .page-header", phone)).toMatch(/flex-wrap:\s*nowrap/);
    expect(cssRule(".auth-timeline .auth-legend", phone)).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    // The switch's two labels stay on one line at 360px (it was 63px tall there).
    expect(cssRule(".auth-window.view-toggle button", phone)).toMatch(/white-space:\s*nowrap/);
    expect(cssRule(".auth-rows > div", phone)).toMatch(/min-height:\s*44px/);
  });

  it("tablet: the two pairs side by side, periods in two columns with natural heights, a 84px label column", () => {
    const tablet = inQuery("(min-width: 700px) and (max-width: 1100px)");
    expect(cssRule(".auth-summary", tablet)).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(cssRule(".auth-full")).toMatch(/align-items:\s*start/);
    expect(cssRule(".auth-timeline-body", tablet)).toMatch(/84px/);
  });

  it("the Timeline switch is at least 44px tall at every width", () => {
    expect(cssRule(".auth-window-option")).toMatch(/min-height:\s*44px/);
  });
});

// ===== Cleanup after slice 5 =====
describe("cleanup: tablet rows and legends, the Other periods triangles", () => {
  it("Where things stand on tablet: a value that does not fit beside its label goes under it (no wrapping inside)", () => {
    const tablet = inQuery("(min-width: 700px) and (max-width: 1100px)");
    const row = cssRule(".auth-standing .auth-rows > div", tablet);
    expect(row).toMatch(/flex-wrap:\s*wrap/);
    expect(row).toMatch(/min-height:\s*44px/);
    expect(cssRule(".auth-standing .auth-rows dd", tablet)).toMatch(/text-align:\s*left/);
    // Desktop and phone keep the value on the right.
    expect(cssRule(".auth-rows dd")).toMatch(/text-align:\s*right/);
  });

  it("legend items never wrap inside themselves; whole items wrap onto the next row", () => {
    expect(cssRule(".auth-meter-legend")).toMatch(/flex-wrap:\s*wrap/);
    expect(cssRule(".auth-meter-legend li")).toMatch(/white-space:\s*nowrap/);
  });

  it("Other periods rows use the Jobs fold triangle (one shared style, turned by aria-expanded)", async () => {
    emulateWidth(1440);
    renderPage();
    await loaded();
    const toggles = [...document.querySelectorAll<HTMLButtonElement>(".auth-group-toggle")];
    expect(toggles.length).toBeGreaterThan(0);
    for (const t of toggles) {
      expect(t.querySelector(":scope > .auth-jobs-caret")).toBeTruthy();
      expect(t.textContent).not.toMatch(/[▾▸]/);
    }
    expect(document.querySelector(".auth-caret")).toBeNull();
    expect(cssRule('[aria-expanded="true"] > .auth-jobs-caret')).toMatch(/rotate\(90deg\)/);
    expect(css).not.toMatch(/\.auth-caret\s*\{/);
  });
});
