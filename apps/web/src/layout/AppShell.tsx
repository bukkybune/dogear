import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { useMe } from "../lib/me";
import { PendingDeleteProvider } from "../lib/pending-delete";
import { supabase } from "../lib/supabase";
import { ToastProvider } from "../lib/toast";

// Pages appear here as their slice is built (decision: no links to empty
// pages). The mockups also show Home. Authorization shows only
// while the module is on; it waits for /me, so a hidden module's link never
// flashes in.
function navItems(authorizationEnabled: boolean | undefined) {
  return [
    { to: "/tracker", label: "Tracker" },
    { to: "/calendar", label: "Calendar" },
    ...(authorizationEnabled === true ? [{ to: "/authorization", label: "Authorization" }] : []),
    { to: "/settings", label: "Settings" },
  ];
}

// The signed-in layout from the mockups: sidebar on the left, page on the right.
export function AppShell() {
  const auth = useAuth();
  const email = auth.status === "signed_in" ? auth.session.user.email : undefined;
  const [signingOut, setSigningOut] = useState(false);
  const me = useMe();

  async function handleSignOut() {
    setSigningOut(true);
    // AuthProvider clears cached data; RequireAuth sends the user to /login.
    await supabase.auth.signOut();
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <p className="sidebar-brand">Dogear</p>
        <nav aria-label="Main">
          <ul className="sidebar-nav">
            {navItems(me.data?.profile?.authorizationEnabled).map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} className="sidebar-link">
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sidebar-footer">
          <p className="sidebar-email" title={email}>
            {email}
          </p>
          <button type="button" className="sidebar-signout" onClick={handleSignOut} disabled={signingOut}>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </aside>
      <div className="app-main">
        {/* One toast at a time for every page; delete-with-undo uses it. */}
        <ToastProvider>
          <PendingDeleteProvider>
            <Outlet />
          </PendingDeleteProvider>
        </ToastProvider>
      </div>
    </div>
  );
}
