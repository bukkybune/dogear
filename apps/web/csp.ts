// Content Security Policy for the web app. This is the single source of truth:
// vite.config.ts sends it from the dev and preview servers, and the hosting
// config will send the same production policy when we deploy.
//
// It tells the browser what the page may load and connect to. Anything not
// listed is blocked, so an injected script cannot run or send data anywhere.

type Mode = "production" | "development";

export function buildCsp({ supabaseUrl, mode }: { supabaseUrl: string; mode: Mode }) {
  const supabaseOrigin = new URL(supabaseUrl).origin;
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
    "connect-src": ["'self'", supabaseOrigin, ...(dev ? ["ws://localhost:5173"] : [])],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
  };

  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}
