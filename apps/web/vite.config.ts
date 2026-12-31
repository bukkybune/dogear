/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { buildCsp, pagesHeadersFile, PAGES_REDIRECTS_FILE, SECURITY_HEADERS } from "./csp";
import { pageHtml, PUBLIC_PAGES, publicPage, robotsTxt, SEO_PLACEHOLDER, seoHead, sitemapXml } from "./seo";

export default defineConfig(({ command, mode }) => {
  // "." is apps/web, where pnpm runs vite and where .env lives.
  const env = loadEnv(mode, ".", "VITE_");
  const supabaseUrl = env.VITE_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error("VITE_SUPABASE_URL is not set. Copy apps/web/.env.example to .env.");
  }
  // `pnpm dev` and the tests run in localdev mode: only the local stack and the
  // local API, never production, even if a value comes through from an old
  // apps/web/.env (Vite reads it in every mode).
  if (mode === "localdev" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(supabaseUrl.replace(/\/$/, ""))) {
    throw new Error("localdev mode: VITE_SUPABASE_URL must be the local stack (pnpm db:start writes apps/web/.env.localdev).");
  }
  if (mode === "localdev" && env.VITE_API_URL?.trim()) {
    throw new Error("localdev mode: VITE_API_URL must not be set (pnpm dev calls the local API through /api). Remove it from apps/web/.env.");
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

  // Search engines and link previews (seo.ts): the landing page's head in
  // index.html, then at build one HTML file per other public page with its
  // own head (Pages serves privacy.html at /privacy), robots.txt and
  // sitemap.xml. The page body is the same app either way.
  const seoFiles: Plugin = {
    name: "dogear-seo-files",
    enforce: "post",
    transformIndexHtml(html) {
      if (!html.includes(SEO_PLACEHOLDER)) throw new Error("index.html is missing <!--seo-head-->.");
      return html.replace(SEO_PLACEHOLDER, seoHead(publicPage("/")));
    },
    generateBundle(_options, bundle) {
      if (command !== "build") return;
      const index = bundle["index.html"];
      if (!index || index.type !== "asset") throw new Error("The build has no index.html to copy for the public pages.");
      const html = String(index.source);
      for (const page of PUBLIC_PAGES) {
        if (page.file !== "index.html") this.emitFile({ type: "asset", fileName: page.file, source: pageHtml(html, page) });
      }
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robotsTxt() });
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapXml() });
    },
  };

  return {
    plugins: [react(), pagesFiles, seoFiles],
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
