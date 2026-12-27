// @vitest-environment happy-dom
// The job drawer's section order: Details, Status, Outreach, Interviews,
// Timeline, then Delete job.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { ApplicationWithTimeline } from "@dogear/shared";

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => ({ status: "signed_in", session: { user: { email: "test@example.com" } } }),
}));
vi.mock("../../lib/api", async () => ({
  api: { getApplication: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../lib/api-client")>("../../lib/api-client")).ApiRequestError,
}));

import { api } from "../../lib/api";
import { PendingDeleteProvider } from "../../lib/pending-delete";
import { ToastProvider } from "../../lib/toast";
import { ApplicationDrawer } from "./ApplicationDrawer";

const job: ApplicationWithTimeline = {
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
  });
});
