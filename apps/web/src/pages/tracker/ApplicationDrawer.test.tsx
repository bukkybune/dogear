// @vitest-environment happy-dom
// The job drawer's section order: Details, Status, Outreach, Interviews,
// Timeline, then Delete job.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { ApplicationWithTimeline } from "@dogear/shared";

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => ({ status: "signed_in", session: { user: { email: "test@example.com" } } }),
}));
vi.mock("../../lib/api", async () => ({
  api: { getApplication: vi.fn(), getMe: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../lib/api-client")>("../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../lib/api";
import { PendingDeleteProvider } from "../../lib/pending-delete";
import { ToastProvider } from "../../lib/toast";
import { ApplicationDrawer } from "./ApplicationDrawer";
import { rememberOpener } from "../../lib/focus-return";

const job: ApplicationWithTimeline = {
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
  timeline: [{ id: "e1", status: "applied", occurredAt: "2026-12-20T10:00:00.000Z", note: null, via: "manual", closedReason: null, createdAt: "2026-12-20T10:00:00.000Z" }],
  interviews: [],
  people: [],
};

afterEach(cleanup);

describe("the job drawer", () => {
  it("shows Details, Status, Outreach, Interviews, Timeline, then Delete job", async () => {
    (api as unknown as { getApplication: ReturnType<typeof vi.fn> }).getApplication.mockResolvedValue(job);
    const router = createMemoryRouter(
      [
        {
          path: "/tracker/:id",
          element: (
            <ToastProvider>
              <PendingDeleteProvider>
                <ApplicationDrawer />
              </PendingDeleteProvider>
            </ToastProvider>
          ),
        },
      ],
      { initialEntries: ["/tracker/job1"] },
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Outreach" });
    const sections = [...document.querySelectorAll(".drawer-body > section")].map(
      (s) => s.querySelector("h3")?.textContent ?? s.textContent?.trim().split("\n")[0]?.slice(0, 10),
    );
    expect(sections).toEqual(["Details", "Status", "Outreach", "Interviews", "Timeline", "Delete job"]);
    expect(screen.queryByText("You can undo for a few seconds.")).toBeNull(); // copy sweep
  });
});

// --- Closing: a click on the dimmed area outside the drawer, and Escape --------

function renderDrawer(overrides: Partial<ApplicationWithTimeline> = {}) {
  const mockedApi = api as unknown as { getApplication: ReturnType<typeof vi.fn>; getMe: ReturnType<typeof vi.fn> };
  mockedApi.getApplication.mockResolvedValue({ ...structuredClone(job), ...overrides });
  mockedApi.getMe.mockResolvedValue({ id: "u", email: null, profile: { name: null, school: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" } });
  const router = createMemoryRouter(
    [
      { path: "/tracker", element: <p>Tracker list</p> },
      {
        path: "/tracker/:id",
        element: (
          <ToastProvider>
            <PendingDeleteProvider>
              <ApplicationDrawer />
            </PendingDeleteProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: ["/tracker/job1"] },
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const drawer = () => document.querySelector("dialog.drawer") as HTMLDialogElement;
// A click on the dimmed area: on the dialog element itself, outside its box.
const clickOutside = (dialog: HTMLElement) => {
  fireEvent.pointerDown(dialog, { clientX: 5000, clientY: 5000 });
  fireEvent.click(dialog, { clientX: 5000, clientY: 5000 });
};

describe("closing the job drawer", () => {
  it("a click on the dimmed area outside closes it", async () => {
    const router = renderDrawer();
    await screen.findByRole("heading", { name: "Outreach" });
    act(() => clickOutside(drawer()));
    await waitFor(() => expect(router.state.location.pathname).toBe("/tracker"));
    expect(screen.getByText("Tracker list")).toBeTruthy();
  });

  it("a click inside does not", async () => {
    const router = renderDrawer();
    const heading = await screen.findByRole("heading", { name: "Outreach" });
    fireEvent.pointerDown(heading);
    fireEvent.click(heading);
    expect(router.state.location.pathname).toBe("/tracker/job1");
  });

  it("with a nested dialog open, only the nested one closes (Escape); a click outside closes nothing", async () => {
    const router = renderDrawer();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add person" }));
    const nested = await screen.findByRole("dialog", { name: "Add a person" });
    clickOutside(nested);
    expect(screen.getByRole("dialog", { name: "Add a person" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/tracker/job1");
    act(() => {
      fireEvent(nested, new Event("cancel", { cancelable: true }));
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add a person" })).toBeNull());
    expect(router.state.location.pathname).toBe("/tracker/job1");
  });

  it("with a menu open, an outside click closes the menu and the drawer stays", async () => {
    const dana = { id: "p1", name: "Dana Whitfield", role: null, profileUrl: null, note: null, status: "to_contact" as const, followUpOn: null, followUpSuggested: false, jobCount: 1, touches: [], createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-20T10:00:00.000Z" };
    const router = renderDrawer({ people: [dana] });
    fireEvent.click(await screen.findByRole("button", { name: /^Status for Dana Whitfield/ }));
    expect(screen.getByRole("menu", { name: "Status for Dana Whitfield" })).toBeTruthy();
    act(() => clickOutside(drawer()));
    await waitFor(() => expect(screen.queryByRole("menu", { name: "Status for Dana Whitfield" })).toBeNull());
    expect(router.state.location.pathname).toBe("/tracker/job1");
  });

  it("unsaved changes: asks first; Keep editing stays, Discard and close closes", async () => {
    const router = renderDrawer();
    await screen.findByRole("heading", { name: "Outreach" });
    const status = screen.getByRole("region", { name: "Status" });
    fireEvent.change(within(status).getByLabelText(/^Note/), { target: { value: "Recruiter called" } });
    act(() => clickOutside(drawer()));
    const confirm = await screen.findByRole("dialog", { name: "Discard your changes?" });
    expect(router.state.location.pathname).toBe("/tracker/job1");
    fireEvent.click(within(confirm).getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Discard your changes?" })).toBeNull());
    expect((within(status).getByLabelText(/^Note/) as HTMLTextAreaElement).value).toBe("Recruiter called");

    // Escape asks too.
    act(() => {
      fireEvent(drawer(), new Event("cancel", { cancelable: true }));
    });
    const again = await screen.findByRole("dialog", { name: "Discard your changes?" });
    fireEvent.click(within(again).getByRole("button", { name: "Discard and close" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/tracker"));
  });

  it("with nothing unsaved, Escape closes without asking", async () => {
    const router = renderDrawer();
    await screen.findByRole("heading", { name: "Outreach" });
    act(() => {
      fireEvent(drawer(), new Event("cancel", { cancelable: true }));
    });
    await waitFor(() => expect(router.state.location.pathname).toBe("/tracker"));
  });
});

// --- Opened from Home: closing returns to Home -------------------------------

describe("opened from Home", () => {
  function renderFromHome(state: object | null) {
    const mockedApi = api as unknown as { getApplication: ReturnType<typeof vi.fn>; getMe: ReturnType<typeof vi.fn> };
    mockedApi.getApplication.mockResolvedValue(structuredClone(job));
    mockedApi.getMe.mockResolvedValue({ id: "u", email: null, profile: { name: null, school: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" } });
    const router = createMemoryRouter(
      [
        { path: "/", element: <p>Home page</p> },
        { path: "/tracker", element: <p>Tracker list</p> },
        {
          path: "/tracker/:id",
          element: (
            <ToastProvider>
              <PendingDeleteProvider>
                <ApplicationDrawer />
              </PendingDeleteProvider>
            </ToastProvider>
          ),
        },
      ],
      { initialEntries: [{ pathname: "/tracker/job1", state }] },
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    return router;
  }

  it("closing returns to Home", async () => {
    const router = renderFromHome({ from: "home" });
    await screen.findByRole("heading", { name: "Outreach" });
    act(() => clickOutside(drawer()));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(screen.getByText("Home page")).toBeTruthy();
  });

  it("without the marker, closing still goes to the Tracker", async () => {
    const router = renderFromHome(null);
    await screen.findByRole("heading", { name: "Outreach" });
    act(() => clickOutside(drawer()));
    await waitFor(() => expect(router.state.location.pathname).toBe("/tracker"));
  });
});

// --- Focus after the drawer closes ---------------------------------------------
// Back to the row, chip or card that opened it; when there is none (opened
// from a URL, or after Delete job), to the page's h1.

function renderWithPages(state: object | null) {
  const mockedApi = api as unknown as { getApplication: ReturnType<typeof vi.fn>; getMe: ReturnType<typeof vi.fn> };
  mockedApi.getApplication.mockResolvedValue(structuredClone(job));
  mockedApi.getMe.mockResolvedValue({ id: "u", email: null, profile: { name: null, school: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" } });
  const drawerPage = (
    <ToastProvider>
      <PendingDeleteProvider>
        <h1 tabIndex={-1}>Tracker</h1>
        <a href="/tracker/job1" data-focus-key="card:job1">
          Backend Engineer
        </a>
        <ApplicationDrawer />
      </PendingDeleteProvider>
    </ToastProvider>
  );
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <>
            <h1 tabIndex={-1}>Home</h1>
            <a href="/tracker/job1" data-focus-key="today:job1">
              Backend Engineer row
            </a>
          </>
        ),
      },
      {
        path: "/tracker",
        element: (
          <>
            <h1 tabIndex={-1}>Tracker</h1>
            <a href="/tracker/job1" data-focus-key="card:job1">
              Backend Engineer
            </a>
          </>
        ),
      },
      { path: "/tracker/:id", element: drawerPage },
    ],
    { initialEntries: [{ pathname: "/tracker/job1", state }] },
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
const closeWith = {
  "the × button": () => fireEvent.click(within(drawer()).getAllByRole("button", { name: "Close" })[0]!),
  Escape: () => fireEvent(drawer(), new Event("cancel", { cancelable: true })),
  "a click outside": () => clickOutside(drawer()),
};

describe("focus after the job drawer closes", () => {
  for (const [how, close] of Object.entries(closeWith)) {
    it(`opened from a Home row, closed with ${how}: focus goes back to that row`, async () => {
      rememberOpener("today:job1");
      const router = renderWithPages({ from: "home" });
      await screen.findByRole("heading", { name: "Outreach" });
      act(() => close());
      await waitFor(() => expect(router.state.location.pathname).toBe("/"));
      await waitFor(() => expect(document.activeElement?.textContent).toBe("Backend Engineer row"));
    });
  }

  it("opened from a Tracker card: focus goes back to the card", async () => {
    rememberOpener("card:job1");
    const router = renderWithPages(null);
    await screen.findByRole("heading", { name: "Outreach" });
    act(() => closeWith.Escape());
    await waitFor(() => expect(router.state.location.pathname).toBe("/tracker"));
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Backend Engineer"));
  });

  it("opened from a URL (nothing remembered): focus goes to the page's h1", async () => {
    const router = renderWithPages(null);
    await screen.findByRole("heading", { name: "Outreach" });
    act(() => closeWith["the × button"]());
    await waitFor(() => expect(router.state.location.pathname).toBe("/tracker"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Tracker" })));
  });

  it("after Delete job: focus goes to the page's h1, even when a card was remembered", async () => {
    rememberOpener("card:job1");
    const router = renderWithPages(null);
    await screen.findByRole("heading", { name: "Outreach" });
    fireEvent.click(screen.getByRole("button", { name: "Delete job" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/tracker"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Tracker" })));
  });
});

describe("the interview form's errors", () => {
  it("a missing date is marked invalid and described by its error", async () => {
    renderDrawer();
    fireEvent.click(await screen.findByRole("button", { name: "+ Add interview" }));
    const dialog = await screen.findByRole("dialog", { name: "Add an interview" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add interview" }));
    const date = await within(dialog).findByLabelText(/^Date/);
    await waitFor(() => expect(date.getAttribute("aria-invalid")).toBe("true"));
    const ids = (date.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    expect(ids.map((id) => document.getElementById(id)?.textContent).join(" ")).toContain("Enter a date.");
  });
});

// Accessibility follow-up: the job link (just the site's name) gets the same
// invisible 44px tap box as .link-button.
it("the job link in Details has the 44px hit-area class and opens safely in a new tab", async () => {
  renderDrawer({ jobUrl: "https://example.com/jobs/1" });
  const link = await screen.findByRole("link", { name: "example.com" });
  expect(link.classList.contains("job-link")).toBe(true);
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
});
