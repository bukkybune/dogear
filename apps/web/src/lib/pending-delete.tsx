import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { api } from "./api";
import { queryKeys } from "./query";

// Delete with undo, done on the client (decision in step 6): the job is hidden
// at once and a toast offers Undo; the DELETE is only sent when the toast
// times out. The server stays a simple hard delete.

export const UNDO_WINDOW_MS = 6000;

type Pending = { id: string; label: string; token: string | null; timer: number };
type Message = { kind: "deleted"; label: string } | { kind: "failed"; label: string };

type PendingDeleteContext = {
  pendingIds: ReadonlySet<string>;
  scheduleDelete: (id: string, label: string) => void;
};

const Context = createContext<PendingDeleteContext | null>(null);

export function PendingDeleteProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const auth = useAuth();
  const pendingRef = useRef<Pending | null>(null);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState<Message | null>(null);

  const unhide = useCallback((id: string) => {
    setPendingIds((ids) => {
      const next = new Set(ids);
      next.delete(id);
      return next;
    });
  }, []);

  // Send the DELETE for whatever is pending now.
  const commit = useCallback(async () => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    window.clearTimeout(pending.timer);
    setMessage((m) => (m?.kind === "deleted" ? null : m));
    try {
      await api.deleteApplication(pending.id);
      queryClient.removeQueries({ queryKey: queryKeys.application(pending.id) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.applications });
      unhide(pending.id);
    } catch {
      // Put it back and say so.
      unhide(pending.id);
      setMessage({ kind: "failed", label: pending.label });
    }
  }, [queryClient, unhide]);

  const scheduleDelete = useCallback(
    (id: string, label: string) => {
      // One undo at a time: a new delete commits the previous one now.
      void commit();
      const timer = window.setTimeout(() => void commit(), UNDO_WINDOW_MS);
      // Captured now so the page-close path below needs nothing async.
      const token = auth.status === "signed_in" ? auth.session.access_token : null;
      pendingRef.current = { id, label, token, timer };
      setPendingIds((ids) => new Set(ids).add(id));
      setMessage({ kind: "deleted", label });
    },
    [auth, commit],
  );

  const undo = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    window.clearTimeout(pending.timer);
    unhide(pending.id);
    setMessage(null);
  }, [unhide]);

  // Closing the tab during the undo window: send the DELETE anyway with
  // `keepalive`, which lets the request outlive the page. It must start
  // synchronously (no awaiting a fresh token), hence the captured token.
  useEffect(() => {
    function handlePageHide() {
      const pending = pendingRef.current;
      if (!pending?.token) return;
      pendingRef.current = null;
      void fetch(`/api/applications/${pending.id}`, {
        method: "DELETE",
        keepalive: true,
        headers: { authorization: `Bearer ${pending.token}` },
      });
    }
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      // Unmounting (e.g. signing out) during the window: send it now too,
      // rather than leaving a timer to fire after the session is gone.
      if (pendingRef.current) window.clearTimeout(pendingRef.current.timer);
      handlePageHide();
    };
  }, []);

  return (
    <Context.Provider value={{ pendingIds, scheduleDelete }}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {message?.kind === "deleted" && (
          <div className="toast">
            <span>Deleted {message.label}</span>
            <button type="button" className="toast-action" onClick={undo}>
              Undo
            </button>
          </div>
        )}
        {message?.kind === "failed" && (
          <div className="toast toast-error">
            <span>Could not delete {message.label}. It is back in your list.</span>
            <button type="button" className="toast-action" onClick={() => setMessage(null)}>
              Dismiss
            </button>
          </div>
        )}
      </div>
    </Context.Provider>
  );
}

export function usePendingDelete(): PendingDeleteContext {
  const context = useContext(Context);
  if (!context) throw new Error("usePendingDelete must be used inside <PendingDeleteProvider>");
  return context;
}
