import { useId, useState, type SubmitEvent } from "react";
import { Link } from "react-router";
import { supabase } from "../lib/supabase";
import { authErrorMessage } from "../auth/errors";
import { AuthLayout } from "./AuthLayout";
import { FormError } from "./FormError";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    // Supabase's default email sends the user back to redirectTo with a code.
    // Without it they land on "/" signed in, never asked for a new password.
    // Must be in Supabase's redirect allowlist (http://localhost:5173/** is).
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setSubmitting(false);
    if (error) {
      setError(authErrorMessage(error));
      return;
    }
    setSentTo(email);
  }

  if (sentTo) {
    return (
      <AuthLayout title="Check your email">
        <p>
          We sent a link to <strong>{sentTo}</strong>. Open it to choose a new password. The link
          works once and expires in an hour.
        </p>
        <p className="muted">Open the link in this browser. It will not work on another device.</p>
        <p className="auth-switch">
          <Link to="/login">Back to sign in</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password">
      <p className="muted">Enter your email and we will send you a link to choose a new password.</p>
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <FormError message={error} id={errorId} />

        <button type="submit" className="button-primary" disabled={submitting}>
          {submitting ? "Sending…" : "Send reset link"}
        </button>
      </form>

      <p className="auth-switch">
        Remembered it? <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
