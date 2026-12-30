/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { buildCsp } from "./csp";

export default defineConfig(({ mode }) => {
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

  const securityHeaders = (cspMode: "production" | "development") => ({
    "Content-Security-Policy": buildCsp({ supabaseUrl, mode: cspMode }),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });

  return {
    plugins: [react()],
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
