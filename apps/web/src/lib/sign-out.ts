import { useState } from "react";
import { supabase } from "./supabase";

// Sign out, from the sidebar (tablet, desktop) or Settings (phone).
// AuthProvider clears cached data; RequireAuth sends the user to /login.
export function useSignOut() {
  const [signingOut, setSigningOut] = useState(false);
  async function signOut() {
    setSigningOut(true);
    await supabase.auth.signOut();
  }
  return { signingOut, signOut };
}
