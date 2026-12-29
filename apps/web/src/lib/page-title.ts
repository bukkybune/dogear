import { useEffect } from "react";
import { useLocation } from "react-router";

// One title per route, "<Page> · Dogear". Never a job title or company name.
const TITLES: [prefix: string, title: string][] = [
  ["/tracker", "Tracker"],
  ["/calendar", "Calendar"],
  ["/analytics", "Analytics"],
  ["/authorization", "Authorization"],
  ["/settings", "Settings"],
  ["/login", "Sign in"],
  ["/signup", "Create an account"],
  ["/forgot-password", "Forgot password"],
  ["/reset-password", "Reset password"],
  ["/account-deleted", "Account deleted"],
];

export function pageTitle(pathname: string): string {
  if (pathname === "/") return "Home · Dogear";
  const hit = TITLES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return hit ? `${hit[1]} · Dogear` : "Dogear";
}

// Keeps document.title in step with the route.
export function usePageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = pageTitle(pathname);
  }, [pathname]);
}
