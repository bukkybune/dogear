// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Application, ApplicationStatus } from "@dogear/shared";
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
  notes: null,
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  ...over,
});

type Call = { path: string; method: string; body: unknown };
type Route = (call: Call) => unknown;

function setup({
  signedIn = true,
  page = { url: GH, title: "Backend Engineer", company: "Acme" } as { url: string | null; title: string; company: string },
  match = null as null | { kind: "link" | "similar"; application: Application },
  routes = {} as Record<string, Route>,
} = {}) {
  const calls: Call[] = [];
  let session = signedIn;
  const deps: PopupDeps = {
    hasSession: vi.fn(async () => session),
    signIn: vi.fn(async (_email: string, password: string) => {
      if (password !== "right") return "Email or password is incorrect.";
      session = true;
      return null;
    }),
    signOut: vi.fn(async () => {
      session = false;
    }),
    readPage: vi.fn(async () => page),
    request: vi.fn(async (path: string, options: { method?: string; body?: unknown } = {}) => {
      const call = { path, method: options.method ?? "GET", body: options.body };
      calls.push(call);
      const key = `${call.method} ${path}`;
      if (key === "POST /applications/match") return routes[key] ? routes[key](call) : { match };
      const route = routes[key];
      if (!route) throw new Error(`Unexpected request ${key}`);
      return route(call);
    }) as PopupDeps["request"],
    openTab: vi.fn(),
    webUrl: "http://localhost:5173",
  };
  const user = userEvent.setup();
  const view = render(<Popup deps={deps} />);
  return { deps, calls, user, view };
}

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
    expect(await screen.findByRole("heading", { name: "Save this job" })).toBeTruthy();
  });

  it("opens the web app's forgot-password page", async () => {
    const { user, deps } = setup({ signedIn: false });
    await user.click(await screen.findByRole("button", { name: "Forgot your password?" }));
    expect(deps.openTab).toHaveBeenCalledWith("http://localhost:5173/forgot-password");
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
  it("fills the fields from the page; link, site and status are read-only", async () => {
    const { calls, view } = setup();
    expect(await screen.findByRole("heading", { name: "Save this job" })).toBeTruthy();
    expect((screen.getByLabelText("Job title") as HTMLInputElement).value).toBe("Backend Engineer");
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe("Acme");
    const details = screen.getByRole("list", { name: "Job details" });
    expect(within(details).getByText("https://boards.greenhouse.io/acme/jobs/123")).toBeTruthy();
    expect(within(details).getByText("Greenhouse")).toBeTruthy();
    expect(within(details).getByText("Saved")).toBeTruthy();
    expect(screen.queryByText(/Source/)).toBeNull();
    // Only the lookup so far: nothing is saved without a click.
    expect(calls.map((c) => c.path)).toEqual(["/applications/match"]);
    expect(calls[0]!.body).toEqual({ url: "https://boards.greenhouse.io/acme/jobs/123", company: "Acme", roleTitle: "Backend Engineer" });
    expect(screen.getAllByRole("button").filter((b) => b.classList.contains("button-primary"))).toHaveLength(1);
    noStyleAttributes(view.container);
  });

  it("saves the job (state 3) and opens it in Dogear", async () => {
    const saved = application({ jobUrl: "https://boards.greenhouse.io/acme/jobs/123", roleTitle: "Backend Engineer II" });
    const { user, calls, deps, view } = setup({ routes: { "POST /applications": () => saved } });
    const title = await screen.findByLabelText("Job title");
    await user.clear(title);
    await user.type(title, "Backend Engineer II");
    await user.click(screen.getByRole("button", { name: "Save job" }));
    expect(await screen.findByRole("heading", { name: "Saved" })).toBeTruthy();
    expect(calls[1]).toEqual({
      path: "/applications",
      method: "POST",
      body: {
        company: "Acme",
        roleTitle: "Backend Engineer II",
        jobUrl: "https://boards.greenhouse.io/acme/jobs/123",
        status: "saved",
        source: null,
        via: "extension",
      },
    });
    expect(screen.getByText("Backend Engineer II")).toBeTruthy();
    expect(screen.getByText("Acme")).toBeTruthy();
    noStyleAttributes(view.container);
    await user.click(screen.getByRole("button", { name: "Open in Dogear" }));
    expect(deps.openTab).toHaveBeenCalledWith(`http://localhost:5173/tracker/${saved.id}`);
  });

  it("asks for a title and a company before saving", async () => {
    const { user, calls } = setup({ page: { url: GH, title: "", company: "" } });
    await user.click(await screen.findByRole("button", { name: "Save job" }));
    expect(screen.getByText("Enter the job title.")).toBeTruthy();
    expect(screen.getByText("Enter the company.")).toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it("a page with no web link: empty fields, no lookup, saved without a link", async () => {
    const { user, calls } = setup({
      page: { url: null, title: "", company: "" },
      routes: { "POST /applications": () => application() },
    });
    expect(await screen.findByRole("heading", { name: "Save this job" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Job details" })).getByText("None")).toBeTruthy();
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

describe("state 2: the same link is already saved", () => {
  it("shows the job and moves it to the next status", async () => {
    const { user, calls, view } = setup({
      match: { kind: "link", application: application({ jobUrl: GH }) },
      routes: { "PATCH /applications/11111111-1111-1111-1111-111111111111/status": statusMove("applied") },
    });
    expect(await screen.findByRole("heading", { name: "Already saved" })).toBeTruthy();
    expect(screen.getByText("Backend Engineer")).toBeTruthy();
    expect(screen.getByText("Saved", { selector: ".pill" })).toBeTruthy();
    noStyleAttributes(view.container);

    await user.click(screen.getByRole("button", { name: "Mark as Applied" }));
    expect(calls[1]).toMatchObject({ method: "PATCH", body: { status: "applied", via: "extension" } });
    expect(await screen.findByText("Applied", { selector: ".pill" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Moved to Applied.");
    expect(screen.getByRole("button", { name: "Mark as Screen" })).toBeTruthy();
  });

  it("moves to any other status from the dropdown", async () => {
    const { user, calls } = setup({
      match: { kind: "link", application: application({ jobUrl: GH }) },
      routes: { "PATCH /applications/11111111-1111-1111-1111-111111111111/status": statusMove("closed") },
    });
    const select = (await screen.findByLabelText("Move to")) as HTMLSelectElement;
    const options = [...select.options].map((o) => o.textContent);
    expect(options).toEqual(["Choose a status", "Applied", "Screen", "Interview", "Offer", "Closed"]);
    await user.selectOptions(select, "closed");
    expect(calls[1]).toMatchObject({ body: { status: "closed", via: "extension" } });
    expect(await screen.findByText("Closed", { selector: ".pill" })).toBeTruthy();
  });

  it.each(["offer", "closed"] as const)("%s has no next-status button; Open in Dogear is the main one", async (status) => {
    setup({ match: { kind: "link", application: application({ jobUrl: GH, currentStatus: status }) } });
    const open = await screen.findByRole("button", { name: "Open in Dogear" });
    expect(open.classList.contains("button-primary")).toBe(true);
    expect(screen.queryByRole("button", { name: /^Mark as/ })).toBeNull();
    expect(screen.getByLabelText("Move to")).toBeTruthy();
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

  it("with a different saved link: shows it, and Yes changes nothing", async () => {
    const { user, calls } = setup({
      match: { kind: "similar", application: application({ jobUrl: "https://acme.com/careers/77" }) },
    });
    expect(await screen.findByText("https://acme.com/careers/77")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Yes, same job" }));
    expect(await screen.findByRole("heading", { name: "Already saved" })).toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it("No, save as new: the new-job form, and only Save creates a job", async () => {
    const { user, calls } = setup({
      match: { kind: "similar", application: application() },
      routes: { "POST /applications": () => application({ id: "22222222-2222-2222-2222-222222222222" }) },
    });
    await user.click(await screen.findByRole("button", { name: "No, save as new" }));
    expect(screen.getByRole("heading", { name: "Save this job" })).toBeTruthy();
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
    expect(await screen.findByRole("heading", { name: "Save this job" })).toBeTruthy();
  });

  it("Sign out clears the session and shows sign-in", async () => {
    const { user, deps } = setup();
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(deps.signOut).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("heading", { name: "Sign in to save jobs" })).toBeTruthy());
  });

  it("has no Sign out while signed out", async () => {
    setup({ signedIn: false });
    await screen.findByRole("heading", { name: "Sign in to save jobs" });
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });
});
