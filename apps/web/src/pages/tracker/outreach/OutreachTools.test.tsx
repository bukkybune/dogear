// @vitest-environment happy-dom
// Outreach slice 3a: Find people (LinkedIn searches in a new tab) and message
// templates. The API is mocked; names are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ApplicationWithTimeline, MeResponse, OutreachPerson } from "@dogear/shared";

vi.mock("../../../lib/api", async () => ({
  api: {
    createPerson: vi.fn(),
    updatePerson: vi.fn(),
    removePersonFromJob: vi.fn(),
    createTouch: vi.fn(),
    deleteTouch: vi.fn(),
    getMe: vi.fn(),
    listKnownPeople: vi.fn(),
    linkPerson: vi.fn(),
  },
  ApiRequestError: (await vi.importActual<typeof import("../../../lib/api-client")>("../../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../../lib/api";
import { OutreachSection } from "./OutreachSection";

const mocked = api as unknown as Record<"getMe" | "listKnownPeople" | "linkPerson", ReturnType<typeof vi.fn>>;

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
  closesOn: null,
  optFit: "unknown",
  sponsorship: "unknown",
  workAuthNote: null,
  linkedinCompanyUrl: null,
  notes: null,
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  timeline: [],
  interviews: [],
  people,
  ...over,
});

const meWith = (name: string | null, school: string | null = null): MeResponse => ({
  id: "u",
  email: "test@example.com",
  profile: { name, school, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" },
});

function renderSection(people: OutreachPerson[], myName: string | null = "Sam Rivera", over: Partial<ApplicationWithTimeline> = {}, school: string | null = null) {
  mocked.getMe.mockResolvedValue(meWith(myName, school));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OutreachSection application={job(people, over)} />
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

beforeEach(() => {
  for (const fn of Object.values(mocked)) fn.mockReset();
  localStorage.clear();
});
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
  const PAGE = "https://www.linkedin.com/company/acme-sons/";
  const groups = (menu: HTMLElement) =>
    within(menu).getAllByRole("group").map((g) => [g.getAttribute("aria-label"), within(g).getAllByRole("menuitem").map((l) => l.textContent)]);
  const href = (menu: HTMLElement, label: string, group: string) =>
    within(within(menu).getByRole("group", { name: group })).getByRole("menuitem", { name: label }).getAttribute("href")!;

  it("with the company's LinkedIn page: its People tab with a keyword, then Google searches; all in a new tab", async () => {
    const user = userEvent.setup();
    renderSection([], "Sam Rivera", { linkedinCompanyUrl: PAGE });
    const button = screen.getByRole("button", { name: "Find people" });
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    await user.click(button);
    const menu = screen.getByRole("menu", { name: "Find people" });
    expect(groups(menu)).toEqual([
      ["LinkedIn", ["Recruiters", "University recruiters", "People on the team", "Hiring managers"]],
      ["Google", ["Recruiters", "University recruiters", "People in this role"]],
    ]);
    expect(href(menu, "Recruiters", "LinkedIn")).toBe(`${PAGE}people/?keywords=recruiter`);
    expect(href(menu, "People on the team", "LinkedIn")).toBe(`${PAGE}people/?keywords=Backend%20Engineer`);
    expect(new URL(href(menu, "Recruiters", "Google")).searchParams.get("q")).toBe('site:linkedin.com/in "Acme & Sons" recruiter');
    for (const link of within(menu).getAllByRole("menuitem")) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.getAttribute("href")).not.toContain("/search/results/people/");
    }
    expect(menu.closest(".find-people-wrap")?.textContent).toContain("Opens in a new tab.");
    expect(document.activeElement).toBe(within(menu).getAllByRole("menuitem")[0]);
  });

  it("without it: 'Find the company on LinkedIn' (a company search) instead of a people search", async () => {
    const user = userEvent.setup();
    renderSection([]);
    await user.click(screen.getByRole("button", { name: "Find people" }));
    const menu = screen.getByRole("menu", { name: "Find people" });
    expect(groups(menu)[0]).toEqual(["LinkedIn", ["Find the company on LinkedIn"]]);
    expect(href(menu, "Find the company on LinkedIn", "LinkedIn")).toBe("https://www.linkedin.com/search/results/companies/?keywords=Acme%20%26%20Sons");
  });

  it("Alumni from your school (Settings) only when a school is set", async () => {
    const user = userEvent.setup();
    renderSection([], "Sam Rivera", {}, "State University");
    await user.click(screen.getByRole("button", { name: "Find people" }));
    const menu = screen.getByRole("menu", { name: "Find people" });
    const alumni = await within(menu).findByRole("menuitem", { name: "Alumni from State University" });
    expect(new URL(alumni.getAttribute("href")!).searchParams.get("q")).toBe('site:linkedin.com/in "State University" "Acme & Sons"');
  });

  it("arrow keys move across both groups; Escape closes and returns focus", async () => {
    const user = userEvent.setup();
    renderSection([], "Sam Rivera", { linkedinCompanyUrl: PAGE });
    const button = screen.getByRole("button", { name: "Find people" });
    await user.click(button);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("University recruiters");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement?.textContent).toBe("People in this role");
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
    expect(within(sheet).getAllByRole("menuitem")).toHaveLength(4);
    expect(sheet.textContent).toContain("Opens in a new tab.");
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
    // The note was edited by hand, so switching asks first.
    await user.click(within(dialog).getByLabelText("Recruiter"));
    await user.click(within(within(dialog).getByRole("group", { name: "Replace your edited message?" })).getByRole("button", { name: "Replace" }));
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

// --- Slice 3b ---------------------------------------------------------------------

describe("the hiring-team hint", () => {
  it("shows one plain line for a LinkedIn job post, and nothing for other links", () => {
    renderSection([], "B", { jobUrl: "https://www.linkedin.com/jobs/view/4480381039/" });
    expect(screen.getByText("Check the job post for a hiring team section.")).toBeTruthy();
    cleanup();
    renderSection([], "B", { jobUrl: "https://boards.greenhouse.io/acme/jobs/1" });
    expect(screen.queryByText("Check the job post for a hiring team section.")).toBeNull();
  });
});

describe("Templates: one real detail", () => {
  const openTemplates = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Templates" }));
    return screen.findByRole("dialog", { name: "Templates" });
  };
  const area = (dialog: HTMLElement) => within(dialog).getByLabelText(/^Message/) as HTMLTextAreaElement;
  const SLOT = "[one specific detail about their work]";

  it("the bracket shows until a detail is typed; the detail fills it live; the help is plain", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await waitFor(() => expect(area(dialog).value).toContain(SLOT));
    expect(within(dialog).getByText("Add one real detail before you send.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^One real detail/), "the payments rewrite");
    expect(area(dialog).value).toContain("the payments rewrite");
    expect(area(dialog).value).not.toContain(SLOT);
    await user.clear(within(dialog).getByLabelText(/^One real detail/));
    expect(area(dialog).value).toContain(SLOT);
  });

  it("the connection note has no detail slot or field effect", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await user.click(within(dialog).getByLabelText("Connection note"));
    expect(area(dialog).value).not.toContain(SLOT);
  });

  it("after editing by hand, the detail swaps in place and keeps every other edit", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await waitFor(() => expect(area(dialog).value).toContain(SLOT));
    await user.type(area(dialog), " PS: my own line.");
    await user.type(within(dialog).getByLabelText(/^One real detail/), "your talk on caching");
    expect(area(dialog).value).toContain("your talk on caching");
    expect(area(dialog).value.endsWith("PS: my own line.")).toBe(true);
  });

  it("after editing by hand, changing the situation asks first; Keep mine keeps the text", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await waitFor(() => expect(area(dialog).value).toContain("Hi Dana,"));
    await user.type(area(dialog), " PS: mine.");
    await user.click(within(dialog).getByLabelText("Recruiter"));
    const ask = within(dialog).getByRole("group", { name: "Replace your edited message?" });
    await user.click(within(ask).getByRole("button", { name: "Keep mine" }));
    expect(area(dialog).value.endsWith("PS: mine.")).toBe(true);
    await user.click(within(dialog).getByLabelText("Recruiter"));
    await user.click(within(within(dialog).getByRole("group", { name: "Replace your edited message?" })).getByRole("button", { name: "Replace" }));
    expect(area(dialog).value).not.toContain("PS: mine.");
    expect(area(dialog).value).toContain("review applications");
  });
});

describe("the nudges", () => {
  const thankYouJob = {
    currentStatus: "interview" as const,
    timeline: [{ id: "e1", status: "interview" as const, occurredAt: "2026-12-15T10:00:00.000Z", note: null, via: "manual" as const, closedReason: null, createdAt: "2026-12-15T10:00:00.000Z" }],
  };

  it("Applied with no one: the bar opens Add person; Not now hides it and is remembered for this job", async () => {
    const user = userEvent.setup();
    const { container } = renderSection([], "B");
    const bar = screen.getByRole("region", { name: "Suggestion" });
    expect(bar.textContent).toContain("You applied to this job. Reach out to someone on the team?");
    await user.click(within(bar).getByRole("button", { name: "Add person" }));
    expect(await screen.findByRole("dialog", { name: "Add a person" })).toBeTruthy();
    cleanup();
    renderSection([], "B");
    await user.click(within(screen.getByRole("region", { name: "Suggestion" })).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("region", { name: "Suggestion" })).toBeNull();
    cleanup();
    renderSection([], "B");
    expect(screen.queryByRole("region", { name: "Suggestion" })).toBeNull();
    noStyle(container);
  });

  it("Interview with someone and no message since: a thank-you bar that opens Templates on Thank you", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")], "B", thankYouJob);
    const bar = screen.getByRole("region", { name: "Suggestion" });
    expect(bar.textContent).toContain("Send a thank-you note after your interview?");
    expect(bar.textContent).not.toMatch(/deadline/i);
    await user.click(within(bar).getByRole("button", { name: "Write a thank-you" }));
    const dialog = await screen.findByRole("dialog", { name: "Templates" });
    expect((within(dialog).getByLabelText("Thank you") as HTMLInputElement).checked).toBe(true);
  });

  it("no bar once a message is logged after the interview, or at other statuses", () => {
    const messaged = person("p1", "Dana Whitfield", { touches: [{ id: "t", kind: "message", occurredOn: "2026-12-16", replied: false, note: null, createdAt: "2026-12-16T12:00:00.000Z" }] });
    renderSection([messaged], "B", thankYouJob);
    expect(screen.queryByRole("region", { name: "Suggestion" })).toBeNull();
    cleanup();
    renderSection([person("p1", "Dana")], "B", { currentStatus: "offer" });
    expect(screen.queryByRole("region", { name: "Suggestion" })).toBeNull();
  });
});

