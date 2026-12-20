import { useId, useState } from "react";
import { PageHeader } from "../layout/PageHeader";
import { useAuthorization } from "../lib/authorization";
import { useMe, useSetAuthorizationEnabled } from "../lib/me";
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
  const labelId = useId();
  const helpId = useId();

  const enabled = me.data?.profile?.authorizationEnabled;
  const periods = authorization.data?.periods ?? [];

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
        <div className="settings-row">
          <div>
            <p id={labelId} className="settings-label">
              Show Authorization
            </p>
            <p id={helpId} className="auth-small">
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
        <div className="settings-row">
          <p className="auth-small">
            {periods.length > 0
              ? "Delete every period and job you saved for work authorization. This cannot be undone."
              : "You have no work authorization data saved."}
          </p>
          <button
            type="button"
            className="button-danger"
            disabled={periods.length === 0}
            onClick={() => setDeletingAll(true)}
          >
            Delete all authorization data
          </button>
        </div>
      </section>

      <DeleteAllDialog
        open={deletingAll}
        periods={periods}
        onClose={() => setDeletingAll(false)}
        onDeleted={() => {
          setDeletingAll(false);
          showToast({ message: "All work authorization data was deleted." });
        }}
      />
    </>
  );
}
