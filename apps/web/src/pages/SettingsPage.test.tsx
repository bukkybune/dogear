// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { AuthorizationPeriodWithJobs, AuthorizationResponse, AuthorizationSetup, MeResponse } from "@dogear/shared";
import { queryKeys } from "../lib/query";

vi.mock("../lib/api", async () => ({
  api: { getMe: vi.fn(), updateMe: vi.fn(), getAuthorization: vi.fn(), deleteAllAuthorization: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { ToastProvider } from "../lib/toast";
import { SettingsPage } from "./SettingsPage";

const mocked = api as unknown as Record<"getMe" | "updateMe" | "getAuthorization" | "deleteAllAuthorization", ReturnType<typeof vi.fn>>;

const period = (id: string, jobs: number): AuthorizationPeriodWithJobs => ({
  id,
  type: "opt",
  startDate: "2026-10-01",
  endDate: "2027-09-30",
  note: null,
  priorUnemploymentDays: null,
  employer: null,
  workSchedule: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  jobs: Array.from({ length: jobs }, (_, i) => ({
    id: `${id}-job-${i}`,
    employer: "Globex",
    jobTitle: null,
    startDate: "2026-11-17",
    endDate: null,
    hoursPerWeek: 40,
    paid: true,
    relatedToField: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  })),
});

let me: MeResponse;
let authorization: AuthorizationResponse;

beforeEach(() => {
  me = { id: "u", email: "test@example.com", profile: { name: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" } };
  authorization = { enabled: true, setup: null, periods: [] };
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getMe.mockImplementation(async () => structuredClone(me));
  mocked.getAuthorization.mockImplementation(async () => structuredClone(authorization));
  mocked.updateMe.mockImplementation(async ({ authorizationEnabled }: { authorizationEnabled: boolean }) => {
    me.profile!.authorizationEnabled = authorizationEnabled;
    authorization.enabled = authorizationEnabled;
    return structuredClone(me);
  });
  mocked.deleteAllAuthorization.mockImplementation(async () => {
    authorization.periods = [];
  });
});
afterEach(cleanup);

function renderSettings(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const router = createMemoryRouter([{ path: "/settings", element: <ToastProvider><SettingsPage /></ToastProvider> }], {
    initialEntries: ["/settings"],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("Settings: Show Authorization", () => {
  it("is a labelled switch that turns the module off and on", async () => {
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "Show Authorization" });
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(toggle.textContent).toBe("On");

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    expect(toggle.textContent).toBe("Off");
    expect(mocked.updateMe).toHaveBeenLastCalledWith({ authorizationEnabled: false });

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(mocked.updateMe).toHaveBeenLastCalledWith({ authorizationEnabled: true });
  });

  it("goes back if saving fails, and says so", async () => {
    mocked.updateMe.mockRejectedValue(new Error("Network error."));
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "Show Authorization" });
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    fireEvent.click(toggle);
    expect(await screen.findByText("Could not save that. Network error.")).toBeTruthy();
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});

describe("Settings: delete all authorization data", () => {
  it("is disabled when nothing is saved", async () => {
    renderSettings();
    expect(await screen.findByText("You have no work authorization data saved.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Delete all authorization data" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says what it removes, deletes, and confirms", async () => {
    authorization = { enabled: true, setup: null, periods: [period("a", 2), period("b", 0)] };
    renderSettings();
    const button = await screen.findByRole("button", { name: "Delete all authorization data" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Delete all work authorization data?" });
    expect(dialog.textContent).toContain("This removes 2 periods and 2 jobs from Dogear. It cannot be undone.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete all" }));
    expect(await screen.findByText("All work authorization data was deleted.")).toBeTruthy();
    expect(mocked.deleteAllAuthorization).toHaveBeenCalledOnce();
    expect(await screen.findByText("You have no work authorization data saved.")).toBeTruthy();
  });
});

describe("bug 3: the delete button counts every kind of authorization data, and is never stale", () => {
  const studentAnswers: AuthorizationSetup = {
    situation: "student",
    programEndDate: "2027-05-15",
    requestedStartDate: null,
    skippedAt: null,
    updatedAt: "2026-12-20T12:00:00.000Z",
  };
  const button = () => screen.getByRole("button", { name: "Delete all authorization data" }) as HTMLButtonElement;

  it("(a) is enabled when only survey answers are saved, and says it removes them", async () => {
    authorization = { enabled: true, setup: studentAnswers, periods: [] };
    renderSettings();
    await waitFor(() => expect(button().disabled).toBe(false));
    expect(screen.queryByText("You have no work authorization data saved.")).toBeNull();
    fireEvent.click(button());
    const dialog = screen.getByRole("dialog", { name: "Delete all work authorization data?" });
    expect(dialog.textContent).toContain("This removes your setup answers from Dogear. It cannot be undone.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete all" }));
    await waitFor(() => expect(mocked.deleteAllAuthorization).toHaveBeenCalledOnce());
  });

  it("(b) shows data added elsewhere even when the cache is still 'fresh' (app settings: 30 s)", async () => {
    // The app's real query settings, with an old "nothing saved" answer cached.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    queryClient.setQueryData(queryKeys.authorization, { enabled: true, setup: null, periods: [] });
    authorization = { enabled: true, setup: null, periods: [period("added-elsewhere", 0)] };
    renderSettings(queryClient);
    await waitFor(() => expect(button().disabled).toBe(false));
  });

  it("follows changes made elsewhere in the app without a reload", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    renderSettings(queryClient);
    await waitFor(() => expect(screen.getByText("You have no work authorization data saved.")).toBeTruthy());
    // A mutation on the Authorization page invalidates the shared query.
    authorization = { enabled: true, setup: studentAnswers, periods: [] };
    await queryClient.invalidateQueries({ queryKey: queryKeys.authorization });
    await waitFor(() => expect(button().disabled).toBe(false));
  });
});

describe("deleteAllSummary", () => {
  it("names what will go", async () => {
    const { deleteAllSummary } = await import("../lib/authorization-view");
    expect(deleteAllSummary(1, 0, false)).toBe("1 period and 0 jobs");
    expect(deleteAllSummary(2, 3, true)).toBe("2 periods, 3 jobs and your setup answers");
    expect(deleteAllSummary(0, 0, true)).toBe("your setup answers");
  });
});
