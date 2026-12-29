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
  ["/privacy", "Privacy"],
  ["/accessibility", "Accessibility"],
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

// Public pages: their own title and meta description (the signed-out "/" is
// the landing page, whose title is not "Home"). The description tag is in
// index.html; it is put back to the default when the page goes away.
export const DEFAULT_DESCRIPTION = "Dogear keeps your job applications, interviews, contacts and work authorization in one calm place.";

export function usePageMeta(title: string, description: string) {
  useEffect(() => {
    document.title = title;
    let tag = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!tag) {
      tag = document.createElement("meta");
      tag.name = "description";
      document.head.append(tag);
    }
    tag.content = description;
    return () => {
      tag.content = DEFAULT_DESCRIPTION;
    };
  }, [title, description]);
}
