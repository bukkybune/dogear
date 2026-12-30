import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { api } from "./api";
import { env } from "./env";
import { queryKeys } from "./query";
import { TOAST_DURATION_MS, useToast } from "./toast";

// Delete with undo, done on the client (decision in step 6): the job is hidden
// at once and a toast offers Undo; the DELETE is only sent when the toast
// ends any other way: it times out, it is replaced by another toast (only one
// shows at a time, so the delete is sent rather than lost), or the page goes
// away. The server stays a simple hard delete.

export const UNDO_WINDOW_MS = TOAST_DURATION_MS;

type Pending = { id: string; label: string; token: string | null };

type PendingDeleteContext = {
  pendingIds: ReadonlySet<string>;
  scheduleDelete: (id: string, label: string) => void;
};

const Context = createContext<PendingDeleteContext | null>(null);

export function PendingDeleteProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const auth = useAuth();
  const { showToast } = useToast();
  const pendingRef = useRef<Pending | null>(null);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());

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
    try {
      await api.deleteApplication(pending.id);
      queryClient.removeQueries({ queryKey: queryKeys.application(pending.id) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.applications });
      unhide(pending.id);
    } catch {
      // Put it back and say so.
      unhide(pending.id);
      showToast({
        message: `Could not delete ${pending.label}. It is back in your list.`,
        tone: "error",
        actions: [{ label: "Dismiss", onClick: () => {} }],
      });
    }
  }, [queryClient, unhide, showToast]);

  const scheduleDelete = useCallback(
    (id: string, label: string) => {
      // Captured now so the page-close path below needs nothing async.
      const token = auth.status === "signed_in" ? auth.session.access_token : null;
      // Showing this toast ends the previous one, which commits any earlier
      // pending delete (through its onEnd) before this one is recorded.
      showToast({
        message: `Deleted ${label}`,
        durationMs: UNDO_WINDOW_MS,
        actions: [
          {
            label: "Undo",
            onClick: () => {
              if (pendingRef.current?.id !== id) return;
              pendingRef.current = null;
              unhide(id);
            },
          },
        ],
        onEnd: (how) => {
          if (how !== "action" && pendingRef.current?.id === id) void commit();
        },
      });
      pendingRef.current = { id, label, token };
      setPendingIds((ids) => new Set(ids).add(id));
    },
    [auth, commit, showToast, unhide],
  );

  // Closing the tab during the undo window: send the DELETE anyway with
  // `keepalive`, which lets the request outlive the page. It must start
  // synchronously (no awaiting a fresh token), hence the captured token.
  useEffect(() => {
    function handlePageHide() {
      const pending = pendingRef.current;
      if (!pending?.token) return;
      pendingRef.current = null;
      void fetch(`${env.apiBaseUrl}/applications/${pending.id}`, {
        method: "DELETE",
        keepalive: true,
        headers: { authorization: `Bearer ${pending.token}` },
      });
    }
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      // Unmounting (e.g. signing out) during the window: send it now too.
      handlePageHide();
    };
  }, []);

  return <Context.Provider value={{ pendingIds, scheduleDelete }}>{children}</Context.Provider>;
}

export function usePendingDelete(): PendingDeleteContext {
  const context = useContext(Context);
  if (!context) throw new Error("usePendingDelete must be used inside <PendingDeleteProvider>");
  return context;
}
