import { useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import type { ApplicationListItem, ApplicationStatus } from "@dogear/shared";
import { useApplications } from "../lib/applications";
import { boardColumns, browserStorage, readStoredView, resolveView, writeStoredView, type TrackerView } from "../lib/board";
import { useLayoutSize } from "../lib/breakpoints";
import { STATUS_LABELS } from "../lib/labels";
import { LOAD_ALL_CAP } from "../lib/load-all";
import { usePendingDelete } from "../lib/pending-delete";
import { filterApplications, hasActiveFilters, NO_FILTERS, writeFilters } from "../lib/tracker-filters";
import { useStatusMove } from "../lib/status-move";
import { useUrlFilters } from "../lib/use-url-filters";
import { useNow } from "../lib/use-now";
import { PageHeader } from "../layout/PageHeader";
import { AddJobDialog } from "./tracker/AddJobDialog";
import { ApplicationCards } from "./tracker/ApplicationCards";
import { ApplicationsTable } from "./tracker/ApplicationsTable";
import { Board } from "./tracker/Board";
import { FilterBar } from "./tracker/FilterBar";
import { ResultsCount } from "./tracker/ResultsCount";
import { ViewToggle } from "./tracker/ViewToggle";
import { FormError } from "./FormError";

export function TrackerPage() {
  const { data, isPending, isError, error, refetch } = useApplications();
  const [adding, setAdding] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const { pendingIds } = usePendingDelete();
  const now = useNow();
  const location = useLocation();
  const countRef = useRef<HTMLParagraphElement>(null);
  // Phone, tablet or desktop (lib/breakpoints.ts): the controls, the board and
  // the table each have a layout per size (responsive slice 2).
  const size = useLayoutSize();

  // Filters live in the URL (see useUrlFilters for replace and quick changes).
  const { filters, setFilters, updateParams, searchParams } = useUrlFilters();
  const filtering = hasActiveFilters(filters);

  // Board or Table: the URL's ?view= wins, then the choice remembered in this
  // browser, then Board.
  const [storedView, setStoredView] = useState<TrackerView | null>(() => readStoredView(browserStorage()));
  const view = resolveView(searchParams, storedView);
  function changeView(next: TrackerView) {
    writeStoredView(browserStorage(), next);
    setStoredView(next);
    updateParams((params) => {
      params.set("view", next);
      return params;
    });
  }

  // Every status move from a list goes through here: optimistic, then an
  // Undo toast (and "Add a reason" for Closed).
  const move = useStatusMove({
    onError: (application, target, e) =>
      setStatusError(`Could not move ${application.company} to ${STATUS_LABELS[target]}. ${e.message}`),
  });
  const focusCount = () => countRef.current?.focus();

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
    if (move(application, status) && leaves) requestAnimationFrame(focusCount);
  }

  function handleBoardMove(application: ApplicationListItem, status: ApplicationStatus) {
    setStatusError(null);
    return move(application, status);
  }

  const addJobButton = (
    <button type="button" className="button-primary" onClick={() => setAdding(true)}>
      + Add job
    </button>
  );

  // Clear filters keeps the path (an open drawer stays open) and any
  // non-filter parameters.
  const clearFiltersTo = { pathname: location.pathname, search: writeFilters(searchParams, NO_FILTERS).toString() };

  const count = <ResultsCount ref={countRef} shown={shown?.length ?? 0} total={all?.length ?? 0} />;
  const desktop = size === "desktop";

  return (
    <div className="tracker-page">
      <PageHeader title="Tracker" actions={addJobButton} />
      <AddJobDialog open={adding} onClose={() => setAdding(false)} />

      {all && all.length > 0 && (
        <div className="tracker-toolbar">
          <FilterBar filters={filters} onChange={setFilters} variant={size} shown={shown?.length ?? 0} />
          {desktop && <ViewToggle view={view} onChange={changeView} />}
        </div>
      )}

      {/* Phone and tablet: the count on the left, Board | Table on the right. */}
      {desktop || !(all && all.length > 0) ? (
        count
      ) : (
        <div className="tracker-countrow">
          {count}
          <ViewToggle view={view} onChange={changeView} />
        </div>
      )}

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
      {shown && shown.length > 0 && view === "table" &&
        (desktop ? (
          <ApplicationsTable applications={shown} onChangeStatus={handleChangeStatus} now={now} />
        ) : (
          <ApplicationCards applications={shown} now={now} />
        ))}
      {shown && shown.length > 0 && view === "board" && (
        <Board
          applications={shown}
          columns={boardColumns(filters)}
          now={now}
          onMove={handleBoardMove}
          onLeftList={focusCount}
          layout={size}
        />
      )}
      {data?.truncated && (
        <p className="muted">
          Showing your {LOAD_ALL_CAP.toLocaleString("en-US")} most recent jobs. Older ones are not searched or shown.
        </p>
      )}

      {/* The drawer route (/tracker/:id) renders here, over the list. */}
      <Outlet />
    </div>
  );
}
