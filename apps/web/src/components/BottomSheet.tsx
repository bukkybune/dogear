import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";

// The phone bottom sheet (responsive slices 2 and 3), shared by the Tracker's
// Filters and the Calendar's agenda card. A native modal <dialog>: the browser
// traps focus and makes the page inert. Its box runs from the top of the
// screen to the top of the bottom tab bar and holds its own dim area (tap to
// close) and the sheet, so the sheet sits right on the tab bar and the tab
// bar itself is neither covered nor dimmed (the real ::backdrop is
// transparent). Closes with Esc, the dim area or the × in `head`.
export function BottomSheet({
  open,
  onClose,
  labelledBy,
  returnFocus,
  initialFocus,
  className,
  head,
  children,
}: {
  open: boolean;
  onClose: () => void;
  // The id of the sheet's title.
  labelledBy: string;
  // Where focus goes on close (the control that opened it: a tap does not
  // always focus what was tapped, e.g. in Safari).
  returnFocus: RefObject<HTMLElement | null>;
  // A selector for the first control to focus inside; else the panel itself.
  initialFocus?: string;
  className?: string;
  // The top row: content on the left, the × (closeButton) on the right.
  head: (closeButton: ReactNode) => ReactNode;
  // The sheet's content; `close` closes it the same way as the × (focus
  // returns, onClose runs once).
  children: (close: () => void) => ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      const first = initialFocus ? dialog.querySelector<HTMLElement>(initialFocus) : null;
      (first ?? dialog.querySelector<HTMLElement>(".sheet-panel"))?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, initialFocus]);

  function close() {
    ref.current?.close(); // the close event does the rest
  }
  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  const closeButton = (
    <button type="button" className="dialog-close" aria-label="Close" onClick={close}>
      ×
    </button>
  );

  return (
    <dialog
      ref={ref}
      className={`bottom-sheet${className ? ` ${className}` : ""}`}
      aria-labelledby={labelledBy}
      aria-modal="true"
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={(event) => {
        if (event.target !== event.currentTarget) return;
        returnFocus.current?.focus();
        onClose();
      }}
    >
      {/* The dim area above the sheet: a tap closes it (the × does the same for
          keyboard and screen reader users). */}
      <div className="sheet-scrim" aria-hidden="true" onClick={close} />
      {open && (
        <div className="sheet-panel" tabIndex={-1}>
          <span className="sheet-handle" aria-hidden="true" />
          <div className="sheet-head">{head(closeButton)}</div>
          {children(close)}
        </div>
      )}
    </dialog>
  );
}
