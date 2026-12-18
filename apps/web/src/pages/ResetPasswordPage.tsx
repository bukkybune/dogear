import { useState, type SubmitEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { supabase } from "../lib/supabase";
import { authErrorMessage } from "../auth/errors";
import { PASSWORD_MIN_LENGTH } from "../lib/auth-rules";
import { AuthLayout } from "./AuthLayout";
import { FormError } from "./FormError";

// Reached from the reset email: /reset-password?token_hash=...&type=recovery
// (set in Supabase → Authentication → Emails → Reset password).
//
// We verify the token only when the user submits, not on page load, so email
// scanners that open links ahead of time cannot use it up. The token hash does
// not depend on the browser that asked for the reset, so it works on any device.
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const tokenHash = params.get("token_hash");
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [linkExpired, setLinkExpired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Whether *this page* has already exchanged its token. Deliberately not
  // "is anyone signed in": if account A is signed in and opens a reset link
  // for account B, we must verify B's token, never change A's password.
  const [verified, setVerified] = useState(false);

  if (!tokenHash || params.get("type") !== "recovery") {
    return (
      <AuthLayout title="Reset link needed">
        <p>Open this page from the link in your reset email.</p>
        <p className="auth-switch">
          <Link to="/forgot-password">Send a new reset link</Link>
        </p>
      </AuthLayout>
    );
  }
  // Narrowed to string by the check above; a const keeps that inside handleSubmit.
  const recoveryToken: string = tokenHash;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLinkExpired(false);
    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(`Use a password with at least ${PASSWORD_MIN_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("The passwords do not match.");
      return;
    }

    setSubmitting(true);

    // 1. Exchange the one-time token for a short-lived recovery session for
    //    the account the link belongs to. Skip if this page already did (e.g.
    //    the first new password was rejected), because the token works once.
    if (!verified) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: recoveryToken, type: "recovery" });
      if (error) {
        setSubmitting(false);
        setLinkExpired(true);
        setError("This reset link has expired or was already used.");
        return;
      }
      setVerified(true);
    }

    // 2. Set the new password. The recovery session counts as a recent
    //    sign-in, so "secure password change" does not ask for a code.
    const { error } = await supabase.auth.updateUser({ password });
    setSubmitting(false);
    if (error) {
      setError(authErrorMessage(error));
      return;
    }

    navigate("/", { replace: true });
  }

  return (
    <AuthLayout title="Choose a new password">
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <label>
          New password
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            aria-describedby="password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span id="password-hint" className="field-hint">
            At least {PASSWORD_MIN_LENGTH} characters.
          </span>
        </label>
        <label>
          Confirm new password
          <input
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </label>

        <FormError
          message={error}
          action={linkExpired ? <Link to="/forgot-password">Send a new link</Link> : undefined}
        />

        <button type="submit" className="button-primary" disabled={submitting}>
          {submitting ? "Saving…" : "Save new password"}
        </button>
      </form>
    </AuthLayout>
  );
}
