import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// One toast at a time, bottom center, in a polite live region (so its text
// is also the screen-reader announcement). It never takes focus; its timer
// pauses while it is hovered or has focus, and it has a Dismiss button. A new toast replaces the current
// one; each toast is told how it ended, so owners can react (a pending
// delete is sent when its toast is replaced or times out).

export type ToastEnd = "timeout" | "replaced" | "action" | "dismissed";

export type ToastAction = { label: string; onClick: () => void };

export type ToastOptions = {
  message: string;
  actions?: ToastAction[];
  durationMs?: number; // default 10000
  tone?: "default" | "error";
  onEnd?: (how: ToastEnd) => void;
};

type ShownToast = ToastOptions & { key: number };

type ToastContext = { showToast: (options: ToastOptions) => void; dismissToast: () => void };

const Context = createContext<ToastContext | null>(null);

export const TOAST_DURATION_MS = 10_000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ShownToast | null>(null);
  const current = useRef<ShownToast | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const nextKey = useRef(1);
  // Time left on the current toast, and when its timer last started.
  const remaining = useRef(0);
  const startedAt = useRef(0);
  const paused = useRef({ hover: false, focus: false });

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
      paused.current = { hover: false, focus: false };
      remaining.current = options.durationMs ?? TOAST_DURATION_MS;
      startedAt.current = Date.now();
      timer.current = window.setTimeout(() => end("timeout"), remaining.current);
    },
    [end],
  );

  // Hover or focus inside the toast pauses its timer; leaving both resumes
  // it with the time that was left.
  const setPaused = useCallback(
    (reason: "hover" | "focus", value: boolean) => {
      if (!current.current) return;
      const wasPaused = paused.current.hover || paused.current.focus;
      paused.current = { ...paused.current, [reason]: value };
      const isPaused = paused.current.hover || paused.current.focus;
      if (isPaused && !wasPaused) {
        window.clearTimeout(timer.current);
        remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
      } else if (!isPaused && wasPaused) {
        startedAt.current = Date.now();
        timer.current = window.setTimeout(() => end("timeout"), remaining.current);
      }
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
          <div
            key={toast.key}
            className={toast.tone === "error" ? "toast toast-error" : "toast"}
            onMouseEnter={() => setPaused("hover", true)}
            onMouseLeave={() => setPaused("hover", false)}
            onFocus={() => setPaused("focus", true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused("focus", false);
            }}
          >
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
            <button type="button" className="toast-action toast-dismiss" onClick={() => end("dismissed")}>
              Dismiss
            </button>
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
