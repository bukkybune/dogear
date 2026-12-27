import { useEffect, useId, useRef, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";

// A modal built on the native <dialog> element: the browser traps focus,
// closes on Escape, hides the page from screen readers, and returns focus
// to whatever opened it. No library needed, and it works under our CSP.
// variant "drawer" is the same element styled as a panel on the right;
// variant "nav" is the navigation drawer on the left (phone and tablet), its
// title the wordmark and its close button a "Close menu" chevron.
//
// Every way of closing (Escape, the × button, a backdrop click when
// `dismissOnBackdrop` is set, or the parent setting open to false) ends in
// the element's close event, which returns focus and calls onClose once.
// `beforeClose` can hold the first three (return false), e.g. to ask about
// unsaved changes first.
const FIRST_CONTROL = [
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "button:not([disabled]):not(.dialog-close)",
  "a[href]",
]
  .map((selector) => `:scope > :not(.dialog-header) ${selector}, :scope > ${selector}`)
  .join(", ");

export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  eyebrow,
  tag,
  variant = "modal",
  id,
  dismissOnBackdrop = false,
  beforeClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  // A small line above the title (e.g. "Step 1 of 2").
  eyebrow?: string;
  // A tag above that line (e.g. "Period saved · OPT · …").
  tag?: ReactNode;
  variant?: "modal" | "drawer" | "nav";
  // For aria-controls on the button that opens it.
  id?: string;
  // Close when the dimmed area outside the dialog is clicked. Off by default:
  // a stray click must not throw away a half-filled form.
  dismissOnBackdrop?: boolean;
  // Called before Escape, × or a backdrop click closes it; false keeps it open.
  beforeClose?: () => boolean;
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
      // Start on the first control of the content (not the × button), the
      // same in every browser.
      // A control marked data-autofocus wins (e.g. "Type the number of days").
      (dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog.querySelector<HTMLElement>(FIRST_CONTROL))?.focus();
    }
    if (!open && dialog.open) dialog.close(); // the close event does the rest
  }, [open]);

  // A menu open when the press started: that click only closes the menu.
  const menuOpenAtPress = useRef(false);
  const requestClose = () => {
    if (beforeClose && !beforeClose()) return;
    ref.current?.close();
  };

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (!dismissOnBackdrop || event.target !== event.currentTarget) return;
    if (menuOpenAtPress.current) return;
    // A click on the dialog element itself is either its padding or the
    // backdrop; only a point outside its box is the backdrop.
    const box = event.currentTarget.getBoundingClientRect();
    const inside =
      event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) requestClose();
  }

  return (
    // onClose fires for Escape and for dialog.close(); keep React state in sync.
    // React passes this event up the component tree even though the DOM
    // event does not bubble, so a dialog opened inside this one (e.g. the
    // interview form inside the drawer) would close this one too. Only react
    // to our own dialog closing.
    <dialog
      ref={ref}
      id={id}
      className={variant === "drawer" ? "dialog drawer" : variant === "nav" ? "dialog nav-drawer" : "dialog"}
      aria-labelledby={titleId}
      onPointerDown={() => {
        menuOpenAtPress.current = !!document.querySelector('[aria-haspopup="menu"][aria-expanded="true"]');
      }}
      onClick={handleBackdropClick}
      // Escape: through beforeClose too. Only our own dialog's cancel (a
      // dialog opened inside this one handles its own).
      onCancel={(event: SyntheticEvent<HTMLDialogElement>) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        requestClose();
      }}
      onClose={(event) => {
        if (event.target !== event.currentTarget) return;
        if (openerRef.current?.isConnected) openerRef.current.focus();
        openerRef.current = null;
        onClose();
      }}
    >
      <div className="dialog-header">
        <div>
          {tag && <div className="dialog-tag">{tag}</div>}
          {eyebrow && <p className="dialog-eyebrow">{eyebrow}</p>}
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p className="dialog-subtitle">{subtitle}</p>}
        </div>
        {variant === "nav" ? (
          <button type="button" className="dialog-close" onClick={requestClose} aria-label="Close menu">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M14.5 6l-6 6 6 6" />
            </svg>
          </button>
        ) : (
          <button type="button" className="dialog-close" onClick={requestClose} aria-label="Close">
            ×
          </button>
        )}
      </div>
      {open && children}
    </dialog>
  );
}
