// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Application, ApplicationListItem, ApplicationStatus } from "@dogear/shared";
import { Popup, type PopupDeps } from "./Popup";
import { ApiRequestError } from "./api-client";

afterEach(cleanup);

const GH = "https://boards.greenhouse.io/acme/jobs/123?gh_src=abc";

const application = (over: Partial<Application> = {}): Application => ({
  id: "11111111-1111-1111-1111-111111111111",
  company: "Acme",
  roleTitle: "Backend Engineer",
  jobUrl: null,
  source: null,
  currentStatus: "saved",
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
  ...over,
});

type Call = { path: string; method: string; body: unknown };
type Route = (call: Call) => unknown;

function setup({
  signedIn = true,
  lastStatus = "saved" as ApplicationStatus,
  page = { url: GH, title: "Backend Engineer", company: "Acme" } as {
    url: string | null;
    title: string;
    company: string;
    titleSuggestions?: string[];
    companySuggestions?: string[];
    companyPageUrl?: string | null;
  },
  match = null as null | { kind: "link" | "similar"; application: Application },
  routes = {} as Record<string, Route>,
  // The caller's Saved jobs, for "Is this one of your saved jobs?" (none by default).
  saved = [] as Application[],
} = {}) {
  const calls: Call[] = [];
  let session = signedIn;
  const stored = { status: lastStatus };
  const deps: PopupDeps = {
    hasSession: vi.fn(async () => session),
    sessionEmail: vi.fn(async () => (session ? "test2@example.com" : null)),
    loadLastStatus: vi.fn(async () => stored.status),
    saveLastStatus: vi.fn(async (status: ApplicationStatus) => {
      stored.status = status;
    }),
    signIn: vi.fn(async (_email: string, password: string) => {
      if (password !== "right") return "Email or password is incorrect.";
      session = true;
      return null;
    }),
    signOut: vi.fn(async () => {
      session = false;
    }),
    readPage: vi.fn(async () => ({ titleSuggestions: [], companySuggestions: [], companyPageUrl: null, ...page })),
    rememberCompany: vi.fn(async () => undefined),
    request: vi.fn(async (path: string, options: { method?: string; body?: unknown } = {}) => {
      const call = { path, method: options.method ?? "GET", body: options.body };
      calls.push(call);
      const key = `${call.method} ${path}`;
      if (key === "POST /applications/match") return routes[key] ? routes[key](call) : { match };
      if (key === SAVED_LIST && !routes[key]) return { applications: saved.map(listItem), hasMore: false, nextCursor: null };
      const route = routes[key];
      if (!route) throw new Error(`Unexpected request ${key}`);
      return route(call);
    }) as PopupDeps["request"],
    openTab: vi.fn(),
    webUrl: "http://localhost:5173",
  };
  const user = userEvent.setup();
  const view = render(<Popup deps={deps} />);
  return { deps, calls, user, view, stored };
}

const NEW_FORM = { name: "Save this job" };
const SAVED_LIST = "GET /applications?status=saved&limit=200";
const listItem = (a: Application): ApplicationListItem => ({ ...a, lastActivityAt: a.createdAt, nextInterview: null, peopleCount: 0 });
// The status: native radio buttons in a "Status" group, styled as chips.
const statusGroup = () => screen.getByRole("group", { name: "Status" });
const radio = (label: string) => within(statusGroup()).getByRole("radio", { name: label }) as HTMLInputElement;
const findChecked = (label: string) => screen.findByRole("radio", { name: label, checked: true });

const checked = () => (within(statusGroup()).getAllByRole("radio") as HTMLInputElement[]).find((r) => r.checked)?.closest("label")?.textContent;
const noStyleAttributes = (container: HTMLElement) => expect(container.querySelectorAll("[style]")).toHaveLength(0);
const statusMove = (status: ApplicationStatus) => (call: Call) => ({
  ...application({ jobUrl: GH, currentStatus: (call.body as { status: ApplicationStatus }).status ?? status }),
  timeline: [],
  interviews: [],
});

describe("state 4: not signed in", () => {
  it("asks to sign in, and shows the error for a wrong password", async () => {
    const { user, deps, view } = setup({ signedIn: false });
    expect(await screen.findByRole("heading", { name: "Sign in to save jobs" })).toBeTruthy();
    expect(deps.readPage).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Email"), "a@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Email or password is incorrect.");
    noStyleAttributes(view.container);
  });

  it("signs in and goes on to the page", async () => {
    const { user } = setup({ signedIn: false });
    await user.type(await screen.findByLabelText("Email"), "a@example.com");
    await user.type(screen.getByLabelText("Password"), "right");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
  });

  it("opens the web app's forgot-password page", async () => {
    const { user, deps } = setup({ signedIn: false });
    await user.click(await screen.findByRole("button", { name: "Forgot your password?" }));
    expect(deps.openTab).toHaveBeenCalledWith("http://localhost:5173/forgot-password");
  });

  it("an account made with Google is told how to set a password; new people can create an account", async () => {
    const { user, deps } = setup({ signedIn: false });
    const help = (await screen.findByText(/Signed up with Google\?/)).closest("p")!;
    expect(help.textContent).toBe("Signed up with Google? Set a password in Dogear, then sign in here.");
    await user.click(screen.getByRole("button", { name: "Set a password" }));
    expect(deps.openTab).toHaveBeenCalledWith("http://localhost:5173/forgot-password");
    await user.click(screen.getByRole("button", { name: "Create an account" }));
    expect(deps.openTab).toHaveBeenCalledWith("http://localhost:5173/signup");
  });

  it("an expired session (401 after the refresh) shows sign-in", async () => {
    setup({
      routes: {
        "POST /applications/match": () => {
          throw new ApiRequestError(401, "unauthorized", "Your session ended. Sign in again.");
        },
      },
    });
    expect(await screen.findByRole("heading", { name: "Sign in to save jobs" })).toBeTruthy();
  });
});

