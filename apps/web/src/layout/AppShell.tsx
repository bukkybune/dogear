import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { useLayoutSize } from "../lib/breakpoints";
import { useMe } from "../lib/me";
import { PendingDeleteProvider } from "../lib/pending-delete";
import { readSidebarPref, writeSidebarPref, type SidebarPref } from "../lib/sidebar-pref";
import { useSignOut } from "../lib/sign-out";
import { ToastProvider } from "../lib/toast";
import { NavIcon, type NavIconName } from "./NavIcon";

// Pages appear here as their slice is built (decision: no links to empty
// pages). Home comes first. Authorization shows only while the
// module is on; it waits for /me, so a hidden module's link never flashes in.
function navItems(authorizationEnabled: boolean | undefined): { to: string; label: string; icon: NavIconName }[] {
  return [
    { to: "/", label: "Home", icon: "home" },
    { to: "/tracker", label: "Tracker", icon: "tracker" },
    { to: "/calendar", label: "Calendar", icon: "calendar" },
    ...(authorizationEnabled === true ? [{ to: "/authorization", label: "Authorization", icon: "authorization" as const }] : []),
    { to: "/settings", label: "Settings", icon: "settings" },
  ];
}

const NAV_ID = "main-nav";

// The signed-in layout. One navigation, laid out three ways (responsive
// slice 1):
// - phone (under 700px): a slim top bar with the name, and the same nav as a
//   tab bar fixed to the bottom (CSS). Sign out lives in Settings.
// - tablet (700 to 1100px): the icon rail (always).
// - desktop (over 1100px): the sidebar, which « folds into the same rail
//   (remembered in this browser).
// JS picks only "rail or not" (CSS cannot combine "tablet width" with "the
// user folded it"), so the rail is one set of styles: .app-shell--rail.
export function AppShell() {
  const auth = useAuth();
  const email = auth.status === "signed_in" ? auth.session.user.email : undefined;
  const { signingOut, signOut } = useSignOut();
  const me = useMe();
  const size = useLayoutSize();
  const [pref, setPref] = useState<SidebarPref>(readSidebarPref);
  const rail = size === "tablet" || (size === "desktop" && pref === "closed");

  function toggleSidebar() {
    const next = pref === "open" ? "closed" : "open";
    setPref(next);
    writeSidebarPref(next);
  }

  return (
    <div className={`app-shell${rail ? " app-shell--rail" : ""}`}>
      <aside className="sidebar">
        <div className="sidebar-top">
          <p className="sidebar-brand">
            <span className="brand-full">Dogear</span>
            <span className="brand-short" aria-hidden="true">
              D
            </span>
          </p>
          {size === "desktop" && (
            <button
              type="button"
              className="sidebar-collapse"
              aria-label={pref === "open" ? "Collapse sidebar" : "Expand sidebar"}
              aria-expanded={pref === "open"}
              aria-controls={NAV_ID}
              onClick={toggleSidebar}
            >
              {pref === "open" ? "«" : "»"}
            </button>
          )}
        </div>
        <nav id={NAV_ID} aria-label="Main">
          <ul className="sidebar-nav">
            {navItems(me.data?.profile?.authorizationEnabled).map((item) => (
              <li key={item.to}>
                {/* NavLink sets aria-current="page" on the active one. */}
                <NavLink to={item.to} end={item.to === "/"} className="sidebar-link">
                  <NavIcon name={item.icon} />
                  <span className="nav-label">{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sidebar-footer">
          <p className="sidebar-email" title={email}>
            {email}
          </p>
          <button type="button" className="sidebar-signout" onClick={signOut} disabled={signingOut}>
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
