// @vitest-environment happy-dom
// Outreach in the job drawer, slice 1: people, their status, add, edit and
// remove. The API is mocked; names and links are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { ApplicationWithTimeline, OutreachPerson } from "@dogear/shared";

vi.mock("../../../lib/api", async () => ({
  api: { createPerson: vi.fn(), updatePerson: vi.fn(), removePersonFromJob: vi.fn(), createTouch: vi.fn(), deleteTouch: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../../lib/api-client")>("../../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../../lib/api";
import { OutreachSection } from "./OutreachSection";

const mocked = api as unknown as Record<"createPerson" | "updatePerson" | "removePersonFromJob" | "createTouch" | "deleteTouch", ReturnType<typeof vi.fn>>;

const person = (over: Partial<OutreachPerson> = {}): OutreachPerson => ({
  id: "p1",
  name: "Dana Whitfield",
  role: "Technical recruiter",
  profileUrl: "https://www.linkedin.com/in/dana-example",
  note: "Met at the career fair.",
  status: "to_contact",
  followUpOn: null,
  followUpSuggested: false,
  jobCount: 1,
  touches: [],
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  ...over,
});

const job = (people: OutreachPerson[]): ApplicationWithTimeline => ({
  id: "job1",
  company: "Acme",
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
});

function renderSection(people: OutreachPerson[]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <OutreachSection application={job(people)} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.createPerson.mockResolvedValue(person());
  mocked.updatePerson.mockResolvedValue(person());
  mocked.removePersonFromJob.mockResolvedValue(undefined);
  mocked.createTouch.mockResolvedValue(person());
  mocked.deleteTouch.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function emulateWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const max = /max-width:\s*(\d+)px/.exec(query);
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

const noStyleAttributes = (container: HTMLElement) => expect(container.querySelectorAll("[style]")).toHaveLength(0);

describe("the Outreach section", () => {
  it("starts empty with a count and an add button", () => {
    const { container } = renderSection([]);
    const section = screen.getByRole("region", { name: "Outreach" });
    expect(within(section).getByText("0 people")).toBeTruthy();
    expect(within(section).getByText("No one yet.")).toBeTruthy();
    expect(within(section).getByRole("button", { name: "+ Add person" })).toBeTruthy();
    noStyleAttributes(container);
  });

  it("shows each person with their role, status word, note and a safe profile link", () => {
    const { container } = renderSection([person(), person({ id: "p2", name: "Sam Ortiz", role: null, profileUrl: null, note: null, status: "replied" })]);
    expect(screen.getByText("2 people")).toBeTruthy();
    const cards = screen.getAllByRole("listitem");
    expect(within(cards[0]!).getByText("Technical recruiter")).toBeTruthy();
    expect(within(cards[0]!).getByText("Met at the career fair.")).toBeTruthy();
    expect(within(cards[0]!).getByRole("button", { name: "Status for Dana Whitfield: To contact" })).toBeTruthy();
    const link = within(cards[0]!).getByRole("link", { name: /^LinkedIn profile of Dana Whitfield/ });
    expect(link.getAttribute("href")).toBe("https://www.linkedin.com/in/dana-example");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(within(cards[1]!).queryByRole("link")).toBeNull();
    expect(container.querySelector(".outreach-status--replied")?.textContent).toBe("Replied▾");
    // The card has no separate status row or select any more.
    expect(container.querySelector("select")).toBeNull();
    noStyleAttributes(container);
  });

  it("labels a profile link that is not on LinkedIn just 'Profile'; Edit and Remove stay without a link", () => {
    const { container } = renderSection([
      person({ profileUrl: "https://janedoe.example/about" }),
      person({ id: "p2", name: "Sam Ortiz", profileUrl: null }),
    ]);
    expect(screen.getByRole("link", { name: /^Profile of Dana Whitfield/ })).toBeTruthy();
    const feet = container.querySelectorAll(".outreach-person-foot");
    expect(feet[1]!.classList.contains("outreach-person-foot--no-link")).toBe(true);
    expect(within(feet[1] as HTMLElement).getByRole("button", { name: "Edit Sam Ortiz" })).toBeTruthy();
    expect(within(feet[1] as HTMLElement).getByRole("button", { name: "Remove Sam Ortiz" })).toBeTruthy();
  });
});

describe("the status menu on the tag", () => {
  it("opens a menu of the four statuses with a check on the current one", async () => {
    const user = userEvent.setup();
    const { container } = renderSection([person({ status: "messaged" })]);
    const tag = screen.getByRole("button", { name: "Status for Dana Whitfield: Messaged" });
    expect(tag.getAttribute("aria-haspopup")).toBe("menu");
    expect(tag.getAttribute("aria-expanded")).toBe("false");
    await user.click(tag);
    expect(tag.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Status for Dana Whitfield" });
    const items = within(menu).getAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["To contact", "Messaged✓", "Replied", "No reply"]);
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["false", "true", "false", "false"]);
    expect(document.activeElement).toBe(items[1]);
    expect(menu.classList.contains("menu-panel")).toBe(true);
    noStyleAttributes(container);
  });

  it("choosing a status changes it, closes the menu and returns focus to the tag", async () => {
    const user = userEvent.setup();
    renderSection([person()]);
    const tag = screen.getByRole("button", { name: "Status for Dana Whitfield: To contact" });
    await user.click(tag);
    await user.click(screen.getByRole("menuitemradio", { name: "Replied" }));
    expect(mocked.updatePerson).toHaveBeenCalledWith("p1", { status: "replied" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(tag);
  });

  it("works from the keyboard: arrows move, Enter chooses", async () => {
    const user = userEvent.setup();
    renderSection([person()]);
    screen.getByRole("button", { name: "Status for Dana Whitfield: To contact" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("To contact✓");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Replied");
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement?.textContent).toBe("Messaged");
    await user.keyboard("{Enter}");
    expect(mocked.updatePerson).toHaveBeenCalledWith("p1", { status: "messaged" });
  });

  it("Escape closes without a change and returns focus; choosing the current status sends nothing", async () => {
    const user = userEvent.setup();
    renderSection([person()]);
    const tag = screen.getByRole("button", { name: "Status for Dana Whitfield: To contact" });
    await user.click(tag);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(tag.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(tag);
    await user.click(tag);
    await user.click(screen.getByRole("menuitemradio", { name: /To contact/ }));
    expect(mocked.updatePerson).not.toHaveBeenCalled();
  });

  it("a click outside closes it", async () => {
    const user = userEvent.setup();
    renderSection([person()]);
    await user.click(screen.getByRole("button", { name: "Status for Dana Whitfield: To contact" }));
    await user.click(screen.getByText("Outreach"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("on a phone it opens in the bottom sheet", async () => {
    emulateWidth(390);
    const user = userEvent.setup();
    renderSection([person()]);
    await user.click(screen.getByRole("button", { name: "Status for Dana Whitfield: To contact" }));
    const sheet = await screen.findByRole("dialog", { name: "Status for Dana Whitfield" });
    expect(sheet.classList.contains("bottom-sheet")).toBe(true);
    const menu = within(sheet).getByRole("menu");
    expect(menu.classList.contains("menu-panel")).toBe(false);
    await user.click(within(menu).getByRole("menuitemradio", { name: "No reply" }));
    expect(mocked.updatePerson).toHaveBeenCalledWith("p1", { status: "no_reply" });
  });
});

describe("adding and editing a person", () => {
  it("needs a name and an https link, then adds the person", async () => {
    renderSection([]);
    fireEvent.click(screen.getByRole("button", { name: "+ Add person" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a person" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add person" }));
    expect(await within(dialog).findByText("Enter a name.")).toBeTruthy();
    expect(within(dialog).getByLabelText(/^Name/).getAttribute("aria-invalid")).toBe("true");
    expect(describedText(within(dialog).getByLabelText(/^Name/))).toBe("Enter a name.");

    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: "  Dana Whitfield " } });
    fireEvent.change(within(dialog).getByLabelText(/^Profile link/), { target: { value: "http://www.linkedin.com/in/dana" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add person" }));
    expect(await within(dialog).findByText("Use a link that starts with https://.")).toBeTruthy();
    expect(mocked.createPerson).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/^Profile link/), { target: { value: "https://www.linkedin.com/in/dana" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Add person" }));
    });
    expect(mocked.createPerson).toHaveBeenCalledWith("job1", {
      name: "Dana Whitfield",
      role: null,
      profileUrl: "https://www.linkedin.com/in/dana",
      note: null,
      status: "to_contact",
    });
  });

  it("an edit sends only what changed", async () => {
    renderSection([person()]);
    fireEvent.click(screen.getByRole("button", { name: "Edit Dana Whitfield" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit person" });
    fireEvent.change(within(dialog).getByLabelText(/^Role/), { target: { value: "" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(mocked.updatePerson).toHaveBeenCalledWith("p1", { role: null });
  });
});

describe("removing a person from the job", () => {
  it("says plainly that someone on no other job is deleted with their history", async () => {
    renderSection([person()]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Dana Whitfield" }));
    const confirm = screen.getByRole("group", { name: "Confirm removal" });
    expect(confirm.textContent).toContain(
      "Remove Dana Whitfield from this job? Dana Whitfield is not on any other job, so Dana Whitfield and their history will be deleted.",
    );
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Yes, remove"));
    await act(async () => {
      fireEvent.click(within(confirm).getByRole("button", { name: "Yes, remove" }));
    });
    expect(mocked.removePersonFromJob).toHaveBeenCalledWith("job1", "p1");
  });

  it("says they stay when another job uses them, and No keeps them", () => {
    renderSection([person({ jobCount: 2 })]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Dana Whitfield" }));
    const confirm = screen.getByRole("group", { name: "Confirm removal" });
    expect(confirm.textContent).toContain("Remove Dana Whitfield from this job? Dana Whitfield stays on your other job.");
    fireEvent.click(within(confirm).getByRole("button", { name: "No" }));
    expect(screen.queryByRole("group", { name: "Confirm removal" })).toBeNull();
    expect(mocked.removePersonFromJob).not.toHaveBeenCalled();
  });
});

// --- Slice 2: history, follow-up date, close-out, logging a touch -------------------
// "Today" is Friday, Dec 25, 2026: the suggested follow-up is Thursday, Dec 31.
const touch = (id: string, kind: OutreachPerson["touches"][number]["kind"], occurredOn: string, replied = false, note: string | null = null) => ({
  id,
  kind,
  occurredOn,
  replied,
  note,
  createdAt: `${occurredOn}T12:00:00.000Z`,
});

describe("the history fold", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 25, 10, 0));
  });
  afterEach(() => vi.useRealTimers());

  it("is closed by default, shows a count, and lists each touch newest last", async () => {
    const user = userEvent.setup();
    const { container } = renderSection([
      person({ status: "replied", touches: [touch("t1", "connection_request", "2026-12-21"), touch("t2", "message", "2026-12-23", true, "Said to apply online")] }),
    ]);
    const toggle = screen.getByRole("button", { name: /History/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("2");
    expect(screen.queryByText("Dec 21 · Connection request")).toBeNull();
    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const rows = within(screen.getByRole("list", { name: "History for Dana Whitfield" })).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".outreach-entry-line > span")?.textContent)).toEqual(["Dec 21 · Connection request", "Dec 23 · Message"]);
    expect(within(rows[1]!).getByText("Replied")).toBeTruthy();
    expect(within(rows[1]!).getByText("Said to apply online")).toBeTruthy();
    noStyleAttributes(container);
  });

  it("is hidden when there are no entries", () => {
    renderSection([person()]);
    expect(screen.queryByRole("button", { name: /History/ })).toBeNull();
    expect(screen.queryByText("None yet")).toBeNull();
    expect(screen.queryByText("History")).toBeNull();
  });

  it("an entry can be removed after a plain confirm; No keeps it", async () => {
    const user = userEvent.setup();
    renderSection([person({ status: "messaged", followUpOn: "2026-12-31", followUpSuggested: true, touches: [touch("t1", "message", "2026-12-23")] })]);
    await user.click(screen.getByRole("button", { name: /History/ }));
    await user.click(screen.getByRole("button", { name: "Remove Dec 23 · Message" }));
    const confirm = screen.getByRole("group", { name: "Confirm removal" });
    expect(confirm.textContent).toContain("Remove this entry?");
    await user.click(within(confirm).getByRole("button", { name: "No" }));
    expect(mocked.deleteTouch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Remove Dec 23 · Message" }));
    await act(async () => {
      await user.click(within(screen.getByRole("group", { name: "Confirm removal" })).getByRole("button", { name: "Yes, remove" }));
    });
    expect(mocked.deleteTouch).toHaveBeenCalledWith("p1", "t1");
    // Removing an entry asks for nothing else: no status or follow-up change.
    expect(mocked.updatePerson).not.toHaveBeenCalled();
  });

  it("entries cannot be edited", async () => {
    const user = userEvent.setup();
    renderSection([person({ touches: [touch("t1", "message", "2026-12-23")] })]);
    await user.click(screen.getByRole("button", { name: /History/ }));
    const list = screen.getByRole("list", { name: "History for Dana Whitfield" });
    expect(within(list).queryByRole("button", { name: /^Edit/ })).toBeNull();
  });
});

describe("the follow-up strip", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 25, 10, 0));
  });
  afterEach(() => vi.useRealTimers());

  it("shows 'Follow up Dec 31' with Suggested, and one Log a touch button; nothing else", () => {
    const { container } = renderSection([person({ status: "messaged", followUpOn: "2026-12-31", followUpSuggested: true, touches: [touch("t1", "message", "2026-12-25")] })]);
    const strip = container.querySelector(".outreach-strip") as HTMLElement;
    expect(strip.textContent).toBe("Follow up Dec 31 SuggestedLog a touch");
    expect(within(strip).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Log a touch for Dana Whitfield"]);
    expect(within(strip).getByRole("button").classList.contains("button-primary")).toBe(true);
    expect(strip.textContent).not.toMatch(/deadline/i);
    // No inline editor any more.
    expect(screen.queryByRole("button", { name: /follow-up date for/i })).toBeNull();
  });

  // Fix round 1: a missed follow-up reads in the past tense.
  it("a follow-up date before today reads 'Follow-up was due <date>'", () => {
    const { container } = renderSection([person({ status: "messaged", followUpOn: "2026-12-20", followUpSuggested: false, touches: [touch("t1", "message", "2026-12-15")] })]);
    const strip = container.querySelector(".outreach-strip") as HTMLElement;
    expect(strip.textContent).toContain("Follow-up was due Dec 20");
  });

  it("a date set by hand has no Suggested tag; with none it says No follow-up date", () => {
    const { container } = renderSection([person({ followUpOn: "2027-01-08", followUpSuggested: false }), person({ id: "p2", name: "Sam Ortiz" })]);
    const strips = container.querySelectorAll(".outreach-strip");
    expect(strips[0]!.textContent).toBe("Follow up Jan 8Log a touch");
    expect(strips[1]!.textContent).toBe("No follow-up dateLog a touch");
  });
});

describe("the Edit dialog's follow-up date", () => {
  it("can be changed (set by hand) or cleared", async () => {
    const user = userEvent.setup();
    renderSection([person({ followUpOn: "2026-12-31", followUpSuggested: true })]);
    await user.click(screen.getByRole("button", { name: "Edit Dana Whitfield" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit person" });
    const input = within(dialog).getByLabelText(/^Follow-up date/) as HTMLInputElement;
    expect(input.value).toBe("2026-12-31");
    fireEvent.change(input, { target: { value: "2027-01-08" } });
    await act(async () => {
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(mocked.updatePerson).toHaveBeenCalledWith("p1", { followUpOn: "2027-01-08" });
  });

  it("Clear sends no date", async () => {
    const user = userEvent.setup();
    renderSection([person({ followUpOn: "2026-12-31", followUpSuggested: true })]);
    await user.click(screen.getByRole("button", { name: "Edit Dana Whitfield" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit person" });
    await user.click(within(dialog).getByRole("button", { name: "Clear the follow-up date" }));
    expect((within(dialog).getByLabelText(/^Follow-up date/) as HTMLInputElement).value).toBe("");
    await act(async () => {
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(mocked.updatePerson).toHaveBeenCalledWith("p1", { followUpOn: null });
  });

  it("is not in the Add dialog", async () => {
    const user = userEvent.setup();
    renderSection([]);
    await user.click(screen.getByRole("button", { name: "+ Add person" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a person" });
    expect(within(dialog).queryByLabelText(/^Follow-up date/)).toBeNull();
  });
});

describe("the close-out offer", () => {
  it("with replies recorded by the status tag (no flag on any entry): Replied hides it", () => {
    const three = [touch("t1", "connection_request", "2026-12-10"), touch("t2", "message", "2026-12-15"), touch("t3", "email", "2026-12-21")];
    renderSection([person({ status: "messaged", touches: three }), person({ id: "p2", name: "Sam Ortiz", status: "replied", touches: three })]);
    expect(screen.getAllByText("Three tries, no reply.")).toHaveLength(1);
    expect(screen.getByRole("group", { name: "Close out Dana Whitfield" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Close out Sam Ortiz" })).toBeNull();
  });

  it("after three tries with no reply: Close out sets No reply", async () => {
    const user = userEvent.setup();
    renderSection([
      person({
        status: "messaged",
        followUpOn: "2026-12-31",
        followUpSuggested: true,
        touches: [touch("t1", "connection_request", "2026-12-10"), touch("t2", "message", "2026-12-15"), touch("t3", "email", "2026-12-21")],
      }),
    ]);
    const offer = screen.getByRole("group", { name: "Close out Dana Whitfield" });
    expect(offer.textContent).toContain("Three tries, no reply. Close it out?");
    await act(async () => {
      await user.click(within(offer).getByRole("button", { name: "Close out" }));
    });
    expect(mocked.updatePerson).toHaveBeenCalledWith("p1", { status: "no_reply" });
  });

  it("not before three tries, or after a reply", () => {
    renderSection([
      person({ status: "messaged", touches: [touch("t1", "message", "2026-12-10"), touch("t2", "email", "2026-12-15")] }),
      person({ id: "p2", name: "Sam Ortiz", status: "replied", touches: [touch("a", "message", "2026-12-10"), touch("b", "email", "2026-12-15"), touch("c", "call", "2026-12-21", true)] }),
    ]);
    expect(screen.queryByText("Three tries, no reply. Close it out?")).toBeNull();
  });
});

describe("logging a touch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 25, 10, 0));
  });
  afterEach(() => vi.useRealTimers());

  const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Log a touch for Dana Whitfield" }));
    return screen.findByRole("dialog", { name: "Log a touch" });
  };
  const fieldOrder = (dialog: HTMLElement) =>
    [...dialog.querySelectorAll("legend, .field-label, .touch-followup-line p")].map((e) => e.textContent?.replace(/ · Optional$/, ""));

  it("in order: kind chips, Date (today), Note, then one collapsed line 'Follow up Dec 31 · Suggested' with Change", async () => {
    const user = userEvent.setup();
    const { container } = renderSection([person()]);
    const dialog = await openDialog(user);
    expect(within(dialog).getByText("Dana Whitfield")).toBeTruthy();
    expect(within(dialog).getAllByRole("radio").map((k) => k.closest("label")?.textContent)).toEqual(["Connection request", "Message", "Email", "Call"]);
    expect(fieldOrder(dialog)).toEqual(["What did you do?", "Date", "Note", "Follow up Dec 31 Suggested"]);
    expect((within(dialog).getByLabelText(/^Date/) as HTMLInputElement).value).toBe("2026-12-25");
    // Collapsed: no date input until Change. No "They replied" any more.
    expect(within(dialog).queryByLabelText(/^Follow up on/)).toBeNull();
    expect(within(dialog).queryByLabelText("They replied")).toBeNull();
    expect(dialog.textContent).not.toMatch(/deadline/i);
    noStyleAttributes(container);

    await user.click(within(dialog).getByLabelText("Message"));
    fireEvent.change(within(dialog).getByLabelText(/^Note/), { target: { value: " After they accepted " } });
    await act(async () => {
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(mocked.createTouch).toHaveBeenCalledWith("p1", { kind: "message", occurredOn: "2026-12-25", replied: false, note: "After they accepted" });
  });

  it("an earlier date moves the suggestion; Change reveals the date with help and Clear; a changed date is sent", async () => {
    const user = userEvent.setup();
    renderSection([person()]);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByLabelText("Email"));
    fireEvent.change(within(dialog).getByLabelText(/^Date/), { target: { value: "2026-12-23" } });
    expect(dialog.querySelector(".touch-followup-line")?.textContent).toContain("Follow up Dec 29");
    await user.click(within(dialog).getByRole("button", { name: "Change the follow-up date" }));
    const followUp = within(dialog).getByLabelText(/^Follow up on/) as HTMLInputElement;
    expect(followUp.value).toBe("2026-12-29");
    expect(within(dialog).queryByText("Suggested. You can change it.")).toBeNull(); // copy sweep
    expect(within(dialog).getByRole("button", { name: "Clear the follow-up date" })).toBeTruthy();
    fireEvent.change(followUp, { target: { value: "2027-01-05" } });
    await act(async () => {
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(mocked.createTouch).toHaveBeenCalledWith("p1", { kind: "email", occurredOn: "2026-12-23", replied: false, note: null, followUpOn: "2027-01-05" });
  });

  it("Clear in the dialog saves the touch with no follow-up date", async () => {
    const user = userEvent.setup();
    renderSection([person()]);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByLabelText("Call"));
    await user.click(within(dialog).getByRole("button", { name: "Change the follow-up date" }));
    await user.click(within(dialog).getByRole("button", { name: "Clear the follow-up date" }));
    await act(async () => {
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(mocked.createTouch).toHaveBeenCalledWith("p1", { kind: "call", occurredOn: "2026-12-25", replied: false, note: null, followUpOn: null });
  });

  it("keeps a follow-up date set by hand, without Suggested", async () => {
    const user = userEvent.setup();
    renderSection([person({ followUpOn: "2027-01-15", followUpSuggested: false })]);
    const dialog = await openDialog(user);
    expect(dialog.querySelector(".touch-followup-line p")?.textContent).toBe("Follow up Jan 15");
  });

  it("needs a kind, and refuses a date after today", async () => {
    const user = userEvent.setup();
    renderSection([person()]);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Choose what you did.")).toBeTruthy();
    const kinds = within(dialog).getByRole("group", { name: "What did you do?" });
    expect(kinds.getAttribute("aria-invalid")).toBe("true");
    expect(describedText(kinds)).toBe("Choose what you did.");
    await user.click(within(dialog).getByLabelText("Message"));
    fireEvent.change(within(dialog).getByLabelText(/^Date/), { target: { value: "2026-12-26" } });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Cannot be in the future.")).toBeTruthy();
    expect(mocked.createTouch).not.toHaveBeenCalled();
  });
});

const describedText = (el: Element) =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? `(missing #${id})`)
    .join(" | ");
