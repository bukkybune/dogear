import { useEffect, useId, useRef, type ReactNode } from "react";

// A modal built on the native <dialog> element: the browser traps focus,
// closes on Escape, hides the page from screen readers, and returns focus
// to whatever opened it. No library needed, and it works under our CSP.
// variant "drawer" is the same element styled as a panel on the right.
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  variant = "modal",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: "modal" | "drawer";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The element focused when the dialog opened (usually the button that
  // opened it). Focus goes back there on close, explicitly: browsers differ
  // on restoring it, especially for a dialog opened inside another dialog.
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    }
    if (!open && dialog.open) {
      dialog.close();
      if (openerRef.current?.isConnected) openerRef.current.focus();
      openerRef.current = null;
    }
  }, [open]);

  return (
    // onClose fires for Escape and for dialog.close(); keep React state in sync.
    // React passes this event up the component tree even though the DOM
    // event does not bubble, so a dialog opened inside this one (e.g. the
    // interview form inside the drawer) would close this one too. Only react
    // to our own dialog closing.
    <dialog
      ref={ref}
      className={variant === "drawer" ? "dialog drawer" : "dialog"}
      aria-labelledby={titleId}
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-header">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p className="dialog-subtitle">{subtitle}</p>}
        </div>
        <button type="button" className="dialog-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      {open && children}
    </dialog>
  );
}
