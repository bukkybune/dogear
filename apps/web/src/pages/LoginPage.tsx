import { useEffect, useId, useState, type SubmitEvent } from "react";
import { Link } from "react-router";
import { supabase } from "../lib/supabase";
import { authErrorMessage } from "../auth/errors";
import { clearOAuthRedirectError, peekOAuthRedirectError } from "../auth/oauthRedirectError";
import { AuthLayout } from "./AuthLayout";
import { FormError } from "./FormError";
import { GoogleButton, OrDivider } from "./GoogleButton";

export function LoginPage() {
  // The error message describes both fields while it shows.
  const errorId = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Starts with a message if Google sent the user back with an error.
  const [error, setError] = useState<string | null>(peekOAuthRedirectError);
  useEffect(clearOAuthRedirectError, []);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setSubmitting(false);
    // On success there is nothing to do here: AuthProvider sees the new
    // session and RedirectIfSignedIn sends the user to the Tracker.
    if (error) setError(authErrorMessage(error));
  }

  return (
    <AuthLayout title="Sign in">
      <GoogleButton onError={setError} />
      <OrDivider />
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
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <Link to="/forgot-password" className="forgot-link">
          Forgot your password?
        </Link>

        <FormError message={error} id={errorId} />

        <button type="submit" className="button-primary" disabled={submitting}>
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>

      <p className="auth-switch">
        New to Dogear? <Link to="/signup">Create an account</Link>
      </p>
    </AuthLayout>
  );
}
