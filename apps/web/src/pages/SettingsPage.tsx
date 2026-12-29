import { useEffect, useId, useState, type SubmitEvent } from "react";
import { MY_NAME_MAX, SCHOOL_MAX, updateMeSchema } from "@dogear/shared";
import { Field, toFieldErrors } from "../components/Field";
import { PageHeader } from "../layout/PageHeader";
import { useAuthorization } from "../lib/authorization";
import { useMe, useSetAuthorizationEnabled, useSetMyName, useSetMySchool } from "../lib/me";
import { useToast } from "../lib/toast";
import { FormError } from "./FormError";
import { DeleteAllDialog } from "./authorization/Dialogs";
import { DeleteAccountDialog } from "./settings/DeleteAccountDialog";

// Minimal Settings (more comes with its own slice): the Authorization module
// switch, and deleting all authorization data.
export function SettingsPage() {
  const me = useMe();
  const authorization = useAuthorization();
  const setEnabled = useSetAuthorizationEnabled();
  const { showToast } = useToast();
  const [deletingAll, setDeletingAll] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const labelId = useId();
  const helpId = useId();

  const enabled = me.data?.profile?.authorizationEnabled;
  const periods = authorization.data?.periods ?? [];
  // Any authorization data at all: periods (and their jobs) or saved setup
  // answers. Survey answers alone are data too and can be deleted.
  const hasSetup = (authorization.data?.setup ?? null) !== null;
  const hasData = periods.length > 0 || hasSetup;

  function toggle() {
    if (enabled === undefined) return;
    setError(null);
    setEnabled.mutate(!enabled, { onError: (e) => setError(`Could not save that. ${e.message}`) });
  }

  return (
    <>
      <PageHeader title="Settings" />

      <YourNameSection savedName={me.data?.profile?.name ?? null} savedSchool={me.data?.profile?.school ?? null} loaded={me.isSuccess} />

      <section className="panel settings-section" aria-labelledby="settings-modules">
        <h2 id="settings-modules">Modules</h2>
        <div className="settings-row settings-row--switch">
          <div>
            <p id={labelId} className="settings-label">
              Show Authorization
            </p>
            <p id={helpId} className="auth-small settings-help">
              Hiding it keeps your data.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={enabled ?? false}
            aria-labelledby={labelId}
            aria-describedby={helpId}
            disabled={enabled === undefined || setEnabled.isPending}
            onClick={toggle}
          >
            <span className="switch-thumb" aria-hidden="true" />
            <span className="switch-text" aria-hidden="true">
              {enabled ? "On" : "Off"}
            </span>
          </button>
        </div>
        <FormError message={error} />
      </section>

      <section className="panel settings-section" aria-labelledby="settings-authorization-data">
        <h2 id="settings-authorization-data">Work authorization data</h2>
        <div className="settings-row settings-row--action">
          <p className="auth-small">
            {hasData
              ? "Delete everything you saved for work authorization: periods, jobs and setup answers. This cannot be undone."
              : "You have no work authorization data saved."}
          </p>
          <button
            type="button"
            className="button-danger"
            disabled={!hasData}
            onClick={() => setDeletingAll(true)}
          >
            Delete all authorization data
          </button>
        </div>
      </section>

      <section className="panel settings-section" aria-labelledby="settings-account">
        <h2 id="settings-account">Account</h2>
        <div className="settings-row settings-row--action">
          <p className="auth-small">Delete your account and everything in it. This can't be undone.</p>
          <button type="button" className="button-danger" onClick={() => setDeletingAccount(true)}>
            Delete my account
          </button>
        </div>
      </section>

      {/* Mounted only while open: it reads the signed-in user's sign-in method. */}
      {deletingAccount && <DeleteAccountDialog open onClose={() => setDeletingAccount(false)} />}

      <DeleteAllDialog
        open={deletingAll}
        periods={periods}
        hasSetup={hasSetup}
        onClose={() => setDeletingAll(false)}
        onDeleted={() => {
          setDeletingAll(false);
          showToast({ message: "All work authorization data was deleted." });
        }}
      />
    </>
  );
}

// "Your name": Outreach message templates sign off with it. Empty clears it.
function YourNameSection({ savedName, savedSchool, loaded }: { savedName: string | null; savedSchool: string | null; loaded: boolean }) {
  const save = useSetMyName();
  const [name, setName] = useState(savedName ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Show the saved name once it has loaded.
  useEffect(() => {
    if (loaded) setName(savedName ?? "");
  }, [loaded, savedName]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const input = { name: name.trim() || null };
    const check = updateMeSchema.safeParse(input);
    if (!check.success) return setError(toFieldErrors(check.error.issues).name ?? "Check your name.");
    try {
      await save.mutateAsync(input.name);
      setSaved(true);
    } catch (e) {
      setError(`Could not save that. ${e instanceof Error ? e.message : ""}`.trim());
    }
  }

  return (
    <section className="panel settings-section" aria-labelledby="settings-profile">
      <h2 id="settings-profile">Profile</h2>
      <form className="settings-name" onSubmit={handleSubmit} noValidate>
        <Field label="Your name" hint="Optional" error={error ?? undefined}>
          <input
            maxLength={MY_NAME_MAX + 20}
            autoComplete="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
          />
        </Field>
        <div className="settings-name-actions">
          <button type="submit" className="button-secondary" aria-label="Save name" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
          <span role="status" className="settings-saved">
            {saved ? "Saved." : ""}
          </span>
        </div>
      </form>
      <SchoolForm savedSchool={savedSchool} loaded={loaded} />
    </section>
  );
}

// "School": Suggest people adds a "From <School>" group (a search for people
// at the company with a connection to the school). Optional; empty clears it.
function SchoolForm({ savedSchool, loaded }: { savedSchool: string | null; loaded: boolean }) {
  const save = useSetMySchool();
  const [school, setSchool] = useState(savedSchool ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (loaded) setSchool(savedSchool ?? "");
  }, [loaded, savedSchool]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const check = updateMeSchema.safeParse({ school });
    if (!check.success) return setError(toFieldErrors(check.error.issues).school ?? "Check the school.");
    try {
      await save.mutateAsync(check.data.school ?? null);
      setSaved(true);
    } catch (e) {
      setError(`Could not save that. ${e instanceof Error ? e.message : ""}`.trim());
    }
  }

  return (
    <form className="settings-name" onSubmit={handleSubmit} noValidate>
      <Field label="School" hint="Optional" error={error ?? undefined}>
        <input
          maxLength={SCHOOL_MAX + 20}
          autoComplete="organization"
          value={school}
          onChange={(e) => {
            setSchool(e.target.value);
            setSaved(false);
          }}
        />
      </Field>
      <div className="settings-name-actions">
        <button type="submit" className="button-secondary" aria-label="Save school" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </button>
        <span role="status" className="settings-saved">
          {saved ? "Saved." : ""}
        </span>
      </div>
    </form>
  );
}
