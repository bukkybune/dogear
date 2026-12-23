import { useId, useState } from "react";
import { PageHeader } from "../layout/PageHeader";
import { useAuthorization } from "../lib/authorization";
import { useMe, useSetAuthorizationEnabled } from "../lib/me";
import { useSignOut } from "../lib/sign-out";
import { useToast } from "../lib/toast";
import { FormError } from "./FormError";
import { DeleteAllDialog } from "./authorization/Dialogs";

// Minimal Settings (more comes with its own slice): the Authorization module
// switch, and deleting all authorization data.
export function SettingsPage() {
  const me = useMe();
  const authorization = useAuthorization();
  const setEnabled = useSetAuthorizationEnabled();
  const { showToast } = useToast();
  const [deletingAll, setDeletingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { signingOut, signOut } = useSignOut();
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

      <section className="panel settings-section" aria-labelledby="settings-modules">
        <h2 id="settings-modules">Modules</h2>
        <div className="settings-row settings-row--switch">
          <div>
            <p id={labelId} className="settings-label">
              Show Authorization
            </p>
            <p id={helpId} className="auth-small settings-help">
              Track OPT periods and an estimate of your unemployment days. Hiding it keeps your data.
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
      {/* On a phone the sidebar's Sign out is gone (bottom tabs): it lives
          here. Shown only at phone width (CSS), so one Sign out at a time. */}
      <section className="panel settings-section settings-account" aria-labelledby="settings-account">
        <h2 id="settings-account">Account</h2>
        <button type="button" className="button-secondary settings-signout" onClick={signOut} disabled={signingOut}>
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </section>
    </>
  );
}
