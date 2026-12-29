// @vitest-environment happy-dom
// Find people: "Suggest people at <Company>" (the API searches public
// profiles), the three groups, Add to Outreach, and the one fallback link when
// suggestions cannot help. The API is mocked; every person is made up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ApplicationWithTimeline, MeResponse, OutreachPerson, PeopleSuggestions } from "@dogear/shared";

vi.mock("../../../lib/api", async () => ({
  api: {
    suggestPeople: vi.fn(),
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

import { api, ApiRequestError } from "../../../lib/api";
import { OutreachSection } from "./OutreachSection";

const mocked = api as unknown as Record<"suggestPeople" | "createPerson" | "getMe" | "listKnownPeople", ReturnType<typeof vi.fn>>;

const job = (over: Partial<ApplicationWithTimeline> = {}): ApplicationWithTimeline => ({
  id: "job1",
  company: "Acme & Sons",
  roleTitle: "Software Engineer II, Azure Networking",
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
  people: [],
  ...over,
});
const me: MeResponse = { id: "u", email: "t@example.com", profile: { name: "Sam Rivera", school: "Fisk University", targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" } };

const result = (over: Partial<PeopleSuggestions> = {}): PeopleSuggestions => ({
  recruiters: [
    { name: "Jordan Ellis", title: "Technical Recruiter, Cloud & AI", company: "Acme and Sons, Inc.", location: "Seattle, Washington", url: "https://www.linkedin.com/in/jordan-ellis-fake", linkLabel: "LinkedIn", recruitsFor: "Cloud & AI" },
    { name: "Avery Okafor", title: "Talent Acquisition Partner", url: "https://careers.example.com/team/avery", linkLabel: "careers.example.com" },
  ],
  hiringTeam: [{ name: "Riley Marsh", title: "Engineering Manager", company: "Acme and Sons, Inc.", url: "https://www.linkedin.com/in/riley-marsh-fake", linkLabel: "LinkedIn" }],
  school: [{ name: "Quinn Tanaka", title: "Software Engineer", company: "Acme and Sons, Inc.", url: "https://www.linkedin.com/in/quinn-tanaka-fake", linkLabel: "LinkedIn", connection: "Studied at Fisk University" }],
  schoolName: "Fisk University",
  hiddenCount: 2,
  smallTeam: false,
  limit: 10,
  periodDays: 1,
  remaining: 9,
  ...over,
});
const empty = (over: Partial<PeopleSuggestions> = {}) => result({ recruiters: [], hiringTeam: [], school: [], hiddenCount: 0, smallTeam: true, ...over });

let client: QueryClient;
function renderSection(application = job()) {
  return render(
    <QueryClientProvider client={client}>
      <OutreachSection application={application} />
    </QueryClientProvider>,
  );
}
const area = () => screen.getByRole("region", { name: "Find people" });
const suggestButton = () => within(area()).getByRole("button", { name: "Suggest people at Acme & Sons" });
const noGoogle = () => expect(document.querySelectorAll('a[href*="google."]')).toHaveLength(0);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getMe.mockResolvedValue(me);
  mocked.listKnownPeople.mockResolvedValue({ people: [] });
  mocked.createPerson.mockImplementation(async (_id: string, input: { name: string }) => ({ id: "new", ...input }) as unknown as OutreachPerson);
});
afterEach(cleanup);

describe("before searching", () => {
  it("one button and its helper; no links and no Google anywhere", () => {
    renderSection();
    expect(suggestButton()).toBeTruthy();
    expect(within(area()).getByText("Searches public profiles. Uses 1 of your 10 daily lookups.")).toBeTruthy();
    expect(within(area()).queryAllByRole("link")).toHaveLength(0);
    noGoogle();
    expect(document.querySelectorAll("[style]")).toHaveLength(0);
  });
});

describe("searching and results", () => {
  it("announces Searching..., then moves focus to the results heading", async () => {
    let resolve!: (v: PeopleSuggestions) => void;
    mocked.suggestPeople.mockReturnValue(new Promise<PeopleSuggestions>((r) => (resolve = r)));
    const user = userEvent.setup();
    renderSection();
    await user.click(suggestButton());
    const status = within(area()).getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toBe("Searching...");
    await act(async () => resolve(result()));
    const heading = await within(area()).findByRole("heading", { name: "Suggestions at Acme & Sons" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(status.textContent).toBe("");
    expect(mocked.suggestPeople).toHaveBeenCalledWith("job1");
  });

  it("three groups with their rows, tags, links and buttons named with the person", async () => {
    mocked.suggestPeople.mockResolvedValue(result());
    const user = userEvent.setup();
    renderSection();
    await user.click(suggestButton());
    await within(area()).findByRole("heading", { name: "Suggestions at Acme & Sons" });
    const groups = within(area()).getAllByRole("group").map((g) => g.getAttribute("aria-labelledby") && within(g).getAllByRole("heading")[0]!.textContent);
    expect(groups).toEqual(["Recruiters", "Hiring team", "From Fisk University"]);

    const recruiters = within(area()).getByRole("group", { name: "Recruiters" });
    const jordan = within(recruiters).getAllByRole("listitem")[0]!;
    expect(jordan.textContent).toContain("JE");
    // "<title> at <company>", the company from the person's own profile.
    expect(jordan.querySelector(".suggest-title")?.textContent).toBe("Technical Recruiter, Cloud & AI at Acme and Sons, Inc.");
    // No company string: the title alone.
    expect(within(recruiters).getAllByRole("listitem")[1]!.querySelector(".suggest-title")?.textContent).toBe("Talent Acquisition Partner");
    expect(within(area()).getByRole("group", { name: "Hiring team" }).querySelector(".suggest-title")?.textContent).toBe("Engineering Manager at Acme and Sons, Inc.");
    expect(jordan.textContent).toContain("Recruits for: Cloud & AI");
    expect(jordan.textContent).toContain("Seattle, Washington");
    const open = within(jordan).getByRole("link", { name: "LinkedIn profile of Jordan Ellis (opens in a new tab)" });
    expect(open.getAttribute("href")).toBe("https://www.linkedin.com/in/jordan-ellis-fake");
    expect(open.getAttribute("target")).toBe("_blank");
    expect(open.getAttribute("rel")).toBe("noopener noreferrer");
    expect(within(jordan).getByRole("button", { name: "Add Jordan Ellis to Outreach" })).toBeTruthy();
    // A non-LinkedIn address shows its host.
    expect(within(recruiters).getByRole("link", { name: "careers.example.com profile of Avery Okafor (opens in a new tab)" })).toBeTruthy();

    const school = within(area()).getByRole("group", { name: "From Fisk University" });
    expect(school.textContent).toContain("Studied at Fisk University");
    expect(school.querySelector(".suggest-title")?.textContent).toBe("Software Engineer at Acme and Sons, Inc.");
    expect(school.textContent).not.toContain("Recruits for");

    expect(area().textContent).toContain("Profiles can be out of date. Check before you reach out.");
    // hiddenCount stays in the response but is not shown.
    expect(area().textContent).not.toMatch(/hidden|no current role/);
    expect(area().textContent).not.toContain("Small team");
    expect(area().textContent).toContain("9 left today");
    noGoogle();
    expect(document.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("a small team: the note; no hidden-results line; empty groups are not shown", async () => {
    mocked.suggestPeople.mockResolvedValue(result({ hiringTeam: [], school: [], schoolName: undefined, smallTeam: true, hiddenCount: 1 }));
    const user = userEvent.setup();
    renderSection();
    await user.click(suggestButton());
    await within(area()).findByRole("heading", { name: "Suggestions at Acme & Sons" });
    expect(area().textContent).toContain("Small team: these are likely most of the recruiting and HR people at this company.");
    expect(area().textContent).not.toMatch(/hidden|no current role/);
    expect(within(area()).queryByRole("group", { name: "Hiring team" })).toBeNull();
    expect(within(area()).queryByRole("heading", { name: /^From / })).toBeNull();
  });

  it("Add to Outreach creates the person with the existing fields, then shows Added", async () => {
    mocked.suggestPeople.mockResolvedValue(result());
    const user = userEvent.setup();
    renderSection();
    await user.click(suggestButton());
    await user.click(await within(area()).findByRole("button", { name: "Add Jordan Ellis to Outreach" }));
    expect(mocked.createPerson).toHaveBeenCalledWith("job1", { name: "Jordan Ellis", role: "Technical Recruiter, Cloud & AI", profileUrl: "https://www.linkedin.com/in/jordan-ellis-fake" });
    await waitFor(() => expect(within(area()).queryByRole("button", { name: "Add Jordan Ellis to Outreach" })).toBeNull());
    const row = within(within(area()).getByRole("group", { name: "Recruiters" })).getAllByRole("listitem")[0]!;
    expect(row.querySelector(".suggest-added")?.textContent).toBe("Added to Outreach");
  });

  it("someone already in Outreach for this job (same link) shows Added from the start", async () => {
    mocked.suggestPeople.mockResolvedValue(result());
    const user = userEvent.setup();
    const dana = { id: "p1", name: "Riley M.", role: null, profileUrl: "https://linkedin.com/in/riley-marsh-fake/", note: null, status: "to_contact", followUpOn: null, followUpSuggested: false, jobCount: 1, touches: [], createdAt: "x", updatedAt: "x" } as OutreachPerson;
    renderSection(job({ people: [dana] }));
    await user.click(suggestButton());
    const hiring = await within(area()).findByRole("group", { name: "Hiring team" });
    expect(within(hiring).queryByRole("button", { name: /to Outreach/ })).toBeNull();
    expect(hiring.textContent).toContain("Added");
  });

  it("the result is kept for the session: reopening shows it without a new lookup; Search again is a new one", async () => {
    mocked.suggestPeople.mockResolvedValue(result());
    const user = userEvent.setup();
    const first = renderSection();
    await user.click(suggestButton());
    await within(area()).findByRole("heading", { name: "Suggestions at Acme & Sons" });
    first.unmount();
    renderSection();
    expect(within(area()).getByRole("heading", { name: "Suggestions at Acme & Sons" })).toBeTruthy();
    expect(within(area()).queryByRole("button", { name: /^Suggest people/ })).toBeNull();
    expect(mocked.suggestPeople).toHaveBeenCalledTimes(1);
    mocked.suggestPeople.mockResolvedValue(result({ remaining: 8 }));
    await user.click(within(area()).getByRole("button", { name: "Search again" }));
    await waitFor(() => expect(area().textContent).toContain("8 left today"));
    expect(mocked.suggestPeople).toHaveBeenCalledTimes(2);
  });

  it("with none left today there is no Search again", async () => {
    mocked.suggestPeople.mockResolvedValue(result({ remaining: 0 }));
    const user = userEvent.setup();
    renderSection();
    await user.click(suggestButton());
    await waitFor(() => expect(area().textContent).toContain("0 left today"));
    expect(within(area()).queryByRole("button", { name: "Search again" })).toBeNull();
  });
});

describe("the fallback link, with a one-line reason", () => {
  const cases: [string, () => unknown, string][] = [
    ["unavailable (503, no key)", () => mocked.suggestPeople.mockRejectedValue(new ApiRequestError(503, "suggestions_unavailable", "x")), "Suggestions aren't available right now."],
    ["provider failure (502)", () => mocked.suggestPeople.mockRejectedValue(new ApiRequestError(502, "suggestions_unavailable", "x")), "Suggestions aren't available right now."],
    ["lookup limit (429)", () => mocked.suggestPeople.mockRejectedValue(new ApiRequestError(429, "lookup_limit", "You've used your 10 suggestions for today. Try again later.")), "You've used your 10 suggestions for today. Try again later."],
    ["too many requests (429)", () => mocked.suggestPeople.mockRejectedValue(new ApiRequestError(429, "rate_limited", "Too many requests. Wait a moment and try again.")), "Too many requests. Wait a moment and try again."],
    ["nobody found", () => mocked.suggestPeople.mockResolvedValue(empty()), "No suggestions found at Acme & Sons."],
  ];

  it.each(cases)("%s: without a company page, 'Find the company on LinkedIn'", async (_label, arrange, reason) => {
    arrange();
    const user = userEvent.setup();
    renderSection();
    await user.click(suggestButton());
    const text = await within(area()).findByText(reason);
    // Errors are announced politely; "nobody found" is a result: focus moves to its heading.
    if (reason.startsWith("No suggestions")) await waitFor(() => expect(document.activeElement?.textContent).toBe("Suggestions at Acme & Sons"));
    else expect(text.closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
    const links = within(area()).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]!.textContent).toBe("Find the company on LinkedIn (opens in a new tab)");
    expect(links[0]!.getAttribute("href")).toBe("https://www.linkedin.com/search/results/companies/?keywords=Acme%20%26%20Sons");
    expect(links[0]!.getAttribute("rel")).toBe("noopener noreferrer");
    noGoogle();
  });

  it.each(cases)("%s: with the company page saved, its People tab", async (_label, arrange, reason) => {
    arrange();
    const user = userEvent.setup();
    renderSection(job({ linkedinCompanyUrl: "https://www.linkedin.com/company/acme-sons/" }));
    await user.click(suggestButton());
    await within(area()).findByText(reason);
    const link = within(area()).getByRole("link", { name: "See Acme & Sons's people on LinkedIn (opens in a new tab)" });
    expect(link.getAttribute("href")).toBe("https://www.linkedin.com/company/acme-sons/people/?keywords=recruiter");
  });
});

describe("wording that follows the lookup settings", () => {
  it("before searching, from /me: monthly, and every N days", async () => {
    mocked.getMe.mockResolvedValue({ ...me, peopleLookups: { limit: 40, periodDays: 30 } });
    renderSection();
    await waitFor(() => expect(area().textContent).toContain("Searches public profiles. Uses 1 of your 40 monthly lookups."));
    cleanup();
    mocked.getMe.mockResolvedValue({ ...me, peopleLookups: { limit: 15, periodDays: 7 } });
    renderSection();
    await waitFor(() => expect(area().textContent).toContain("Searches public profiles. Uses 1 of your 15 lookups every 7 days."));
  });

  it("after a search, from the result: 'left this month'", async () => {
    mocked.suggestPeople.mockResolvedValue(result({ limit: 40, periodDays: 30, remaining: 12 }));
    const user = userEvent.setup();
    renderSection();
    await user.click(suggestButton());
    await waitFor(() => expect(area().textContent).toContain("12 left this month"));
  });
});
