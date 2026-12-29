// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { AuthorizationResponse, MeResponse } from "@dogear/shared";

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({ status: "signed_in", session: { user: { email: "test@example.com" } } }),
}));
vi.mock("../lib/supabase", () => ({ supabase: { auth: { signOut: vi.fn() } } }));
vi.mock("../lib/api", async () => ({
  api: { getMe: vi.fn(), updateMe: vi.fn(), getAuthorization: vi.fn(), deleteAllAuthorization: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../lib/api-client")>("../lib/api-client")).ApiRequestError,
}));

import { api } from "../lib/api";
import { SettingsPage } from "../pages/SettingsPage";
import { AppShell } from "./AppShell";

const mocked = api as unknown as Record<"getMe" | "updateMe" | "getAuthorization", ReturnType<typeof vi.fn>>;
let enabled: boolean;
let release: () => void;

beforeEach(() => {
  enabled = true;
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.getMe.mockImplementation(
    async (): Promise<MeResponse> => ({
      id: "u",
      email: "test@example.com",
      profile: { name: null, school: null, targetRoles: [], authorizationEnabled: enabled, createdAt: "2026-12-01T00:00:00.000Z" },
    }),
  );
  mocked.getAuthorization.mockImplementation(async (): Promise<AuthorizationResponse> => ({ enabled, setup: null, periods: [] }));
  mocked.updateMe.mockImplementation(async ({ authorizationEnabled }: { authorizationEnabled: boolean }) => {
    enabled = authorizationEnabled;
    return {};
  });
});
afterEach(cleanup);

function renderShell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ element: <AppShell />, children: [{ path: "/settings", element: <SettingsPage /> }] }],
    { initialEntries: ["/settings"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const links = () => within(screen.getByRole("navigation", { name: "Main" })).queryAllByRole("link").map((l) => l.textContent);

describe("sidebar", () => {
  it("shows Authorization while the module is on", async () => {
    renderShell();
    await waitFor(() => expect(links()).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Authorization", "Settings"]));
  });

  it("has no Authorization link while the module is hidden", async () => {
    enabled = false;
    renderShell();
    await screen.findByRole("switch", { name: "Show Authorization" });
    await waitFor(() => expect(mocked.getMe).toHaveBeenCalled());
    await waitFor(() => expect(links()).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Settings"]));
  });

  it("never flashes the link before /me answers", async () => {
    mocked.getMe.mockImplementation(() => new Promise((resolve) => (release = () => resolve({ id: "u", email: null, profile: { name: null, school: null, targetRoles: [], authorizationEnabled: false, createdAt: "" } }))));
    renderShell();
    expect(links()).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Settings"]);
    release();
    await waitFor(() => expect(mocked.getMe).toHaveBeenCalled());
    expect(links()).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Settings"]);
  });

  it("the Settings switch adds and removes the link right away", async () => {
    renderShell();
    await waitFor(() => expect(links()).toContain("Authorization"));
    const toggle = screen.getByRole("switch", { name: "Show Authorization" });
    fireEvent.click(toggle);
    await waitFor(() => expect(links()).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Settings"]));
    fireEvent.click(toggle);
    await waitFor(() => expect(links()).toEqual(["Home", "Tracker", "Calendar", "Analytics", "Authorization", "Settings"]));
  });
});
