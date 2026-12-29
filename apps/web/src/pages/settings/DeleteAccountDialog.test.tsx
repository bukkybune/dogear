// @vitest-environment happy-dom
// Delete my account: Settings → Account, the dialog (what goes, re-confirming
// who you are: the password, or the email address for a Google-only account),
// the failure messages, and leaving for the public "deleted" page.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { AuthError } from "@supabase/supabase-js";

const h = vi.hoisted(() => ({
  user: { email: "sam@example.com", app_metadata: { provider: "email", providers: ["email"] }, identities: [{ provider: "email" }] } as Record<string, unknown>,
  signInWithPassword: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
}));

vi.mock("../../lib/api", async () => ({
  api: { getMe: vi.fn(), updateMe: vi.fn(), getAuthorization: vi.fn(), deleteAllAuthorization: vi.fn(), deleteAccount: vi.fn() },
  ApiRequestError: (await vi.importActual<typeof import("../../lib/api-client")>("../../lib/api-client")).ApiRequestError,
}));
vi.mock("../../lib/supabase", () => ({ supabase: { auth: { signInWithPassword: h.signInWithPassword, signOut: h.signOut } } }));
vi.mock("../../auth/AuthProvider", () => ({ useAuth: () => ({ status: "signed_in", session: { user: h.user } }) }));

import { api, ApiRequestError } from "../../lib/api";
import { confirmMethod, emailMatches, leaveDeletedAccount } from "../../lib/account";
import { ToastProvider } from "../../lib/toast";
import { SettingsPage } from "../SettingsPage";
import { AccountDeletedPage } from "../AccountDeletedPage";

const mocked = api as unknown as Record<"getMe" | "getAuthorization" | "deleteAccount", ReturnType<typeof vi.fn>>;
const replace = vi.fn();

