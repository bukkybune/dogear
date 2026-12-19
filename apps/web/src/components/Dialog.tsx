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

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    // onClose fires for Escape and for dialog.close(); keep React state in sync.
    <dialog
      ref={ref}
      className={variant === "drawer" ? "dialog drawer" : "dialog"}
      aria-labelledby={titleId}
      onClose={onClose}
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
