import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";

// "loading" is a real state: on page load supabase-js needs a moment to
// restore the session from storage. Treating it as "signed out" would flash
// the login page for signed-in users on every refresh.
export type AuthState =
  | { status: "loading" }
  | { status: "signed_out" }
  | { status: "signed_in"; session: Session };

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const queryClient = useQueryClient();

  useEffect(() => {
    let currentUserId: string | null = null;
    // Fires once right away with the restored session (INITIAL_SESSION),
    // then on every sign-in, sign-out, and token refresh.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      // Privacy: when the user signs out or a different user signs in, drop
      // every cached query, so nobody sees the previous user's jobs.
      const userId = session?.user.id ?? null;
      if (userId !== currentUserId) queryClient.clear();
      currentUserId = userId;

      setState(session ? { status: "signed_in", session } : { status: "signed_out" });
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const state = useContext(AuthContext);
  if (!state) throw new Error("useAuth must be used inside <AuthProvider>");
  return state;
}
