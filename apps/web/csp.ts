// Content Security Policy for the web app. This is the single source of truth:
// vite.config.ts sends it from the dev and preview servers, and writes the
// same production policy into dist/_headers for Cloudflare Pages.
//
// It tells the browser what the page may load and connect to. Anything not
// listed is blocked, so an injected script cannot run or send data anywhere.

import { noindexHeaderRules } from "./seo";

type Mode = "production" | "development";

// apiUrl: the API's address when it is on another origin (a production build,
// VITE_API_URL). Dev uses the same-origin /api proxy, covered by 'self'.
export function buildCsp({ supabaseUrl, apiUrl, mode }: { supabaseUrl: string; apiUrl?: string; mode: Mode }) {
  const supabaseOrigin = new URL(supabaseUrl).origin;
  const apiOrigin = apiUrl ? new URL(apiUrl).origin : null;
  const dev = mode === "development";

  const directives: Record<string, string[]> = {
    "default-src": ["'none'"],
    // Dev only: Vite injects an inline React refresh script and inline <style>
    // tags for hot reload. The production build has neither.
    "script-src": ["'self'", ...(dev ? ["'unsafe-inline'"] : [])],
    "style-src": ["'self'", ...(dev ? ["'unsafe-inline'"] : [])],
    "font-src": ["'self'"],
    "img-src": ["'self'", "data:"],
    // Dev only: the websocket Vite uses to push hot-reload updates.
    "connect-src": [
      "'self'",
      ...(apiOrigin && apiOrigin !== supabaseOrigin ? [apiOrigin] : []),
      supabaseOrigin,
      ...(dev ? ["ws://localhost:5173"] : []),
    ],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
  };

  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

// The other security headers, the same everywhere (dev, preview, Pages).
export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

// dist/_headers for Cloudflare Pages: every response gets the production CSP
// and the headers above, plus HSTS (https only, so not sent by the local
// servers); Vite's hashed files in /assets never change, so they cache for
// a year.
export function pagesHeadersFile(csp: string): string {
  const all = { "Content-Security-Policy": csp, ...SECURITY_HEADERS, "Strict-Transport-Security": "max-age=31536000" };
  return [
    "/*",
    ...Object.entries(all).map(([name, value]) => `  ${name}: ${value}`),
    "",
    "/assets/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    ...noindexHeaderRules(),
  ].join("\n");
}

// dist/_redirects. No catch-all rule on purpose: on Pages a _redirects rule
// wins even over a real file, so "/* /index.html 200" would answer
// /assets/*.js with HTML. Pages already serves index.html (200) for any path
// with no file when there is no top-level 404.html, which is the fallback
// the app's routes (/, /privacy, /accessibility, /tracker/...) need.
export const PAGES_REDIRECTS_FILE = `# Single-page app: Cloudflare Pages serves index.html for unknown paths by
# itself (no top-level 404.html). Do not add "/* /index.html 200" here: a rule
# wins over real files, so it would also rewrite /assets/*.
`;
