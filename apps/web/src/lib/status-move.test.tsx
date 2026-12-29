// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import type { ApplicationListItem, ApplicationStatus, ApplicationWithTimeline, StatusEvent } from "@dogear/shared";

// Fake API: the test decides what the server "returns".
vi.mock("./api", () => ({
  api: { listApplications: vi.fn(), changeStatus: vi.fn(), deleteEvent: vi.fn() },
  ApiRequestError: class ApiRequestError extends Error {},
}));

import { api } from "./api";
import { useApplications } from "./applications";
import { useStatusMove } from "./status-move";
import { TOAST_DURATION_MS, ToastProvider } from "./toast";

const mocked = api as unknown as {
  listApplications: ReturnType<typeof vi.fn>;
  changeStatus: ReturnType<typeof vi.fn>;
  deleteEvent: ReturnType<typeof vi.fn>;
};

const entry = (id: string, status: ApplicationStatus, createdAt: string): StatusEvent => ({
  id,
  status,
  occurredAt: createdAt,
  note: null,
  via: "manual",
  closedReason: null,
  createdAt,
});

const APP_ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const applied = entry("e-applied", "applied", "2026-12-01T12:00:00.000Z");

function listItem(status: ApplicationStatus): ApplicationListItem {
  return {
    id: APP_ID,
    company: "Acme",
    roleTitle: "Engineer",
    jobUrl: null,
    source: null,
    currentStatus: status,
    closedReason: null,
    nextFollowUpOn: null,
    closesOn: null,
    optFit: "unknown",
    sponsorship: "unknown",
    workAuthNote: null,
    linkedinCompanyUrl: null,
    notes: null,
    createdAt: applied.createdAt,
    updatedAt: applied.createdAt,
    lastActivityAt: applied.createdAt,
    nextInterview: null,
    peopleCount: 0,
  };
}

function withTimeline(status: ApplicationStatus, timeline: StatusEvent[]): ApplicationWithTimeline {
  return { ...listItem(status), timeline, interviews: [], people: [] };
}

// The server's state, as the fakes see it.
let serverStatus: ApplicationStatus;

beforeEach(() => {
  serverStatus = "applied";
  mocked.listApplications.mockImplementation(async () => ({
    applications: [listItem(serverStatus)],
    hasMore: false,
    nextCursor: null,
  }));
  mocked.changeStatus.mockImplementation(async (_id: string, input: { status: ApplicationStatus }) => {
    serverStatus = input.status;
    const moved = entry("e-moved", input.status, "2026-12-19T15:00:00.000Z");
    return withTimeline(input.status, [applied, moved]);
  });
  mocked.deleteEvent.mockImplementation(async () => {
    serverStatus = "applied";
    return withTimeline("applied", [applied]);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function Harness({ target }: { target: ApplicationStatus }) {
  const { data } = useApplications();
  const move = useStatusMove();
  const location = useLocation();
  const job = data?.applications[0];
  return (
    <>
      <output data-testid="status">{job?.currentStatus ?? "loading"}</output>
      <output data-testid="path">{location.pathname}</output>
      <button type="button" onClick={() => job && move(job, target)}>
        Move
      </button>
    </>
  );
}

function setup(target: ApplicationStatus = "interview") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: (
          <ToastProvider>
            <Harness target={target} />
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: ["/tracker"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const status = () => screen.getByTestId("status").textContent;
const toast = () => document.querySelector(".toast-region")?.textContent ?? "";

describe("status move toast with Undo", () => {
  it("Undo deletes the entry the move created and restores the previous status", async () => {
    setup("interview");
    await waitFor(() => expect(status()).toBe("applied"));

    fireEvent.click(screen.getByText("Move"));
    await waitFor(() => expect(toast()).toContain("Moved Acme to Interview"));
    expect(status()).toBe("interview");
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => expect(mocked.deleteEvent).toHaveBeenCalledWith(APP_ID, "e-moved"));
    await waitFor(() => expect(status()).toBe("applied"));
    await waitFor(() => expect(toast()).toContain("Moved Acme back to Applied"));
  });

  it("is no longer available once the window has passed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setup("interview");
    await waitFor(() => expect(status()).toBe("applied"));

    fireEvent.click(screen.getByText("Move"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeTruthy());

    await act(async () => {
      vi.advanceTimersByTime(TOAST_DURATION_MS + 50);
    });

    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(toast()).toBe("");
    expect(mocked.deleteEvent).not.toHaveBeenCalled();
    expect(status()).toBe("interview");
  });

  it("offers Add a reason after a move to Closed, which opens the drawer", async () => {
    setup("closed");
    await waitFor(() => expect(status()).toBe("applied"));
    fireEvent.click(screen.getByText("Move"));
    await waitFor(() => expect(toast()).toContain("Moved Acme to Closed"));

    fireEvent.click(screen.getByRole("button", { name: "Add a reason" }));
    expect(screen.getByTestId("path").textContent).toBe(`/tracker/${APP_ID}`);
  });

  it("sends nothing and shows no toast for the same status", async () => {
    setup("applied");
    await waitFor(() => expect(status()).toBe("applied"));
    fireEvent.click(screen.getByText("Move"));
    await new Promise((r) => setTimeout(r, 20));
    expect(mocked.changeStatus).not.toHaveBeenCalled();
    expect(toast()).toBe("");
  });
});
