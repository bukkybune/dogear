import { useId, useState, type SubmitEvent } from "react";
import { AuthError } from "@supabase/supabase-js";
import { Dialog } from "../../components/Dialog";
import { Field } from "../../components/Field";
import { useAuth } from "../../auth/AuthProvider";
import { confirmMethod, emailMatches, leaveDeletedAccount } from "../../lib/account";
import { api, ApiRequestError } from "../../lib/api";
import { supabase } from "../../lib/supabase";
import { FormError } from "../FormError";

const UNAVAILABLE = "Account deletion isn't available right now.";

// "Delete my account": says what goes, re-confirms who you are (the password,
// or the email address for a Google-only account), then deletes everything.
export function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const auth = useAuth();
  const user = auth.status === "signed_in" ? auth.session.user : null;
  const method = user ? confirmMethod(user) : "password";
  const [value, setValue] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  const close = () => {
    if (busy) return;
    setValue("");
    setFieldError(null);
    setError(null);
    onClose();
  };

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldError(null);
    setError(null);
    if (!user?.email) return setError(UNAVAILABLE);
    if (method === "email" && !emailMatches(value, user.email)) return setFieldError(`Type ${user.email} to confirm.`);
    if (method === "password" && !value) return setFieldError("Enter your password.");
    setBusy(true);
    try {
      if (method === "password") {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: user.email, password: value });
        if (signInError) {
          setBusy(false);
          const limited = signInError instanceof AuthError && (signInError.status === 429 || signInError.code?.startsWith("over_"));
          return setFieldError(limited ? "Too many attempts. Wait a few minutes and try again." : "That password isn't right.");
        }
      }
      await api.deleteAccount();
      await leaveDeletedAccount();
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiRequestError && e.code === "unavailable") setError(UNAVAILABLE);
      else setError(e instanceof Error ? e.message : UNAVAILABLE);
    }
  }

  return (
    <Dialog open={open} onClose={close} title="Delete your account?">
      <form id={formId} className="delete-account-form" onSubmit={handleSubmit} noValidate>
        <p>This deletes all your jobs, people, notes, events and settings, and your account. It can't be undone.</p>
        {method === "password" ? (
          <Field label="Your password" error={fieldError ?? undefined}>
            <input type="password" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        ) : (
          <Field label={`Type ${user?.email ?? "your email address"} to confirm`} error={fieldError ?? undefined}>
            <input type="email" autoComplete="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        <FormError message={error} />
        <div className="form-actions">
          <button type="button" className="button-secondary" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="button-danger" disabled={busy}>
            {busy ? "Deleting…" : "Delete everything"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
