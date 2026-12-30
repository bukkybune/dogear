import { useEffect } from "react";
import { useLocation } from "react-router";
import { canonicalUrl, publicPage, type PublicPage, type PublicPath } from "../../seo";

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

// Public pages: their own title, description, canonical link and preview
// tags, from seo.ts (the signed-out "/" is the landing page, whose title is
// not "Home"). The built HTML file of each public page already has them; this
// keeps them right when the app navigates between pages. Put back to the
// landing page's when the page goes away (index.html's own tags).
const LANDING = publicPage("/");

function setTag(selector: string, create: () => HTMLElement, attr: "content" | "href", value: string) {
  let tag = document.head.querySelector<HTMLElement>(selector);
  if (!tag) {
    tag = create();
    document.head.append(tag);
  }
  tag.setAttribute(attr, value);
}

function applyMeta(page: PublicPage) {
  const meta = (attr: "name" | "property", key: string) => () => {
    const tag = document.createElement("meta");
    tag.setAttribute(attr, key);
    return tag;
  };
  const url = canonicalUrl(page.path);
  setTag('meta[name="description"]', meta("name", "description"), "content", page.description);
  setTag('link[rel="canonical"]', () => Object.assign(document.createElement("link"), { rel: "canonical" }), "href", url);
  setTag('meta[property="og:title"]', meta("property", "og:title"), "content", page.title);
  setTag('meta[property="og:description"]', meta("property", "og:description"), "content", page.description);
  setTag('meta[property="og:url"]', meta("property", "og:url"), "content", url);
  setTag('meta[name="twitter:title"]', meta("name", "twitter:title"), "content", page.title);
  setTag('meta[name="twitter:description"]', meta("name", "twitter:description"), "content", page.description);
}

export function usePageMeta(path: PublicPath) {
  useEffect(() => {
    const page = publicPage(path);
    document.title = page.title;
    applyMeta(page);
    return () => applyMeta(LANDING);
  }, [path]);
}
