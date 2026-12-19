import { useState } from "react";
import { Outlet } from "react-router";
import type { ApplicationListItem, ApplicationStatus } from "@dogear/shared";
import { useApplications, useChangeStatus } from "../lib/applications";
import { STATUS_LABELS } from "../lib/labels";
import { usePendingDelete } from "../lib/pending-delete";
import { useNow } from "../lib/use-now";
import { PageHeader } from "../layout/PageHeader";
import { AddJobDialog } from "./tracker/AddJobDialog";
import { ApplicationsTable } from "./tracker/ApplicationsTable";
import { FormError } from "./FormError";

export function TrackerPage() {
  const { data, isPending, isError, error, refetch } = useApplications();
  const changeStatus = useChangeStatus();
  const [adding, setAdding] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const { pendingIds } = usePendingDelete();
  const now = useNow();
  // Jobs in their undo window are hidden as if already deleted.
  const visible = data?.applications.filter((a) => !pendingIds.has(a.id));

  function handleChangeStatus(application: ApplicationListItem, status: ApplicationStatus) {
    setStatusError(null);
    changeStatus.mutate(
      { id: application.id, input: { status } },
      {
        // The row has already been put back by the hook; say what happened.
        onError: (e) =>
          setStatusError(
            `Could not move ${application.company} to ${STATUS_LABELS[status]}. ${e.message}`,
          ),
      },
    );
  }

  const addJobButton = (
    <button type="button" className="button-primary" onClick={() => setAdding(true)}>
      + Add job
    </button>
  );

  return (
    <>
      <PageHeader title="Tracker" actions={addJobButton} />
      <AddJobDialog open={adding} onClose={() => setAdding(false)} />

      {statusError && <FormError message={statusError} />}

      {isPending && (
        <p className="muted" role="status">
          Loading your jobs…
        </p>
      )}
      {isError && (
        <div className="panel" role="alert">
          <p>Could not load your jobs. {error.message}</p>
          <button type="button" className="button-secondary" onClick={() => refetch()}>
            Try again
          </button>
        </div>
      )}
      {visible && visible.length === 0 && (
        <div className="panel empty-state">
          <h2>No jobs yet</h2>
          <p className="muted">
            Use Add job at the top to save the first job you are interested in or have applied to.
          </p>
        </div>
      )}
      {visible && visible.length > 0 && (
        <>
          <ApplicationsTable applications={visible} onChangeStatus={handleChangeStatus} now={now} />
          {data?.hasMore && (
            <p className="muted">
              Showing your {data.applications.length} most recent jobs. Older ones are not shown yet.
            </p>
          )}
        </>
      )}

      {/* The drawer route (/tracker/:id) renders here, over the table. */}
      <Outlet />
    </>
  );
}
