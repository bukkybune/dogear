import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// One toast at a time, bottom center, in a polite live region (so its text
// is also the screen-reader announcement). A new toast replaces the current
// one; each toast is told how it ended, so owners can react (a pending
// delete is sent when its toast is replaced or times out).

export type ToastEnd = "timeout" | "replaced" | "action" | "dismissed";

export type ToastAction = { label: string; onClick: () => void };

export type ToastOptions = {
  message: string;
  actions?: ToastAction[];
  durationMs?: number; // default 6000
  tone?: "default" | "error";
  onEnd?: (how: ToastEnd) => void;
};

type ShownToast = ToastOptions & { key: number };

type ToastContext = { showToast: (options: ToastOptions) => void; dismissToast: () => void };

const Context = createContext<ToastContext | null>(null);

export const TOAST_DURATION_MS = 6000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ShownToast | null>(null);
  const current = useRef<ShownToast | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const nextKey = useRef(1);

  const end = useCallback((how: ToastEnd) => {
    const ending = current.current;
    if (!ending) return;
    window.clearTimeout(timer.current);
    current.current = null;
    setToast(null);
    ending.onEnd?.(how);
  }, []);

  const showToast = useCallback(
    (options: ToastOptions) => {
      end("replaced");
      const shown = { ...options, key: nextKey.current++ };
      current.current = shown;
      setToast(shown);
      timer.current = window.setTimeout(() => end("timeout"), options.durationMs ?? TOAST_DURATION_MS);
    },
    [end],
  );

  const dismissToast = useCallback(() => end("dismissed"), [end]);

  // Unmounting (sign-out) ends the toast, so owners can finish their work.
  useEffect(() => () => end("dismissed"), [end]);

  return (
    <Context.Provider value={{ showToast, dismissToast }}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div key={toast.key} className={toast.tone === "error" ? "toast toast-error" : "toast"}>
            <span>{toast.message}</span>
            {toast.actions?.map((action) => (
              <button
                key={action.label}
                type="button"
                className="toast-action"
                onClick={() => {
                  // End first, so the toast's owner knows an action was taken.
                  end("action");
                  action.onClick();
                }}
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </Context.Provider>
  );
}

export function useToast(): ToastContext {
  const context = useContext(Context);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>");
  return context;
}
