import { useEffect, useState } from "react";
import { Dialog } from "../components/Dialog";
import { NavLink, Outlet } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { useLayoutSize } from "../lib/breakpoints";
import { useMe } from "../lib/me";
import { usePageTitle } from "../lib/page-title";
import { PendingDeleteProvider } from "../lib/pending-delete";
import { readSidebarPref, writeSidebarPref, type SidebarPref } from "../lib/sidebar-pref";
import { useSignOut } from "../lib/sign-out";
import { ToastProvider } from "../lib/toast";
import { WakingNotice } from "../lib/api-waking";
import { NavIcon, type NavIconName } from "./NavIcon";

// Pages appear here as their slice is built (decision: no links to empty
// pages). Home comes first. Authorization shows only while the
// module is on; it waits for /me, so a hidden module's link never flashes in.
function navItems(authorizationEnabled: boolean | undefined): { to: string; label: string; icon: NavIconName }[] {
  return [
    { to: "/", label: "Home", icon: "home" },
    { to: "/tracker", label: "Tracker", icon: "tracker" },
    { to: "/calendar", label: "Calendar", icon: "calendar" },
    { to: "/analytics", label: "Analytics", icon: "analytics" },
    ...(authorizationEnabled === true ? [{ to: "/authorization", label: "Authorization", icon: "authorization" as const }] : []),
    { to: "/settings", label: "Settings", icon: "settings" },
  ];
}

const NAV_ID = "main-nav";
const MENU_ID = "nav-drawer";

// The signed-in layout. One navigation, shown two ways:
// - desktop (over 1100px): the sidebar, which « folds into the rail
//   (remembered in this browser), as .app-shell--rail.
// - phone and tablet (1100px and under): no sidebar; a 44px hamburger at the
//   top left of the page opens the navigation drawer from the left (the
//   shared Dialog: focus kept inside, Escape, a click outside, focus back on
//   the hamburger). Choosing a page closes it; growing to desktop closes it.
export function AppShell() {
  const auth = useAuth();
  const email = auth.status === "signed_in" ? auth.session.user.email : undefined;
  const { signingOut, signOut } = useSignOut();
  const me = useMe();
  const size = useLayoutSize();
  const [pref, setPref] = useState<SidebarPref>(readSidebarPref);
  const compact = size !== "desktop";
  const rail = !compact && pref === "closed";
  const [menuOpen, setMenuOpen] = useState(false);
  const items = navItems(me.data?.profile?.authorizationEnabled);
  usePageTitle();

  // Growing to desktop width: the sidebar takes over, the drawer closes.
  useEffect(() => {
    if (!compact) setMenuOpen(false);
  }, [compact]);

  function toggleSidebar() {
    const next = pref === "open" ? "closed" : "open";
    setPref(next);
    writeSidebarPref(next);
  }

  return (
    <div className={`app-shell${rail ? " app-shell--rail" : ""}`}>
      {/* The first tab stop: past the navigation, straight to the page. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      {!compact && (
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
              {items.map((item) => (
                <li key={item.to}>
                  {/* NavLink sets aria-current="page" on the active one. */}
                  <NavLink to={item.to} end={item.to === "/"} className="sidebar-link">
                    <NavIcon name={item.icon} />
                    <span className="nav-label" data-label={item.label}>
                      {item.label}
                    </span>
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
      )}
      <div className="app-main">
        {compact && (
          <div className="nav-topbar">
            <button
              type="button"
              className="nav-hamburger"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-controls={MENU_ID}
              onClick={() => setMenuOpen(true)}
            >
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
          </div>
        )}
        {/* The page itself: the skip link's target, outside the navigation. */}
        <main id="main" className="app-content" tabIndex={-1}>
          {/* One toast at a time for every page; delete-with-undo uses it. */}
          <WakingNotice />
          <ToastProvider>
            <PendingDeleteProvider>
              <Outlet />
            </PendingDeleteProvider>
          </ToastProvider>
        </main>
      </div>
      {compact && (
        // A modal: while it is open nothing else can be used, and while the
        // job drawer (also a modal) is open the hamburger cannot be reached,
        // so the two are never open together. No unsaved-changes question.
        <Dialog id={MENU_ID} variant="nav" title="Dogear" open={menuOpen} onClose={() => setMenuOpen(false)} dismissOnBackdrop>
          <nav aria-label="Main">
            <ul className="nav-drawer-list">
              {items.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end={item.to === "/"} className="nav-drawer-link" onClick={() => setMenuOpen(false)}>
                    <NavIcon name={item.icon} />
                    <span>{item.label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="nav-drawer-footer">
            <p className="nav-drawer-email" title={email}>
              {email}
            </p>
            <button type="button" className="sidebar-signout" onClick={signOut} disabled={signingOut}>
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
