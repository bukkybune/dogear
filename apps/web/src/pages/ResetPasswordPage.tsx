import { useId, useState, type SubmitEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { initialUrl, supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthProvider";
import { authErrorMessage } from "../auth/errors";
import { PASSWORD_MIN_LENGTH } from "../lib/auth-rules";
import { AuthLayout } from "./AuthLayout";
import { FormError } from "./FormError";

// Two kinds of reset link can open this page:
//
// - "code" (today, Supabase's default email): /reset-password?code=...
//   supabase-js exchanges the code for a recovery session on startup. Only
//   works in the browser that asked for the reset (PKCE).
// - "token_hash" (once we have custom SMTP and a custom email template):
//   /reset-password?token_hash=...&type=recovery. We verify it only when the
//   user submits, so email scanners cannot use it up, and it works on any device.
type ResetLink =
  | { kind: "code" }
  | { kind: "token_hash"; tokenHash: string }
  | { kind: "failed" }
  | { kind: "none" };

function readResetLink(currentParams: URLSearchParams): ResetLink {
  const tokenHash = currentParams.get("token_hash");
  if (tokenHash && currentParams.get("type") === "recovery") return { kind: "token_hash", tokenHash };

  // The code and any error are read from the URL the app started with,
  // because supabase-js consumes them during startup.
  if (initialUrl.pathname !== "/reset-password") return { kind: "none" };
  const query = initialUrl.searchParams;
  const hash = new URLSearchParams(initialUrl.hash.slice(1));
  // Supabase redirects with error=... when the link expired or was already used.
  if (query.has("error") || hash.has("error")) return { kind: "failed" };
  if (query.has("code")) return { kind: "code" };
  return { kind: "none" };
}

function LinkProblem({ title, children }: { title: string; children: string }) {
  return (
    <AuthLayout title={title}>
      <p>{children}</p>
      <p className="auth-switch">
        <Link to="/forgot-password">Send a new reset link</Link>
      </p>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const auth = useAuth();
  const link = readResetLink(params);

  if (link.kind === "none") {
    return (
      <LinkProblem title="Reset link needed">
        Open this page from the link in your reset email.
      </LinkProblem>
    );
  }
  if (link.kind === "failed") {
    return (
      <LinkProblem title="This link did not work">
        This reset link has expired or was already used. Links work once and expire in an hour.
      </LinkProblem>
    );
  }
  if (link.kind === "code") {
    if (auth.status === "loading") {
      return (
        <p className="page-loading" role="status">
          Loading…
        </p>
      );
    }
    // The exchange happens before the first auth state, so no session here
    // means it failed.
    if (auth.status === "signed_out") {
      return (
        <LinkProblem title="This link did not work">
          The link may have expired or been used already. It also only works in the browser where
          you asked for it.
        </LinkProblem>
      );
    }
    return <NewPasswordForm />;
  }
  return <NewPasswordForm tokenHash={link.tokenHash} />;
}

// With a tokenHash, verify it on submit first. Without one, the recovery
// session already exists (the code was exchanged on startup).
function NewPasswordForm({ tokenHash }: { tokenHash?: string }) {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const [linkExpired, setLinkExpired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Whether *this page* has already verified its token. Deliberately not
  // "is anyone signed in": if account A is signed in and opens a reset link
  // for account B, we must verify B's token, never change A's password.
  const [verified, setVerified] = useState(false);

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

    if (tokenHash && !verified) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (error) {
        setSubmitting(false);
        setLinkExpired(true);
        setError("This reset link has expired or was already used.");
        return;
      }
      setVerified(true);
    }

    // The recovery session counts as a recent sign-in, so "secure password
    // change" does not ask for a code.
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
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `password-hint ${errorId}` : "password-hint"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {/* Outside the label, so it describes the field instead of naming it. */}
        <span id="password-hint" className="field-hint">
          At least {PASSWORD_MIN_LENGTH} characters.
        </span>
        <label>
          Confirm new password
          <input
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </label>

        <FormError
          message={error}
          id={errorId}
          action={linkExpired ? <Link to="/forgot-password">Send a new link</Link> : undefined}
        />

        <button type="submit" className="button-primary" disabled={submitting}>
          {submitting ? "Saving…" : "Save new password"}
        </button>
      </form>
    </AuthLayout>
  );
}