describe("state 1: a new job", () => {
  it("fills the fields; no heading, Site or Link is shown, but the link is still sent", async () => {
    const { calls, view } = setup();
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
    expect((screen.getByLabelText("Job title") as HTMLInputElement).value).toBe("Backend Engineer");
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe("Acme");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByText("Save this job")).toBeNull();
    expect(screen.queryByText(/Greenhouse/)).toBeNull();
    expect(screen.queryByText(/^Site$|^Link$|^Source$/)).toBeNull();
    expect(screen.queryByText(/boards\.greenhouse\.io/)).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    // Only the lookup and the Saved list so far: nothing is saved without a click.
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /applications/match", SAVED_LIST]);
    expect(calls[0]!.body).toEqual({ url: "https://boards.greenhouse.io/acme/jobs/123", company: "Acme", roleTitle: "Backend Engineer" });
    expect(screen.getAllByRole("button").filter((b) => b.classList.contains("button-primary"))).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    noStyleAttributes(view.container);
  });

  it("the status is a group of radio buttons, Saved to Offer, all shown at once", async () => {
    const { view } = setup();
    await findChecked("Saved");
    const group = statusGroup();
    expect(group.tagName).toBe("FIELDSET");
    const radios = within(group).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => r.closest("label")?.textContent)).toEqual(["Saved", "Applied", "Screen", "Interview", "Offer"]);
    expect(radios.map((r) => [r.id, r.name, r.value])).toEqual([
      ["status-saved", "status", "saved"],
      ["status-applied", "status", "applied"],
      ["status-screen", "status", "screen"],
      ["status-interview", "status", "interview"],
      ["status-offer", "status", "offer"],
    ]);
    for (const r of radios) expect(r.closest("label")?.getAttribute("for")).toBe(r.id);
    expect(checked()).toBe("Saved");
    expect(radio("Saved").closest("label")!.classList.contains("chip-checked")).toBe(true);
    expect(screen.queryByRole("button", { name: /^Status/ })).toBeNull();
    noStyleAttributes(view.container);
  });

  it("one click picks a status, on the radio or anywhere on its chip", async () => {
    const { user } = setup();
    await findChecked("Saved");
    await user.click(radio("Applied"));
    expect(checked()).toBe("Applied");
    expect(radio("Applied").closest("label")!.classList.contains("chip-checked")).toBe(true);
    expect(radio("Saved").closest("label")!.classList.contains("chip-checked")).toBe(false);
    // The chip's text is the radio's label: a click there picks it too.
    await user.click(screen.getByText("Screen"));
    expect(checked()).toBe("Screen");
  });

  it.each([
    ["Applied", "applied", "saved"],
    ["Saved", "saved", "applied"],
  ] as const)("choosing %s saves the job with status %s", async (label, status, startOn) => {
    const { user, calls, deps } = setup({ lastStatus: startOn, routes: { "POST /applications": () => application({ currentStatus: status }) } });
    await findChecked(startOn === "saved" ? "Saved" : "Applied");
    await user.click(radio(label));
    expect(deps.saveLastStatus).toHaveBeenCalledWith(status);
    // The lookup and the Saved list only: choosing a status sends nothing.
    expect(calls).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect(calls[2]!.body).toMatchObject({ status, via: "extension" });
  });

  it("creates the job with the chosen status, and remembers it for the next job", async () => {
    const { user, calls, stored } = setup({ routes: { "POST /applications": () => application({ currentStatus: "applied" }) } });
    await findChecked("Saved");
    await user.click(radio("Applied"));
    expect(stored.status).toBe("applied");
    await user.click(screen.getByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect(calls[2]!.body).toMatchObject({ status: "applied", via: "extension" });
  });

  it("starts on the last status picked", async () => {
    const { user, calls } = setup({ lastStatus: "interview", routes: { "POST /applications": () => application() } });
    expect(await findChecked("Interview")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect(calls[2]!.body).toMatchObject({ status: "interview" });
  });

  it("keyboard: Tab reaches the chosen status, arrow keys choose, and the choice is saved", async () => {
    const { user, calls } = setup({ routes: { "POST /applications": () => application({ currentStatus: "applied" }) } });
    await findChecked("Saved");
    screen.getByLabelText("Company").focus();
    await user.tab();
    // One Tab stop for the whole group: the chosen radio.
    expect(document.activeElement).toBe(radio("Saved"));
    await user.keyboard("{ArrowRight}");
    expect(checked()).toBe("Applied");
    expect(document.activeElement).toBe(radio("Applied"));
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    expect(checked()).toBe("Applied");
    // Space on a radio that is not chosen chooses it.
    radio("Screen").focus();
    await user.keyboard(" ");
    expect(checked()).toBe("Screen");
    await user.keyboard("{ArrowLeft}");
    expect(checked()).toBe("Applied");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Save job" }));
    await user.keyboard("{Enter}");
    await screen.findByRole("heading", { name: "Saved" });
    expect(calls[2]!.body).toMatchObject({ status: "applied" });
  });

  it("while saving, the status can't change", async () => {
    let release: (value: unknown) => void = () => {};
    const { user } = setup({ routes: { "POST /applications": () => new Promise((r) => (release = () => r(application()))) } });
    await findChecked("Saved");
    await user.click(screen.getByRole("button", { name: "Save job" }));
    expect((statusGroup() as HTMLFieldSetElement).disabled).toBe(true);
    await user.click(radio("Applied"));
    expect(checked()).toBe("Saved");
    release(undefined);
    await screen.findByRole("heading", { name: "Saved" });
  });

  it("saves the job (state 3) and opens it in Dogear", async () => {
    const saved = application({ jobUrl: "https://boards.greenhouse.io/acme/jobs/123", roleTitle: "Backend Engineer II" });
    const { user, calls, deps, view } = setup({ routes: { "POST /applications": () => saved } });
    const title = await screen.findByLabelText("Job title");
    await user.clear(title);
    await user.type(title, "Backend Engineer II");
    await user.click(screen.getByRole("button", { name: "Save job" }));
    expect(await screen.findByRole("heading", { name: "Saved" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST" && c.path === "/applications")).toEqual({
      path: "/applications",
      method: "POST",
      body: {
        company: "Acme",
        roleTitle: "Backend Engineer II",
        jobUrl: "https://boards.greenhouse.io/acme/jobs/123",
        // Greenhouse is an employer's application page, not a job board: no Source.
        status: "saved",
        source: null,
        via: "extension",
      },
    });
    expect(screen.getByText("Backend Engineer II")).toBeTruthy();
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(view.container.querySelector(".sticker")?.textContent).toBe("Saved");
    expect(view.container.querySelectorAll(".confetti span")).toHaveLength(5);
    expect(view.container.querySelector(".confetti")?.getAttribute("aria-hidden")).toBe("true");
    noStyleAttributes(view.container);
    await user.click(screen.getByRole("button", { name: "Open in Dogear" }));
    expect(deps.openTab).toHaveBeenCalledWith(`http://localhost:5173/tracker/${saved.id}`);
  });

  it("asks for a title and a company before saving", async () => {
    const { user, calls } = setup({ page: { url: GH, title: "", company: "" } });
    await user.click(await screen.findByRole("button", { name: "Save job" }));
    expect(screen.getByText("Enter the job title.")).toBeTruthy();
    expect(screen.getByText("Enter the company.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST" && c.path === "/applications")).toHaveLength(0);
  });

  it("a page with no web link: empty fields, no lookup, saved without a link", async () => {
    const { user, calls } = setup({
      page: { url: null, title: "", company: "" },
      routes: { "POST /applications": () => application() },
    });
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
    expect((screen.getByLabelText("Job title") as HTMLInputElement).value).toBe("");
    expect(calls).toHaveLength(0);
    await user.type(screen.getByLabelText("Job title"), "Designer");
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(screen.getByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect((calls[0]!.body as { jobUrl: unknown }).jobUrl).toBeNull();
  });

  it("shows the API's message when saving fails", async () => {
    const { user } = setup({
      routes: {
        "POST /applications": () => {
          throw new ApiRequestError(0, "network", "Could not reach Dogear. Check your connection.");
        },
      },
    });
    await user.click(await screen.findByRole("button", { name: "Save job" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not reach Dogear. Check your connection.");
  });
});

describe("suggestions when the reader was not sure", () => {
  const unsure = { url: GH, title: "", company: "", titleSuggestions: ["Support Engineer"], companySuggestions: ["Acme", "Globex"] };

  it("shows tappable chips under an empty field; a tap fills it and the chips go", async () => {
    const { user, view } = setup({ page: unsure, routes: { "POST /applications": () => application() } });
    const companies = await screen.findByRole("group", { name: "Suggestions for the company" });
    expect(within(companies).getAllByRole("button").map((b) => b.textContent)).toEqual(["Acme", "Globex"]);
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe("");
    for (const chip of within(companies).getAllByRole("button")) expect(chip.classList.contains("chip")).toBe(true);
    noStyleAttributes(view.container);

    await user.click(within(companies).getByRole("button", { name: "Globex" }));
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe("Globex");
    expect(document.activeElement).toBe(screen.getByLabelText("Company"));
    expect(screen.queryByRole("group", { name: "Suggestions for the company" })).toBeNull();
  });

  it("chips work from the keyboard", async () => {
    const { user } = setup({ page: unsure });
    const chip = within(await screen.findByRole("group", { name: "Suggestions for the job title" })).getByRole("button", { name: "Support Engineer" });
    chip.focus();
    await user.keyboard("{Enter}");
    expect((screen.getByLabelText("Job title") as HTMLInputElement).value).toBe("Support Engineer");
  });

  it("shows no chips for a field that is filled", async () => {
    setup({ page: { ...unsure, title: "Backend Engineer", company: "Acme" } });
    await screen.findByRole("form", NEW_FORM);
    expect(screen.queryByRole("group", { name: /^Suggestions/ })).toBeNull();
    expect(screen.getAllByRole("group").map((g) => g.getAttribute("aria-label") ?? g.querySelector("legend")?.textContent)).toEqual(["Status"]);
  });

  it("remembers the company for this page's host after a save, and only then", async () => {
    const { user, deps } = setup({ routes: { "POST /applications": () => application() } });
    await screen.findByRole("form", NEW_FORM);
    expect(deps.rememberCompany).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect(deps.rememberCompany).toHaveBeenCalledWith("https://boards.greenhouse.io/acme/jobs/123", "Acme");
  });

  it("does not remember anything when saving fails", async () => {
    const { user, deps } = setup({
      routes: {
        "POST /applications": () => {
          throw new ApiRequestError(0, "network", "Could not reach Dogear. Check your connection.");
        },
      },
    });
    await user.click(await screen.findByRole("button", { name: "Save job" }));
    await screen.findByRole("alert");
    expect(deps.rememberCompany).not.toHaveBeenCalled();
  });
});

describe("state 2: the same link is already saved", () => {
  it("shows the job and moves it to the next status", async () => {
    const { user, calls, view, deps } = setup({
      match: { kind: "link", application: application({ jobUrl: GH }) },
      routes: { "PATCH /applications/11111111-1111-1111-1111-111111111111/status": statusMove("applied") },
    });
    expect(await screen.findByRole("heading", { name: "Already saved" })).toBeTruthy();
    expect(screen.getByText("Backend Engineer")).toBeTruthy();
    expect(checked()).toBe("Saved");
    noStyleAttributes(view.container);

    await user.click(screen.getByRole("button", { name: "Mark as Applied" }));
    expect(calls[1]).toMatchObject({ method: "PATCH", body: { status: "applied", via: "extension" } });
    await waitFor(() => expect(checked()).toBe("Applied"));
    expect(screen.getByRole("status").textContent).toBe("Moved to Applied.");
    expect(screen.getByRole("button", { name: "Mark as Screen" })).toBeTruthy();
    // Moving a saved job does not change the new-job default.
    expect(deps.saveLastStatus).not.toHaveBeenCalled();
  });

  it("starts on the job's current status, not the remembered one", async () => {
    setup({ lastStatus: "offer", match: { kind: "link", application: application({ jobUrl: GH, currentStatus: "screen" }) } });
    expect(await findChecked("Screen")).toBeTruthy();
  });

  it("offers every status; choosing one sends nothing until the button is pressed", async () => {
    const { user, calls } = setup({
      match: { kind: "link", application: application({ jobUrl: GH }) },
      routes: { "PATCH /applications/11111111-1111-1111-1111-111111111111/status": statusMove("interview") },
    });
    await findChecked("Saved");
    expect(within(statusGroup()).getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual([
      "Saved",
      "Applied",
      "Screen",
      "Interview",
      "Offer",
      "Closed",
    ]);
    await user.click(radio("Interview"));
    expect(checked()).toBe("Interview");
    expect(calls).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Mark as Applied" })).toBeNull();

    // Back to the current status: the usual button returns.
    await user.click(radio("Saved"));
    expect(screen.getByRole("button", { name: "Mark as Applied" })).toBeTruthy();

    await user.click(radio("Interview"));
    const move = screen.getByRole("button", { name: "Move to Interview" });
    expect(move.classList.contains("button-primary")).toBe(true);
    expect(calls).toHaveLength(1);
    await user.click(move);
    expect(calls[1]).toMatchObject({ method: "PATCH", body: { status: "interview", via: "extension" } });
    expect(await screen.findByText("Moved to Interview.")).toBeTruthy();
    expect(checked()).toBe("Interview");
    expect(screen.getByRole("button", { name: "Mark as Offer" })).toBeTruthy();
  });

  it("closing from the chips saves no close reason", async () => {
    const { user, calls } = setup({
      match: { kind: "link", application: application({ jobUrl: GH, currentStatus: "offer" }) },
      routes: { "PATCH /applications/11111111-1111-1111-1111-111111111111/status": statusMove("closed") },
    });
    await findChecked("Offer");
    await user.click(radio("Closed"));
    await user.click(screen.getByRole("button", { name: "Move to Closed" }));
    expect(calls[1]!.body).toEqual({ status: "closed", via: "extension" });
  });

  it.each(["offer", "closed"] as const)("%s has no next-status button; Open in Dogear is the main one", async (status) => {
    setup({ match: { kind: "link", application: application({ jobUrl: GH, currentStatus: status }) } });
    const open = await screen.findByRole("button", { name: "Open in Dogear" });
    expect(open.classList.contains("button-primary")).toBe(true);
    expect(screen.queryByRole("button", { name: /^Mark as/ })).toBeNull();
    expect(checked()).toBe(status === "offer" ? "Offer" : "Closed");
  });

  it.each([
    ["saved", "Mark as Applied"],
    ["applied", "Mark as Screen"],
    ["screen", "Mark as Interview"],
    ["interview", "Mark as Offer"],
  ] as const)("%s → %s", async (status, label) => {
    setup({ match: { kind: "link", application: application({ jobUrl: GH, currentStatus: status }) } });
    const next = await screen.findByRole("button", { name: label });
    expect(next.classList.contains("button-primary")).toBe(true);
    expect(screen.getByRole("button", { name: "Open in Dogear" }).classList.contains("button-primary")).toBe(false);
  });
});

describe("state 5: looks like a job saved by hand", () => {
  it("with no saved link: Yes attaches this page's link, then shows state 2", async () => {
    const linked = application({ jobUrl: "https://boards.greenhouse.io/acme/jobs/123" });
    const { user, calls, view } = setup({
      match: { kind: "similar", application: application() },
      routes: { "PATCH /applications/11111111-1111-1111-1111-111111111111": () => linked },
    });
    expect(await screen.findByRole("heading", { name: "Is this the job you saved?" })).toBeTruthy();
    expect(screen.getByText("No link saved")).toBeTruthy();
    noStyleAttributes(view.container);
    expect(calls).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Yes, same job" }));
    expect(calls[1]).toEqual({
      path: "/applications/11111111-1111-1111-1111-111111111111",
      method: "PATCH",
      body: { jobUrl: "https://boards.greenhouse.io/acme/jobs/123" },
    });
    expect(await screen.findByRole("heading", { name: "Already saved" })).toBeTruthy();
  });

  it("with a different saved link: shows it; Yes keeps that link and remembers this page as an extra address", async () => {
    const { user, calls } = setup({
      match: { kind: "similar", application: application({ jobUrl: "https://acme.com/careers/77" }) },
      routes: { [`POST /applications/${application().id}/urls`]: () => ({ urls: ["https://boards.greenhouse.io/acme/jobs/123"] }) },
    });
    expect(await screen.findByText("https://acme.com/careers/77")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Yes, same job" }));
    expect(await screen.findByRole("heading", { name: "Already saved" })).toBeTruthy();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /applications/match", `POST /applications/${application().id}/urls`]);
    expect(calls[1]!.body).toEqual({ url: "https://boards.greenhouse.io/acme/jobs/123" });
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("No, save as new: the new-job form, and only Save creates a job", async () => {
    const { user, calls } = setup({
      match: { kind: "similar", application: application() },
      routes: { "POST /applications": () => application({ id: "22222222-2222-2222-2222-222222222222" }) },
    });
    await user.click(await screen.findByRole("button", { name: "No, save as new" }));
    expect(screen.getByRole("form", NEW_FORM)).toBeTruthy();
    expect(calls).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /applications/match", "POST /applications"]);
  });
});

describe("other states", () => {
  it("cannot reach Dogear: says so, and Try again looks up again", async () => {
    let fail = true;
    const { user } = setup({
      routes: {
        "POST /applications/match": () => {
          if (fail) throw new ApiRequestError(0, "network", "Could not reach Dogear. Check your connection.");
          return { match: null };
        },
      },
    });
    expect((await screen.findByRole("alert")).textContent).toBe("Could not reach Dogear. Check your connection.");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
  });

});

describe("the account menu on the d tile", () => {
  it("shows the signed-in email in a floating bubble and signs out", async () => {
    const { user, deps, view } = setup();
    await screen.findByRole("form", NEW_FORM);
    const tile = screen.getByRole("button", { name: "Account" });
    expect(tile.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(/Signed in as/)).toBeNull();

    await user.click(tile);
    expect(tile.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("dialog", { name: "Account" });
    expect(menu.textContent).toContain("Signed in as test2@example.com");
    // It floats over the form (absolutely positioned in CSS), so the form stays.
    expect(menu.classList.contains("account-menu")).toBe(true);
    expect(screen.getByRole("form", NEW_FORM)).toBeTruthy();
    const signOut = within(menu).getByRole("button", { name: "Sign out" });
    expect(document.activeElement).toBe(signOut);
    noStyleAttributes(view.container);

    await user.click(signOut);
    expect(deps.signOut).toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Sign in to save jobs" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Account" }));
  });

  it("closes on Escape and returns focus to the tile", async () => {
    const { user } = setup();
    await screen.findByRole("form", NEW_FORM);
    const tile = screen.getByRole("button", { name: "Account" });
    tile.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Account" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(tile);
    expect(tile.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on a tap outside it, and on a second tap on the tile", async () => {
    const { user, deps } = setup();
    await screen.findByRole("form", NEW_FORM);
    const tile = screen.getByRole("button", { name: "Account" });
    await user.click(tile);
    await user.click(within(screen.getByRole("dialog")).getByText(/Signed in as/));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await user.click(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(tile);
    await user.click(tile);
    await user.click(tile);
    expect(screen.queryByRole("dialog")).toBeNull();
    // A tap on a field outside closes it and leaves the focus in the field.
    await user.click(tile);
    await user.click(screen.getByLabelText("Company"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Company"));
    expect(deps.signOut).not.toHaveBeenCalled();
  });

  it("while signed out the bubble has no Sign out", async () => {
    const { user } = setup({ signedIn: false });
    await screen.findByRole("heading", { name: "Sign in to save jobs" });
    await user.click(screen.getByRole("button", { name: "Account" }));
    expect(screen.getByRole("dialog").textContent).toContain("Not signed in.");
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });
});

// --- Fix round 1 -------------------------------------------------------------------

const LI = "https://www.linkedin.com/jobs/view/4242/?trk=abc";
const APPLY = "https://acme.wd1.myworkdayjobs.com/en-US/careers/job/Backend-Engineer_R1/apply?utm_source=li";
const savedJob = (n: number, over: Partial<Application> = {}) =>
  application({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    company: `Company ${n}`,
    roleTitle: `Role ${n}`,
    createdAt: `2026-12-${String(n).padStart(2, "0")}T10:00:00.000Z`,
    ...over,
  });
const PICKER = { name: "Is this one of your saved jobs?" };

describe("Source from the link", () => {
  it("a job board link saves Source as Cold apply", async () => {
    const { user, calls } = setup({ page: { url: LI, title: "Data Analyst", company: "Acme" }, routes: { "POST /applications": () => application() } });
    await user.click(await screen.findByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect((calls.find((c) => c.method === "POST" && c.path === "/applications")!.body as { source: unknown }).source).toBe("cold_apply");
  });

  it("an unknown site leaves Source unset", async () => {
    const { user, calls } = setup({ page: { url: "https://careers.acme.com/jobs/9", title: "Data Analyst", company: "Acme" }, routes: { "POST /applications": () => application() } });
    await user.click(await screen.findByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect((calls.find((c) => c.method === "POST" && c.path === "/applications")!.body as { source: unknown }).source).toBeNull();
  });
});

describe("a title is required", () => {
  it("a title of only spaces is refused, and nothing is created", async () => {
    const { user, calls } = setup({ page: { url: GH, title: "", company: "Acme" } });
    await user.type(await screen.findByLabelText("Job title"), "   ");
    await user.click(screen.getByRole("button", { name: "Save job" }));
    expect(screen.getByText("Enter the job title.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST" && c.path === "/applications")).toBe(false);
  });
});

describe("Is this one of your saved jobs? (a page that is not recognized)", () => {
  // The apply form of a job saved from its posting: same company, similar title.
  const ACME_PAGE = { url: APPLY, title: "Backend Engineer", company: "Acme" };
  const acmeJob = (n: number, over: Partial<Application> = {}) => savedJob(n, { company: "Acme, Inc.", roleTitle: "Backend Engineer", ...over });

  it("lists the Saved jobs at the same company with a similar title, closest first, then newest", async () => {
    setup({
      page: ACME_PAGE,
      saved: [
        acmeJob(3, { roleTitle: "Backend Engineer, Payments" }),
        acmeJob(9, { roleTitle: "Backend Software Engineer" }),
        acmeJob(5),
        acmeJob(6, { roleTitle: "Product Designer" }),
        savedJob(7, { company: "Globex", roleTitle: "Backend Engineer" }),
      ],
    });
    const picker = await screen.findByRole("region", PICKER);
    const choices = within(picker).getAllByRole("button", { name: /^Backend / });
    expect(choices.map((b) => b.textContent)).toEqual([
      "Backend EngineerAcme, Inc.",
      "Backend Software EngineerAcme, Inc.",
      "Backend Engineer, PaymentsAcme, Inc.",
    ]);
    expect(within(picker).queryByText("Product Designer")).toBeNull();
    expect(within(picker).queryByText("Globex")).toBeNull();
    expect(within(picker).queryByRole("searchbox")).toBeNull();
    const secondary = screen.getByRole("button", { name: "Save as a new job" });
    expect(secondary.classList.contains("button-secondary")).toBe(true);
  });

  it("the same title at another company is never suggested: straight to the new-job form", async () => {
    setup({
      page: { url: APPLY, title: "Software Engineer", company: "Contoso" },
      saved: [
        savedJob(2, { company: "Fabrikam Health", roleTitle: "Software Engineer" }),
        savedJob(3, { company: "Northwind", roleTitle: "Software Engineer II" }),
        savedJob(4, { company: "Tailspin Electronics", roleTitle: "Engineer" }),
      ],
    });
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
    expect(screen.queryByRole("region", PICKER)).toBeNull();
  });

  it("companies match after normalizing case, punctuation and endings like Inc or US", async () => {
    setup({ page: { url: APPLY, title: "Senior Backend Engineer", company: "ACME US" }, saved: [acmeJob(2, { roleTitle: "Sr. Backend Engineer" })] });
    const picker = await screen.findByRole("region", PICKER);
    expect(within(picker).getByRole("button", { name: /^Sr\. Backend Engineer/ })).toBeTruthy();
  });

  it("no company read from the page: no suggestions, no list request, the new-job form", async () => {
    const { calls } = setup({ page: { url: APPLY, title: "Backend Engineer", company: "" }, saved: [acmeJob(2)] });
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
    expect(screen.queryByRole("region", PICKER)).toBeNull();
    expect(calls.some((c) => `${c.method} ${c.path}` === SAVED_LIST)).toBe(false);
  });

  it("no title read from the page: a company alone suggests nothing", async () => {
    const { calls } = setup({ page: { url: APPLY, title: "", company: "Acme" }, saved: [acmeJob(2)] });
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
    expect(calls.some((c) => `${c.method} ${c.path}` === SAVED_LIST)).toBe(false);
  });

  it("a tap marks the job Applied and remembers this page's address; then shows it as Applied", async () => {
    const job = acmeJob(4);
    const { user, calls } = setup({
      page: ACME_PAGE,
      saved: [job],
      routes: {
        [`PATCH /applications/${job.id}/status`]: () => ({ ...job, currentStatus: "applied", timeline: [], interviews: [], people: [] }),
        [`POST /applications/${job.id}/urls`]: () => ({ urls: ["x"] }),
      },
    });
    await user.click(await within(await screen.findByRole("region", PICKER)).findByRole("button", { name: /^Backend Engineer/ }));
    expect(await screen.findByText("Moved to Applied.")).toBeTruthy();
    const status = calls.find((c) => c.method === "PATCH")!;
    expect(status.body).toEqual({ status: "applied", via: "extension" });
    const url = calls.find((c) => c.path.endsWith("/urls"))!;
    // The address as saved: no tracking parameters.
    expect(url.body).toEqual({ url: "https://acme.wd1.myworkdayjobs.com/en-US/careers/job/Backend-Engineer_R1/apply" });
    expect(calls.some((c) => c.method === "POST" && c.path === "/applications")).toBe(false);
  });

  it("if the address cannot be remembered (10 already), the job is still marked Applied and the popup says so", async () => {
    const job = acmeJob(4);
    setup({
      page: ACME_PAGE,
      saved: [job],
      routes: {
        [`PATCH /applications/${job.id}/status`]: () => ({ ...job, currentStatus: "applied", timeline: [], interviews: [], people: [] }),
        [`POST /applications/${job.id}/urls`]: () => {
          throw new ApiRequestError(409, "too_many_urls", "A job keeps at most 10 extra addresses.");
        },
      },
    });
    await userEvent.setup().click(await within(await screen.findByRole("region", PICKER)).findByRole("button", { name: /^Backend Engineer/ }));
    expect(await screen.findByText("Moved to Applied.")).toBeTruthy();
    expect(screen.getByText("Dogear could not remember this page for next time.")).toBeTruthy();
  });

  it("more than 8: a search box; at most 20 shown", async () => {
    const many = Array.from({ length: 25 }, (_, i) => acmeJob(i + 1, i === 0 ? { roleTitle: "Backend Platform Engineer" } : {}));
    const { user } = setup({ page: ACME_PAGE, saved: many });
    const picker = await screen.findByRole("region", PICKER);
    expect(within(picker).getAllByRole("button", { name: /^Backend / })).toHaveLength(20);
    const search = within(picker).getByRole("searchbox", { name: "Search your saved jobs" });
    await user.type(search, "platform");
    expect(within(picker).getAllByRole("button", { name: /^Backend / }).map((b) => b.textContent)).toEqual(["Backend Platform EngineerAcme, Inc."]);
    await user.clear(search);
    await user.type(search, "nothing like this");
    expect(within(picker).getByText("No saved jobs match.")).toBeTruthy();
  });

  it("Save as a new job opens the new-job form", async () => {
    const { user } = setup({ page: ACME_PAGE, saved: [acmeJob(2)] });
    await user.click(await screen.findByRole("button", { name: "Save as a new job" }));
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
  });

  it("with no Saved jobs it goes straight to the new-job form", async () => {
    setup({ page: ACME_PAGE, saved: [] });
    expect(await screen.findByRole("form", NEW_FORM)).toBeTruthy();
    expect(screen.queryByRole("region", PICKER)).toBeNull();
  });

  it("an exact link match still shows Already saved, with no list request", async () => {
    const { calls } = setup({
      page: { url: APPLY, title: "Software Engineer", company: "" },
      match: { kind: "link", application: acmeJob(2, { jobUrl: APPLY }) },
      saved: [acmeJob(3)],
    });
    expect(await screen.findByRole("heading", { name: "Already saved" })).toBeTruthy();
    expect(screen.queryByRole("region", PICKER)).toBeNull();
    expect(calls.some((c) => `${c.method} ${c.path}` === SAVED_LIST)).toBe(false);
  });

  it("only the page's address (and the title and company it read) are sent", async () => {
    const { calls } = setup({ page: ACME_PAGE, saved: [acmeJob(2)] });
    await screen.findByRole("region", PICKER);
    expect(calls[0]!.body).toEqual({ url: "https://acme.wd1.myworkdayjobs.com/en-US/careers/job/Backend-Engineer_R1/apply", company: "Acme", roleTitle: "Backend Engineer" });
    expect(calls[1]!.body).toBeUndefined();
  });
});

describe("the company's LinkedIn page (Find people)", () => {
  it("is sent with a new job when the page had one", async () => {
    const { user, calls } = setup({
      page: { url: LI, title: "Data Analyst", company: "Acme", companyPageUrl: "https://www.linkedin.com/company/acme/" },
      routes: { "POST /applications": () => application() },
    });
    await user.click(await screen.findByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect((calls.find((c) => c.method === "POST" && c.path === "/applications")!.body as Record<string, unknown>).linkedinCompanyUrl).toBe(
      "https://www.linkedin.com/company/acme/",
    );
  });

  it("is not sent when there is none", async () => {
    const { user, calls } = setup({ page: { url: LI, title: "Data Analyst", company: "Acme" }, routes: { "POST /applications": () => application() } });
    await user.click(await screen.findByRole("button", { name: "Save job" }));
    await screen.findByRole("heading", { name: "Saved" });
    expect(Object.keys(calls.find((c) => c.method === "POST" && c.path === "/applications")!.body as object)).not.toContain("linkedinCompanyUrl");
  });
});

describe("form fields: an id, a name and a linked label (autofill and password managers)", () => {
  // Every <input>, <select> and <textarea> on screen: a unique id and name,
  // and a <label htmlFor> naming it (or an aria-label when there is no label).
  const checkFields = (container: HTMLElement) => {
    const fields = [...container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")];
    expect(fields.length).toBeGreaterThan(0);
    const ids = fields.map((f) => f.id);
    // A radio group shares one name; every other field has its own.
    const names = [...new Set(fields.filter((f) => f.type === "radio").map((f) => f.name))].concat(
      fields.filter((f) => f.type !== "radio").map((f) => f.name),
    );
    for (const field of fields) {
      expect(field.id).not.toBe("");
      expect(field.name).not.toBe("");
      const label = container.querySelector<HTMLLabelElement>(`label[for="${field.id}"]`);
      if (label) expect(label.contains(field)).toBe(true);
      else expect(field.getAttribute("aria-label")).toBeTruthy();
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(names).size).toBe(names.length);
    return fields;
  };

  it("sign in: email and password inside a form with a submit button", async () => {
    const { view } = setup({ signedIn: false });
    const email = await screen.findByLabelText("Email");
    const fields = checkFields(view.container);
    expect(fields.map((f) => [f.id, f.name])).toEqual([
      ["signin-email", "email"],
      ["signin-password", "password"],
    ]);
    expect(email.getAttribute("type")).toBe("email");
    expect(email.getAttribute("autocomplete")).toBe("email");
    const password = screen.getByLabelText("Password");
    expect(password.getAttribute("type")).toBe("password");
    expect(password.getAttribute("autocomplete")).toBe("current-password");
    const form = email.closest("form")!;
    expect(form.contains(password)).toBe(true);
    expect(within(form).getByRole("button", { name: "Sign in" }).getAttribute("type")).toBe("submit");
    noStyleAttributes(view.container);
  });

  it("save this job: job title and company", async () => {
    const { view } = setup();
    await screen.findByRole("form", NEW_FORM);
    const fields = checkFields(view.container);
    expect(fields.map((f) => [f.id, f.name])).toEqual([
      ["job-title", "title"],
      ["job-company", "company"],
      ["status-saved", "status"],
      ["status-applied", "status"],
      ["status-screen", "status"],
      ["status-interview", "status"],
      ["status-offer", "status"],
    ]);
    expect(screen.getByLabelText("Job title").id).toBe("job-title");
    expect(screen.getByLabelText("Company").id).toBe("job-company");
    noStyleAttributes(view.container);
  });

  it("is this one of your saved jobs: the search box", async () => {
    const many = Array.from({ length: 10 }, (_, i) => savedJob(i + 1, { company: "Acme", roleTitle: "Backend Engineer" }));
    const { view } = setup({ page: { url: APPLY, title: "Backend Engineer", company: "Acme" }, saved: many });
    await screen.findByRole("searchbox", { name: "Search your saved jobs" });
    const fields = checkFields(view.container);
    expect(fields.map((f) => [f.id, f.name])).toEqual([["saved-job-search", "search"]]);
  });
});
