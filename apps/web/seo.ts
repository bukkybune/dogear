// Search engines and link previews for the public pages. One list, used by
// the build (each public page gets its own HTML file with its own head, so
// crawlers and link previews that run no JavaScript see the right title and
// description), by robots.txt and sitemap.xml, and by the pages themselves
// (usePageMeta keeps the head in step on navigation).
//
// No inline scripts or styles: only <meta> and <link> tags (strict CSP).

export const SITE_URL = "https://dogearapp.app";

export type PublicPage = {
  path: "/" | `/${string}`;
  // The file Cloudflare Pages serves at `path` ("privacy.html" for /privacy).
  file: string;
  title: string;
  description: string;
};

export const PUBLIC_PAGES = [
  {
    path: "/",
    file: "index.html",
    title: "Dogear: your job search in one calm place",
    description: "Dogear keeps your job applications, interviews, contacts and work authorization in one calm place.",
  },
  {
    path: "/privacy",
    file: "privacy.html",
    title: "Privacy policy · Dogear",
    description: "What Dogear stores, who it shares it with, and how to delete your account.",
  },
  {
    path: "/accessibility",
    file: "accessibility.html",
    title: "Accessibility statement · Dogear",
    description: "How Dogear works with keyboards, screen readers and other assistive technology.",
  },
] as const satisfies readonly PublicPage[];

export type PublicPath = (typeof PUBLIC_PAGES)[number]["path"];

export const publicPage = (path: PublicPath): PublicPage => PUBLIC_PAGES.find((p) => p.path === path)!;

export const canonicalUrl = (path: string) => (path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`);

// A simple 1200 x 630 card (public/og-image.png).
export const OG_IMAGE = { path: "/og-image.png", width: 1200, height: 630, alt: "Dogear: your job search in one calm place" };

// Signed-in app routes: never crawled (robots.txt) and never indexed
// (X-Robots-Tag). Each covers its sub-paths too (/tracker/<id>).
export const APP_ROUTES = ["/tracker", "/calendar", "/analytics", "/authorization", "/settings"] as const;
// Sign-in and account pages: crawlable (so a crawler sees the header) but
// never indexed.
export const NOINDEX_ROUTES = ["/login", "/signup", "/forgot-password", "/reset-password", "/account-deleted"] as const;

const escapeAttr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeText = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The head tags for one public page. index.html has the placeholder
// <!--seo-head--> where the landing page's go.
export function seoHead(page: PublicPage): string {
  const url = canonicalUrl(page.path);
  const image = `${SITE_URL}${OG_IMAGE.path}`;
  const meta = (attr: "name" | "property", key: string, content: string) => `<meta ${attr}="${key}" content="${escapeAttr(content)}" />`;
  return [
    `<title>${escapeText(page.title)}</title>`,
    meta("name", "description", page.description),
    `<link rel="canonical" href="${escapeAttr(url)}" />`,
    meta("property", "og:type", "website"),
    meta("property", "og:site_name", "Dogear"),
    meta("property", "og:title", page.title),
    meta("property", "og:description", page.description),
    meta("property", "og:url", url),
    meta("property", "og:image", image),
    meta("property", "og:image:width", String(OG_IMAGE.width)),
    meta("property", "og:image:height", String(OG_IMAGE.height)),
    meta("property", "og:image:alt", OG_IMAGE.alt),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:title", page.title),
    meta("name", "twitter:description", page.description),
    meta("name", "twitter:image", image),
    meta("name", "twitter:image:alt", OG_IMAGE.alt),
  ].join("\n    ");
}

export const SEO_PLACEHOLDER = "<!--seo-head-->";

// The built index.html with another public page's head.
export function pageHtml(indexHtml: string, page: PublicPage): string {
  const landing = seoHead(publicPage("/"));
  if (!indexHtml.includes(landing)) throw new Error("index.html does not have the landing page's head tags.");
  return indexHtml.replace(landing, seoHead(page));
}

export function robotsTxt(): string {
  return [
    "User-agent: *",
    "Allow: /",
    ...APP_ROUTES.map((route) => `Disallow: ${route}`),
    "",
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ].join("\n");
}

export function sitemapXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...PUBLIC_PAGES.map((p) => `  <url><loc>${canonicalUrl(p.path)}</loc></url>`),
    "</urlset>",
    "",
  ].join("\n");
}

// _headers rules: X-Robots-Tag on every route that must not be indexed.
export function noindexHeaderRules(): string[] {
  return [...APP_ROUTES, ...NOINDEX_ROUTES].flatMap((route) => [route, `${route}/*`]).flatMap((rule) => [rule, "  X-Robots-Tag: noindex, nofollow", ""]);
}
