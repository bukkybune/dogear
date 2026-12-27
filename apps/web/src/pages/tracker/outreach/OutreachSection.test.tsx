// @vitest-environment happy-dom
// Outreach in the job drawer, slice 1: people, their status, add, edit and
// remove. The API is mocked; names and links are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { ApplicationWithTimeline, OutreachPerson } from "@dogear/shared";

vi.mock("../../../lib/api", async () => ({
  api: { createPerson: vi.fn(), updatePerson: vi.fn(), removePersonFromJob: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../../lib/api-client")>("../../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../../lib/api";
import { OutreachSection } from "./OutreachSection";

const mocked = api as unknown as Record<"createPerson" | "updatePerson" | "removePersonFromJob", ReturnType<typeof vi.fn>>;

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
