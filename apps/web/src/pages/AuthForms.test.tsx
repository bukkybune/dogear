// @vitest-environment happy-dom
// Sign in, sign up, reset and forgot password: when an error shows, the
// fields are marked aria-invalid and described by the error message; help
// (the password rule) sits outside the label and describes its field.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthError } from "@supabase/supabase-js";

const { signInWithPassword, signUp, resetPasswordForEmail, updateUser } = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({
  initialUrl: new URL("http://localhost/reset-password?token_hash=abc&type=recovery"),
  supabase: { auth: { signInWithPassword, signUp, resetPasswordForEmail, updateUser, verifyOtp: vi.fn(async () => ({ error: null })), signInWithOAuth: vi.fn(), exchangeCodeForSession: vi.fn() } },
}));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ status: "signed_in", session: { user: { email: "test@example.com" } } }) }));

import { ForgotPasswordPage } from "./ForgotPasswordPage";
import { LoginPage } from "./LoginPage";
import { ResetPasswordPage } from "./ResetPasswordPage";
import { SignUpPage } from "./SignUpPage";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const describedText = (el: Element) =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? `(missing #${id})`)
    .join(" | ");
const inRouter = (node: React.ReactNode, path = "/") => render(<MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>);
const submit = () => fireEvent.submit(document.querySelector("form")!);

describe("auth forms: errors and help tied to their fields", () => {
  it("sign in: no error, no aria-invalid; an error marks both fields and describes them", async () => {
    signInWithPassword.mockResolvedValue({ error: new AuthError("Invalid login credentials", 400, "invalid_credentials") });
    inRouter(<LoginPage />);
    const email = screen.getByLabelText("Email");
    const password = screen.getByLabelText("Password");
    expect(email.getAttribute("aria-invalid")).toBeNull();
    fireEvent.change(email, { target: { value: "a@example.com" } });
    fireEvent.change(password, { target: { value: "wrong-password" } });
    submit();
    await waitFor(() => expect(email.getAttribute("aria-invalid")).toBe("true"));
    expect(password.getAttribute("aria-invalid")).toBe("true");
    expect(describedText(email)).toBe("Email or password is incorrect.");
    expect(describedText(password)).toBe("Email or password is incorrect.");
  });

  it("sign up: the password rule is outside the label and describes the field; an error is added", async () => {
    signUp.mockResolvedValue({ data: {}, error: new AuthError("Unable to validate email address: invalid format", 400, "validation_failed") });
    inRouter(<SignUpPage />);
    const password = screen.getByLabelText("Password");
    expect((password as HTMLInputElement).labels?.[0]?.textContent?.trim()).toBe("Password");
    expect(describedText(password)).toMatch(/^At least \d+ characters/);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "not-an-email" } });
    fireEvent.change(password, { target: { value: "a-long-enough-password" } });
    submit();
    await waitFor(() => expect(screen.getByLabelText("Email").getAttribute("aria-invalid")).toBe("true"));
    expect(describedText(screen.getByLabelText("Email"))).toBe("Enter a valid email address.");
  });

  it("reset password: the rule describes the new password; a mismatch marks the fields", async () => {
    inRouter(<ResetPasswordPage />, "/reset-password?token_hash=abc&type=recovery");
    const pw = await screen.findByLabelText("New password");
    expect((pw as HTMLInputElement).labels?.[0]?.textContent?.trim()).toBe("New password");
    expect(describedText(pw)).toMatch(/^At least \d+ characters/);
    fireEvent.change(pw, { target: { value: "a-long-enough-password" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "something-else-entirely" } });
    submit();
    await waitFor(() => expect(screen.getByLabelText("Confirm new password").getAttribute("aria-invalid")).toBe("true"));
    expect(describedText(screen.getByLabelText("Confirm new password"))).toBe("The passwords do not match.");
  });

  it("forgot password: an error marks the email field", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: new AuthError("Unable to validate email address: invalid format", 400, "validation_failed") });
    inRouter(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "x" } });
    submit();
    await waitFor(() => expect(screen.getByLabelText("Email").getAttribute("aria-invalid")).toBe("true"));
    expect(describedText(screen.getByLabelText("Email"))).toBe("Enter a valid email address.");
  });
});
