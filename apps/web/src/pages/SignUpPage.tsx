import { useId, useState, type SubmitEvent } from "react";
import { Link } from "react-router";
import { supabase } from "../lib/supabase";
import { authErrorMessage } from "../auth/errors";
import { PASSWORD_MIN_LENGTH } from "../lib/auth-rules";
import { AuthLayout } from "./AuthLayout";
import { FormError } from "./FormError";
import { GoogleButton, OrDivider } from "./GoogleButton";

export function SignUpPage() {
  const errorId = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [existingAccount, setExistingAccount] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setExistingAccount(false);
    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(`Use a password with at least ${PASSWORD_MIN_LENGTH} characters.`);
      return;
    }

    setSubmitting(true);

    // 1. Maybe they already have an account and remember the password.
    //    If so, just sign them in: AuthProvider sees the session and
    //    RedirectIfSignedIn sends them to the Tracker.
    const signIn = await supabase.auth.signInWithPassword({ email, password });
    if (!signIn.error) return;
    if (signIn.error.status === 429) {
      setSubmitting(false);
      setError(authErrorMessage(signIn.error));
      return;
    }

    // 2. Otherwise, sign up.
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin },
    });
    setSubmitting(false);

    if (error) {
      setError(authErrorMessage(error));
      return;
    }

    // For an email that already has a confirmed account, Supabase sends no
    // email and returns a stand-in user with an empty `identities` list.
    // Product decision: tell them the account exists rather than leave them
    // waiting for an email that never comes. This does reveal that the email
    // is registered; that trade-off was accepted (see CLAUDE.md).
    if (data.user?.identities?.length === 0) {
      setExistingAccount(true);
      setError("An account with this email already exists, and that password is incorrect.");
      return;
    }

    setSentTo(email);
  }

  if (sentTo) {
    return (
      <AuthLayout title="Check your email">
        <p>
          We sent a link to <strong>{sentTo}</strong>. Open it to confirm your account, then
          sign in.
        </p>
        <p className="auth-switch">
          <Link to="/login">Go to sign in</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create an account">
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
            autoComplete="new-password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `password-hint ${errorId}` : "password-hint"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {/* Outside the label, so it describes the field instead of naming it. */}
        <span id="password-hint" className="field-hint">
          At least {PASSWORD_MIN_LENGTH} characters. A short phrase works well.
        </span>

        <FormError
          message={error}
          id={errorId}
          action={
            existingAccount ? <Link to="/forgot-password">Forgot your password?</Link> : undefined
          }
        />

        <button type="submit" className="button-primary" disabled={submitting}>
          {submitting ? "Creating account…" : "Create account"}
        </button>
      </form>

      <p className="auth-switch">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
