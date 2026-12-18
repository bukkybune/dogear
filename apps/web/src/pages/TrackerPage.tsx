import { useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthProvider";

// Placeholder until step 6 builds the real Tracker.
export function TrackerPage() {
  const auth = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const email = auth.status === "signed_in" ? auth.session.user.email : undefined;

  async function handleSignOut() {
    setSigningOut(true);
    // AuthProvider sees the session end and RequireAuth redirects to /login.
    await supabase.auth.signOut();
  }

  return (
    <main className="placeholder-page">
      <h1>Tracker</h1>
      <p>Signed in as {email}</p>
      <button type="button" className="button-secondary" onClick={handleSignOut} disabled={signingOut}>
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
    </main>
  );
}
