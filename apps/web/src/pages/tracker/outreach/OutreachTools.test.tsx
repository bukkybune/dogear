// @vitest-environment happy-dom
// Outreach slice 3a: Find people (LinkedIn searches in a new tab) and message
// templates. The API is mocked; names are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ApplicationWithTimeline, MeResponse, OutreachPerson } from "@dogear/shared";

vi.mock("../../../lib/api", async () => ({
  api: { createPerson: vi.fn(), updatePerson: vi.fn(), removePersonFromJob: vi.fn(), createTouch: vi.fn(), deleteTouch: vi.fn(), getMe: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../../lib/api-client")>("../../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../../lib/api";
import { OutreachSection } from "./OutreachSection";

const mocked = api as unknown as Record<"getMe", ReturnType<typeof vi.fn>>;

const person = (id: string, name: string, over: Partial<OutreachPerson> = {}): OutreachPerson => ({
  id,
  name,
  role: null,
  profileUrl: null,
  note: null,
  status: "to_contact",
  followUpOn: null,
  followUpSuggested: false,
  jobCount: 1,
  touches: [],
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  ...over,
});

const job = (people: OutreachPerson[], over: Partial<ApplicationWithTimeline> = {}): ApplicationWithTimeline => ({
  id: "job1",
  company: "Acme & Sons",
  roleTitle: "Backend Engineer",
  jobUrl: null,
  source: null,
  currentStatus: "applied",
  closedReason: null,
  nextFollowUpOn: null,
  notes: null,
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  timeline: [],
  interviews: [],
  people,
  ...over,
});

const meWith = (name: string | null): MeResponse => ({
  id: "u",
  email: "test@example.com",
  profile: { name, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" },
});

function renderSection(people: OutreachPerson[], myName: string | null = "Sam Rivera") {
  mocked.getMe.mockResolvedValue(meWith(myName));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OutreachSection application={job(people)} />
    </QueryClientProvider>,
  );
}

function emulateWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

beforeEach(() => mocked.getMe.mockReset());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const noStyle = (c: HTMLElement) => expect(c.querySelectorAll("[style]")).toHaveLength(0);

describe("the Outreach header", () => {
  it("has the heading with N people, then one row of actions: + Add person, Find people, Templates", () => {
    const { container } = renderSection([person("p1", "Dana Whitfield")]);
    const actions = container.querySelector(".outreach-actions") as HTMLElement;
    expect([...actions.querySelectorAll("button")].map((b) => b.textContent?.replace("▾", "").trim())).toEqual(["+ Add person", "Find people", "Templates"]);
    expect(container.querySelector(".outreach-heading")?.textContent).toBe("Outreach1 person");
    noStyle(container);
  });
});

describe("Find people", () => {
  it("opens a menu of three LinkedIn searches in a new tab, with a plain help line", async () => {
    const user = userEvent.setup();
    renderSection([]);
    const button = screen.getByRole("button", { name: "Find people" });
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    await user.click(button);
    const menu = screen.getByRole("menu", { name: "Find people" });
    const links = within(menu).getAllByRole("menuitem");
    expect(links.map((l) => l.textContent)).toEqual(["Recruiters", "People on the team", "Hiring managers"]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.getAttribute("href")!.startsWith("https://www.linkedin.com/search/results/people/?keywords=")).toBe(true);
    }
    expect(new URL(links[0]!.getAttribute("href")!).searchParams.get("keywords")).toBe('"Acme & Sons" recruiter');
    expect(new URL(links[1]!.getAttribute("href")!).searchParams.get("keywords")).toBe('"Acme & Sons" Backend Engineer');
    expect(new URL(links[2]!.getAttribute("href")!).searchParams.get("keywords")).toBe('"Acme & Sons" hiring manager');
    expect(menu.closest(".find-people-wrap")?.textContent).toContain("Opens LinkedIn in a new tab.");
    expect(document.activeElement).toBe(links[0]);
  });

  it("arrow keys move; Escape closes and returns focus", async () => {
    const user = userEvent.setup();
    renderSection([]);
    const button = screen.getByRole("button", { name: "Find people" });
    await user.click(button);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("People on the team");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement?.textContent).toBe("Hiring managers");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("on a phone it opens in the bottom sheet", async () => {
    emulateWidth(390);
    const user = userEvent.setup();
    renderSection([]);
    await user.click(screen.getByRole("button", { name: "Find people" }));
    const sheet = await screen.findByRole("dialog", { name: "Find people" });
    expect(sheet.classList.contains("bottom-sheet")).toBe(true);
    expect(within(sheet).getAllByRole("menuitem")).toHaveLength(3);
    expect(sheet.textContent).toContain("Opens LinkedIn in a new tab.");
  });
});

describe("Templates", () => {

  const openTemplates = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Templates" }));
    return screen.findByRole("dialog", { name: "Templates" });
  };
  const text = (dialog: HTMLElement) => (within(dialog).getByLabelText(/^Message/) as HTMLTextAreaElement).value;

  it("defaults to the most recently added person; fills the first name, company, job title and my name", async () => {
    const user = userEvent.setup();
    const { container } = renderSection([person("p1", "Dana Whitfield"), person("p2", "Sam Ortiz")]);
    const dialog = await openTemplates(user);
    const forSelect = within(dialog).getByLabelText(/^For/) as HTMLSelectElement;
    expect([...forSelect.options].map((o) => o.textContent)).toEqual(["Dana Whitfield", "Sam Ortiz"]);
    expect(forSelect.value).toBe("p2");
    const chips = within(dialog).getAllByRole("radio").map((r) => r.closest("label")?.textContent);
    expect(chips).toEqual(["Connection note", "After they accept", "Recruiter", "Team member", "Hiring manager", "Thank you"]);
    await waitFor(() => expect(text(dialog)).toContain("Hi Sam,"));
    expect(text(dialog)).toContain("Backend Engineer");
    expect(text(dialog)).toContain("Acme & Sons");
    expect(text(dialog)).toContain("Sam Rivera");
    noStyle(container);
  });

  it("only the connection note shows a counter, and a warning above 200", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await user.click(within(dialog).getByLabelText("Connection note"));
    expect(within(dialog).getByText(/^\d+ \/ 200$/)).toBeTruthy();
    expect(within(dialog).queryByText("Longer than 200 characters. Shorten it before you send it.")).toBeNull();
    const area = within(dialog).getByLabelText(/^Message/) as HTMLTextAreaElement;
    await user.clear(area);
    await user.type(area, "x".repeat(201));
    expect(within(dialog).getByText("201 / 200")).toBeTruthy();
    expect(within(dialog).getByText("Longer than 200 characters. Shorten it before you send it.")).toBeTruthy();
    await user.click(within(dialog).getByLabelText("Recruiter"));
    expect(within(dialog).queryByText(/\/ 200$/)).toBeNull();
  });

  it("the text is editable, and Copy copies what is in the box and says Copied", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await user.click(within(dialog).getByLabelText("Thank you"));
    const area = within(dialog).getByLabelText(/^Message/) as HTMLTextAreaElement;
    await user.type(area, " PS: edited.");
    await act(async () => {
      await user.click(within(dialog).getByRole("button", { name: "Copy" }));
    });
    // userEvent.setup() provides the clipboard; read back what was copied.
    expect(await navigator.clipboard.readText()).toBe(area.value);
    expect(area.value.endsWith("PS: edited.")).toBe(true);
    expect(within(dialog).getByRole("status").textContent).toBe("Copied");
  });

  it("with no people, [Name]; with no name in Settings, [Your name]", async () => {
    const user = userEvent.setup();
    renderSection([], null);
    const dialog = await openTemplates(user);
    expect(within(dialog).queryByLabelText(/^For/)).toBeNull();
    await waitFor(() => expect(text(dialog)).toContain("Hi [Name],"));
    expect(text(dialog)).toContain("[Your name]");
  });
});
