import { useEffect, useId, useRef, type KeyboardEvent, type RefObject } from "react";
import { APPLICATION_STATUSES } from "@dogear/shared";
import { SOURCE_LABELS, STATUS_LABELS } from "../../lib/labels";
import { SOURCE_FILTERS, type TrackerFilters } from "../../lib/tracker-filters";

type Update = (update: (latest: TrackerFilters) => TrackerFilters) => void;

const toggleIn = <T,>(list: readonly T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

// How many filter choices are on (the phone's "Filters N"). Search is not
// counted: its box is always in view.
export const activeFilterCount = (f: TrackerFilters) => f.statuses.length + f.sources.length + (f.noReply ? 1 : 0) + (f.upcoming ? 1 : 0);

// The phone's Filters sheet (responsive slice 2). A native modal <dialog>: the
// browser traps focus and makes the page inert. Its box runs from the top of
// the screen to the top of the bottom tab bar, and holds its own dim area
// (tap to close) and the sheet, so the sheet sits right on the tab bar and
// the tab bar itself is neither covered nor dimmed (the real ::backdrop is
// transparent). Changes apply at once, as on desktop; "Show N jobs" closes.
export function FilterSheet({
  open,
  onClose,
  filters,
  onChange,
  shown,
  returnFocus,
}: {
  // Where focus goes when the sheet closes: the Filters button (a tap does
  // not always focus the button that was tapped, e.g. in Safari).
  returnFocus: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  filters: TrackerFilters;
  onChange: Update;
  shown: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const statusId = useId();
  const sourceId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>(".sheet-chip")?.focus(); // the first chip, not the ×
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleClose() {
    returnFocus.current?.focus();
    onClose();
  }
  function close() {
    ref.current?.close(); // the close event does the rest
  }
  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  const chip = (pressed: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" className="sheet-chip" aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <dialog
      ref={ref}
      className="filter-sheet"
      aria-labelledby={titleId}
      aria-modal="true"
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      {/* The dim area above the sheet: a tap closes it (the × does the same for
          keyboard and screen reader users). */}
      <div className="sheet-scrim" aria-hidden="true" onClick={close} />
      {open && (
        <div className="sheet-panel">
          <span className="sheet-handle" aria-hidden="true" />
          <div className="sheet-head">
            <h2 id={titleId}>Filters</h2>
            <button type="button" className="dialog-close" aria-label="Close" onClick={close}>
              ×
            </button>
          </div>
          <div className="sheet-body">
            <div className="sheet-group" role="group" aria-labelledby={statusId}>
              <h3 id={statusId}>Status</h3>
              <div className="sheet-chips">
                {APPLICATION_STATUSES.map((s) =>
                  chip(filters.statuses.includes(s), STATUS_LABELS[s], () => onChange((f) => ({ ...f, statuses: toggleIn(f.statuses, s) }))),
                )}
              </div>
            </div>
            <div className="sheet-group" role="group" aria-labelledby={sourceId}>
              <h3 id={sourceId}>Source</h3>
              <div className="sheet-chips">
                {SOURCE_FILTERS.map((s) =>
                  chip(filters.sources.includes(s), s === "none" ? "Not set" : SOURCE_LABELS[s], () =>
                    onChange((f) => ({ ...f, sources: toggleIn(f.sources, s) })),
                  ),
                )}
              </div>
            </div>
            <div className="sheet-chips">
              {chip(filters.noReply, "No reply", () => onChange((f) => ({ ...f, noReply: !f.noReply })))}
              {chip(filters.upcoming, "Has upcoming interview", () => onChange((f) => ({ ...f, upcoming: !f.upcoming })))}
            </div>
          </div>
          <div className="sheet-foot">
            <button
              type="button"
              className="button-secondary"
              onClick={() => onChange((f) => ({ ...f, statuses: [], sources: [], noReply: false, upcoming: false }))}
            >
              Clear all
            </button>
            <button type="button" className="button-primary" onClick={close}>
              Show {shown} {shown === 1 ? "job" : "jobs"}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