beforeEach(() => {
  for (const fn of Object.values(mocked)) fn.mockReset();
  h.signInWithPassword.mockReset();
  h.signOut.mockClear();
  replace.mockReset();
  mocked.getMe.mockResolvedValue({ id: "u", email: "sam@example.com", profile: { name: null, school: null, targetRoles: [], authorizationEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" } });
  mocked.getAuthorization.mockResolvedValue({ enabled: true, setup: null, periods: [] });
  vi.stubGlobal("location", { ...window.location, replace });
  h.user = { email: "sam@example.com", app_metadata: { provider: "email", providers: ["email"] }, identities: [{ provider: "email" }] };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function renderSettings() {
  const router = createMemoryRouter([{ path: "/settings", element: <ToastProvider><SettingsPage /></ToastProvider> }], { initialEntries: ["/settings"] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
async function openDialog() {
  renderSettings();
  const account = await screen.findByRole("region", { name: "Account" });
  fireEvent.click(within(account).getByRole("button", { name: "Delete my account" }));
  return screen.findByRole("dialog", { name: "Delete your account?" });
}
const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Delete everything" }));

describe("confirmMethod and emailMatches", () => {
  it("a password sign-in asks for the password; Google only types the email", () => {
    expect(confirmMethod({ app_metadata: { provider: "email", providers: ["email"] }, identities: [] })).toBe("password");
    expect(confirmMethod({ app_metadata: { provider: "google", providers: ["google", "email"] }, identities: [] })).toBe("password");
    expect(confirmMethod({ app_metadata: { provider: "google", providers: ["google"] }, identities: [{ provider: "google" } as never] })).toBe("email");
    expect(confirmMethod({ app_metadata: {}, identities: undefined })).toBe("email");
  });
  it("the typed email matches ignoring case and outer spaces", () => {
    expect(emailMatches("  Sam@Example.com ", "sam@example.com")).toBe(true);
    expect(emailMatches("sam@example.org", "sam@example.com")).toBe(false);
    expect(emailMatches("x", undefined)).toBe(false);
  });
});

describe("Settings → Account", () => {
  it("a Delete my account button in the danger style opens the dialog, which says what goes", async () => {
    const dialog = await openDialog();
    const button = within(screen.getByRole("region", { name: "Account" })).getByRole("button", { name: "Delete my account" });
    expect(button.classList.contains("button-danger")).toBe(true);
    expect(button.classList.contains("button-primary")).toBe(false);
    expect(dialog.textContent).toContain("This deletes all your jobs, people, notes, events and settings, and your account. It can't be undone.");
    expect(within(dialog).getByRole("button", { name: "Delete everything" }).classList.contains("button-danger")).toBe(true);
    expect(dialog.textContent).not.toMatch(/deadline/i);
    expect(document.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("password sign-in: asks for the password; a wrong one is refused and nothing is deleted", async () => {
    h.signInWithPassword.mockResolvedValue({ error: new AuthError("Invalid login credentials", 400, "invalid_credentials") });
    const dialog = await openDialog();
    submit(dialog);
    expect(await within(dialog).findByText("Enter your password.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Your password/), { target: { value: "wrong" } });
    submit(dialog);
    expect(await within(dialog).findByText("That password isn't right.")).toBeTruthy();
    expect(h.signInWithPassword).toHaveBeenCalledWith({ email: "sam@example.com", password: "wrong" });
    expect(mocked.deleteAccount).not.toHaveBeenCalled();
    expect((within(dialog).getByLabelText(/^Your password/) as HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  });

  it("the right password deletes, signs out, clears storage and goes to the deleted page", async () => {
    h.signInWithPassword.mockResolvedValue({ error: null });
    mocked.deleteAccount.mockResolvedValue(undefined);
    localStorage.setItem("dogear.sidebar", "open");
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/^Your password/), { target: { value: "right" } });
    submit(dialog);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/account-deleted"));
    expect(mocked.deleteAccount).toHaveBeenCalledTimes(1);
    expect(h.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(localStorage.getItem("dogear.sidebar")).toBeNull();
  });

  it("Google-only account: types the email address to confirm", async () => {
    h.user = { email: "sam@example.com", app_metadata: { provider: "google", providers: ["google"] }, identities: [{ provider: "google" }] };
    mocked.deleteAccount.mockResolvedValue(undefined);
    const dialog = await openDialog();
    const field = within(dialog).getByLabelText(/^Type sam@example\.com to confirm/);
    fireEvent.change(field, { target: { value: "someone@else.com" } });
    submit(dialog);
    expect(await within(dialog).findByText("Type sam@example.com to confirm.")).toBeTruthy();
    expect(mocked.deleteAccount).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: " SAM@example.com " } });
    submit(dialog);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/account-deleted"));
    expect(h.signInWithPassword).not.toHaveBeenCalled();
  });

  it.each([
    ["no service key (503)", new ApiRequestError(503, "unavailable", "Account deletion isn't available right now."), "Account deletion isn't available right now."],
    ["admin API failure (502)", new ApiRequestError(502, "unavailable", "x"), "Account deletion isn't available right now."],
    ["too many tries (429)", new ApiRequestError(429, "rate_limited", "Too many requests. Wait a moment and try again."), "Too many requests. Wait a moment and try again."],
  ])("%s: says so, stays signed in", async (_label, error, message) => {
    h.signInWithPassword.mockResolvedValue({ error: null });
    mocked.deleteAccount.mockRejectedValue(error);
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/^Your password/), { target: { value: "right" } });
    submit(dialog);
    expect(await within(dialog).findByText(message)).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
    expect(h.signOut).not.toHaveBeenCalled();
  });
});

describe("after deletion", () => {
  it("leaveDeletedAccount signs out locally, clears storage and goes to /account-deleted", async () => {
    localStorage.setItem("x", "1");
    sessionStorage.setItem("y", "2");
    const go = vi.fn();
    await leaveDeletedAccount(go);
    expect(h.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(go).toHaveBeenCalledWith("/account-deleted");
  });

  it("the public page says the account was deleted", () => {
    const router = createMemoryRouter([{ path: "/account-deleted", element: <AccountDeletedPage /> }], { initialEntries: ["/account-deleted"] });
    render(<RouterProvider router={router} />);
    expect(screen.getByRole("heading", { level: 1, name: "Your account was deleted" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Create a new account" }).getAttribute("href")).toBe("/signup");
    expect(document.title).toBe("Account deleted · Dogear");
  });
});
