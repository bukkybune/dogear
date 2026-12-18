import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { supabase } from "../lib/supabase";
import { authErrorMessage } from "../auth/errors";
import { PASSWORD_MIN_LENGTH } from "../lib/auth-rules";
import { AuthLayout } from "./AuthLayout";

export function SignUpPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(`Use a password with at least ${PASSWORD_MIN_LENGTH} characters.`);
      return;
    }

    setSubmitting(true);
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin },
    });
    setSubmitting(false);

    if (error) {
      setError(authErrorMessage(error));
      return;
    }

    // Deliberately the same screen whether or not this email already has an
    // account. For an existing email, Supabase returns a stand-in user with an
    // empty `identities` list and sends no new email. Do NOT check
    // `data.user.identities` to say "already registered": that would let anyone
    // find out which emails have accounts.
    setSentTo(email);
  }

  if (sentTo) {
    return (
      <AuthLayout title="Check your email">
        <p>
          We sent a link to <strong>{sentTo}</strong>. Open it to confirm your account, then
          sign in.
        </p>
        <p className="muted">
          If you already have an account with this email, you can sign in instead.
        </p>
        <p className="auth-switch">
          <Link to="/login">Go to sign in</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create an account">
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            required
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
            aria-describedby="password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span id="password-hint" className="field-hint">
            At least {PASSWORD_MIN_LENGTH} characters. A short phrase works well.
          </span>
        </label>

        <p className="form-error" role="alert" aria-live="polite">
          {error}
        </p>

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
