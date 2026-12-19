import { useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import type { ApplicationListItem, ApplicationStatus } from "@dogear/shared";
import { useApplications, useChangeStatus } from "../lib/applications";
import { STATUS_LABELS } from "../lib/labels";
import { LOAD_ALL_CAP } from "../lib/load-all";
import { usePendingDelete } from "../lib/pending-delete";
import { filterApplications, hasActiveFilters, NO_FILTERS, writeFilters } from "../lib/tracker-filters";
import { useUrlFilters } from "../lib/use-url-filters";
import { useNow } from "../lib/use-now";
import { PageHeader } from "../layout/PageHeader";
import { AddJobDialog } from "./tracker/AddJobDialog";
import { ApplicationsTable } from "./tracker/ApplicationsTable";
import { FilterBar } from "./tracker/FilterBar";
import { ResultsCount } from "./tracker/ResultsCount";
import { FormError } from "./FormError";

export function TrackerPage() {
  const { data, isPending, isError, error, refetch } = useApplications();
  const changeStatus = useChangeStatus();
  const [adding, setAdding] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const { pendingIds } = usePendingDelete();
  const now = useNow();
  const location = useLocation();
  const countRef = useRef<HTMLParagraphElement>(null);

  // Filters live in the URL (see useUrlFilters for replace and quick changes).
  const { filters, setFilters, searchParams } = useUrlFilters();
  const filtering = hasActiveFilters(filters);

  // Jobs in their undo window are hidden as if already deleted; the rest are
  // already sorted by activity (useApplications).
  const all = data?.applications.filter((a) => !pendingIds.has(a.id));
  const shown = all && filterApplications(all, filters, now);

  function handleChangeStatus(application: ApplicationListItem, status: ApplicationStatus) {
    setStatusError(null);
    // If the new status takes the job out of the active filters, its row (and
    // the dropdown that had focus) disappears. Move focus to the count, which
    // is also announced, instead of letting it fall to the top of the page.
    const leaves = filtering && filterApplications([{ ...application, currentStatus: status }], filters, now).length === 0;
    changeStatus.mutate(
      { id: application.id, input: { status } },
      {
        // The row has already been put back by the hook; say what happened.
        onError: (e) =>
          setStatusError(`Could not move ${application.company} to ${STATUS_LABELS[status]}. ${e.message}`),
      },
    );
    if (leaves) requestAnimationFrame(() => countRef.current?.focus());
  }

  const addJobButton = (
    <button type="button" className="button-primary" onClick={() => setAdding(true)}>
      + Add job
    </button>
  );

  // Clear filters keeps the path (an open drawer stays open) and any
  // non-filter parameters.
  const clearFiltersTo = { pathname: location.pathname, search: writeFilters(searchParams, NO_FILTERS).toString() };

  return (
    <>
      <PageHeader title="Tracker" actions={addJobButton} />
      <AddJobDialog open={adding} onClose={() => setAdding(false)} />

      {all && all.length > 0 && <FilterBar filters={filters} onChange={setFilters} />}

      <ResultsCount ref={countRef} filtering={filtering && !!shown} shown={shown?.length ?? 0} total={all?.length ?? 0} />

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

      {all && all.length === 0 && (
        <div className="panel empty-state">
          <h2>No jobs yet</h2>
          <p className="muted">
            Use Add job at the top to save the first job you are interested in or have applied to.
          </p>
        </div>
      )}
      {all && all.length > 0 && shown && shown.length === 0 && (
        <div className="panel empty-state">
          <h2>No jobs match these filters</h2>
          <p>
            <Link to={clearFiltersTo} replace>
              Clear filters
            </Link>
          </p>
        </div>
      )}
      {shown && shown.length > 0 && (
        <ApplicationsTable applications={shown} onChangeStatus={handleChangeStatus} now={now} />
      )}
      {data?.truncated && (
        <p className="muted">
          Showing your {LOAD_ALL_CAP.toLocaleString("en-US")} most recent jobs. Older ones are not searched or shown.
        </p>
      )}

      {/* The drawer route (/tracker/:id) renders here, over the table. */}
      <Outlet />
    </>
  );
}
