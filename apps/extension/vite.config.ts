/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { buildManifest } from "./src/manifest.ts";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig(({ mode }) => {
  // store mode (pnpm build:store, scripts/build-store.mjs): the values come
  // only from the command line; .env files are read from an empty folder the
  // script creates, so the existing ones are never read.
  const envDir = mode === "store" ? process.env.DOGEAR_STORE_ENV_DIR : ".";
  if (!envDir) throw new Error("store mode runs only through pnpm build:store.");
  const env = loadEnv(mode, envDir, "VITE_");
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set. Copy apps/extension/.env.example to .env.`);
    return value;
  };
  // localdev mode (pnpm dev, build:local): only the local stack and API.
  if (mode === "localdev") {
    const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/;
    for (const name of ["VITE_SUPABASE_URL", "VITE_API_URL"]) {
      if (!local.test(required(name))) throw new Error(`localdev mode: ${name} must be on this machine (pnpm db:start writes apps/extension/.env.localdev).`);
    }
  }

  // manifest.json is written at build time so its host permissions and CSP
  // name exactly the API and Supabase addresses in .env, and nothing else.
  const manifest = (): Plugin => ({
    name: "dogear-manifest",
    apply: "build",
    generateBundle() {
      const json = buildManifest({ apiUrl: required("VITE_API_URL"), supabaseUrl: required("VITE_SUPABASE_URL"), version });
      this.emitFile({ type: "asset", fileName: "manifest.json", source: `${JSON.stringify(json, null, 2)}\n` });
    },
  });

  return {
    envDir,
    plugins: [react(), manifest()],
    build: {
      outDir: "dist",
      emptyOutDir: true,
      // Never inline fonts or icons as data: URIs; the CSP allows 'self' only.
      assetsInlineLimit: 0,
      // No preload helper script: the popup is one small module.
      modulePreload: { polyfill: false },
      rollupOptions: { input: "popup.html" },
      // One bundle (React, supabase-js, zod), read from disk, never downloaded.
      chunkSizeWarningLimit: 700,
    },
  };
});
