// Whether the desktop sidebar is open or folded into the icon rail,
// remembered in this browser. Storage can be blocked (private modes, policy):
// every access is guarded, and anything unreadable means open.
export const SIDEBAR_STORAGE_KEY = "dogear.sidebar";
export type SidebarPref = "open" | "closed";

export function readSidebarPref(): SidebarPref {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "closed" ? "closed" : "open";
  } catch {
    return "open";
  }
}

export function writeSidebarPref(value: SidebarPref): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, value);
  } catch {
    // Not remembered; the choice still applies for this visit.
  }
}
