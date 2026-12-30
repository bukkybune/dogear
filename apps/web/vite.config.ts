/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { buildCsp, pagesHeadersFile, PAGES_REDIRECTS_FILE, SECURITY_HEADERS } from "./csp";

export default defineConfig(({ command, mode }) => {
  // "." is apps/web, where pnpm runs vite and where .env lives.
  const env = loadEnv(mode, ".", "VITE_");
  const supabaseUrl = env.VITE_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error("VITE_SUPABASE_URL is not set. Copy apps/web/.env.example to .env.");
  }
  // `pnpm dev` runs in localdev mode: only the local stack, never a hosted project,
  // even if a value comes through from .env. `pnpm dev:hosted` (mode "hosted")
  // reads apps/web/.env, the hosted project: real data.
  if (mode === "localdev" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(supabaseUrl.replace(/\/$/, ""))) {
    throw new Error("localdev mode: VITE_SUPABASE_URL must be the local stack (pnpm db:start writes apps/web/.env.localdev).");
  }

  // The API's address for a production build (Cloudflare Pages). Dev and
  // tests use the /api proxy instead, so it is optional there.
  const apiUrl = env.VITE_API_URL?.trim() || undefined;
  if (command === "build" && mode === "production") {
    if (!apiUrl) throw new Error("VITE_API_URL is not set. A production build needs the API's https address.");
    for (const [name, value] of [["VITE_API_URL", apiUrl], ["VITE_SUPABASE_URL", supabaseUrl]] as const) {
      // The local rehearsal (README) uses https on localhost too.
      if (!value.startsWith("https://")) throw new Error(`${name} must start with https:// in a production build.`);
    }
  }

  const securityHeaders = (cspMode: "production" | "development") => ({
    "Content-Security-Policy": buildCsp({ supabaseUrl, apiUrl, mode: cspMode }),
    ...SECURITY_HEADERS,
  });

  // Cloudflare Pages reads dist/_headers and dist/_redirects. Written from
  // the same env values as the bundle, so the CSP always names the API and
  // Supabase this build talks to.
  const pagesFiles: Plugin = {
    name: "dogear-pages-files",
    apply: "build",
    generateBundle() {
      const csp = buildCsp({ supabaseUrl, apiUrl, mode: "production" });
      this.emitFile({ type: "asset", fileName: "_headers", source: pagesHeadersFile(csp) });
      this.emitFile({ type: "asset", fileName: "_redirects", source: PAGES_REDIRECTS_FILE });
    },
  };

  return {
    plugins: [react(), pagesFiles],
    build: {
      // Never inline fonts as data: URIs. The CSP only allows fonts from 'self'.
      assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
    },
    server: {
      port: 5173,
      strictPort: true,
      headers: securityHeaders("development"),
      // In dev, the browser calls /api/... on the Vite server, and Vite forwards
      // it to the API. Same origin for the browser, so no CORS setup needed yet.
      proxy: {
        "/api": {
          target: "http://localhost:3000",
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
    // `vite preview` serves the production build with the strict policy, so we
    // can test exactly what will ship.
    preview: {
      port: 4173,
      strictPort: true,
      headers: securityHeaders("production"),
    },
    // Tests: a desktop-width window by default (src/test-setup.ts).
    test: {
      setupFiles: ["./src/test-setup.ts"],
    },
  };
});
