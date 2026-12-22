import { useId, type RefObject } from "react";
import { BottomSheet } from "../../components/BottomSheet";
import { APPLICATION_STATUSES } from "@dogear/shared";
import { SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";
import { SOURCE_FILTERS, type TrackerFilters } from "../../lib/tracker-filters";

type Update = (update: (latest: TrackerFilters) => TrackerFilters) => void;

const toggleIn = <T,>(list: readonly T[], value: T) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

// How many filter choices are on (the phone's "Filters N"). Search is not
// counted: its box is always in view.
export const activeFilterCount = (f: TrackerFilters) =>
  f.statuses.length +
  f.sources.length +
  (f.noReply ? 1 : 0) +
  (f.upcoming ? 1 : 0);

// The phone's Filters sheet (responsive slice 2), in the shared BottomSheet.
// Changes apply at once, as on desktop; "Show N jobs" closes.
export function FilterSheet({
  open,
  onClose,
  filters,
  onChange,
  shown,
  returnFocus,
}: {
  // Where focus goes when the sheet closes: the Filters button.
  returnFocus: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  filters: TrackerFilters;
  onChange: Update;
  shown: number;
}) {
  const titleId = useId();
  const statusId = useId();
  const sourceId = useId();

  const chip = (pressed: boolean, label: string, onClick: () => void) => (
    <button
      key={label}
      type="button"
      className="sheet-chip"
      aria-pressed={pressed}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      returnFocus={returnFocus}
      initialFocus=".sheet-chip"
      className="filter-sheet"
      head={(closeButton) => (
        <>
          <h2 id={titleId}>Filters</h2>
          {closeButton}
        </>
      )}
    >
      {(close) => (
        <>
          <div className="sheet-body">
            <div
              className="sheet-group"
              role="group"
              aria-labelledby={statusId}
            >
              <h3 id={statusId}>Status</h3>
              <div className="sheet-chips">
                {APPLICATION_STATUSES.map((s) =>
                  chip(filters.statuses.includes(s), STATUS_LABELS[s], () =>
                    onChange((f) => ({
                      ...f,
                      statuses: toggleIn(f.statuses, s),
                    })),
                  ),
                )}
              </div>
            </div>
            <div
              className="sheet-group"
              role="group"
              aria-labelledby={sourceId}
            >
              <h3 id={sourceId}>Source</h3>
              <div className="sheet-chips">
                {SOURCE_FILTERS.map((s) =>
                  chip(
                    filters.sources.includes(s),
                    s === "none" ? "Not set" : SOURCE_LABELS[s],
                    () =>
                      onChange((f) => ({
                        ...f,
                        sources: toggleIn(f.sources, s),
                      })),
                  ),
                )}
              </div>
            </div>
            <div className="sheet-chips">
              {chip(filters.noReply, "No reply", () =>
                onChange((f) => ({ ...f, noReply: !f.noReply })),
              )}
              {chip(filters.upcoming, "Has upcoming interview", () =>
                onChange((f) => ({ ...f, upcoming: !f.upcoming })),
              )}
            </div>
          </div>
          <div className="sheet-foot">
            <button
              type="button"
              className="button-secondary"
              onClick={() =>
                onChange((f) => ({
                  ...f,
                  statuses: [],
                  sources: [],
                  noReply: false,
                  upcoming: false,
                }))
              }
            >
              Clear all
            </button>
            <button type="button" className="button-primary" onClick={close}>
              Show {shown} {shown === 1 ? "job" : "jobs"}
            </button>
          </div>
        </>
      )}
    </BottomSheet>
  );
}