describe("Add person: someone you already added", () => {
  it("lists your people at this company first, searches by name, and links the one you pick", async () => {
    const user = userEvent.setup();
    mocked.listKnownPeople.mockResolvedValue({
      people: [
        { id: "k1", name: "Dana Whitfield", role: "Recruiter", companies: ["Acme & Sons"], atCompany: true },
        { id: "k2", name: "Ben Ito", role: null, companies: ["Globex"], atCompany: false },
        { id: "here", name: "Already Here", role: null, companies: ["Acme & Sons"], atCompany: true },
      ],
    });
    mocked.linkPerson.mockResolvedValue(person("k2", "Ben Ito", { jobCount: 2 }));
    renderSection([person("here", "Already Here")]);
    await user.click(screen.getByRole("button", { name: "+ Add person" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a person" });
    await user.click(within(dialog).getByLabelText("Someone you already added"));
    await waitFor(() => expect(mocked.listKnownPeople).toHaveBeenCalledWith("Acme & Sons"));
    const list = await within(dialog).findByRole("radiogroup", { name: "People you already added" });
    // People already on this job are left out; this company first.
    expect(within(list).getAllByRole("radio").map((r) => r.closest("label")?.querySelector(".known-name")?.textContent)).toEqual(["Dana Whitfield", "Ben Ito"]);
    await user.type(within(dialog).getByLabelText(/^Search by name/), "ben");
    expect(within(list).getAllByRole("radio")).toHaveLength(1);
    await user.click(within(list).getByLabelText(/Ben Ito/));
    await act(async () => {
      await user.click(within(dialog).getByRole("button", { name: "Add to this job" }));
    });
    expect(mocked.linkPerson).toHaveBeenCalledWith("job1", "k2");
  });

  it("says so when there is no one else yet", async () => {
    const user = userEvent.setup();
    mocked.listKnownPeople.mockResolvedValue({ people: [] });
    renderSection([]);
    await user.click(screen.getByRole("button", { name: "+ Add person" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a person" });
    await user.click(within(dialog).getByLabelText("Someone you already added"));
    expect(await within(dialog).findByText("No one else yet.")).toBeTruthy();
  });
});

describe("Templates: per-template detail wording", () => {
  const openTemplates = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Templates" }));
    return screen.findByRole("dialog", { name: "Templates" });
  };
  const area = (dialog: HTMLElement) => within(dialog).getByLabelText(/^Message/) as HTMLTextAreaElement;
  const detail = (dialog: HTMLElement) => within(dialog).getByLabelText(/^One real detail/) as HTMLInputElement;
  const DEFAULT = "[one specific detail about their work]";
  const RECRUITER = "[what stood out to you about the role]";
  const THANK_YOU = "[something they said in the interview]";

  it("the help line and the bracket follow the template; the label stays", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await waitFor(() => expect(area(dialog).value).toContain(DEFAULT));
    expect(within(dialog).getByText("Add one real detail before you send.")).toBeTruthy();
    await user.click(within(dialog).getByLabelText("Recruiter"));
    expect(area(dialog).value).toContain(RECRUITER);
    expect(within(dialog).getByText("Add what stood out to you about the role.")).toBeTruthy();
    expect(detail(dialog)).toBeTruthy();
    await user.click(within(dialog).getByLabelText("Thank you"));
    expect(area(dialog).value).toContain(THANK_YOU);
    expect(within(dialog).getByText("Add something they said in the interview.")).toBeTruthy();
  });

  it("Recruiter: the detail fills its own bracket live; hand edits survive a detail change", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await user.click(within(dialog).getByLabelText("Recruiter"));
    await user.type(area(dialog), " PS: mine.");
    await user.type(detail(dialog), "the focus on accessibility");
    expect(area(dialog).value).toContain("the focus on accessibility");
    expect(area(dialog).value).not.toContain(RECRUITER);
    expect(area(dialog).value.endsWith("PS: mine.")).toBe(true);
  });

  it("switching to a template with the same bracket keeps the detail; a different bracket clears it", async () => {
    const user = userEvent.setup();
    renderSection([person("p1", "Dana Whitfield")]);
    const dialog = await openTemplates(user);
    await user.type(detail(dialog), "the payments rewrite");
    await user.click(within(dialog).getByLabelText("Team member"));
    expect(detail(dialog).value).toBe("the payments rewrite");
    expect(area(dialog).value).toContain("the payments rewrite");
    await user.click(within(dialog).getByLabelText("Thank you"));
    expect(detail(dialog).value).toBe("");
    expect(area(dialog).value).toContain(THANK_YOU);
    expect(area(dialog).value).not.toContain("the payments rewrite");
  });
});
