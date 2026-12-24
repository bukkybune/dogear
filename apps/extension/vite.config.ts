/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { buildManifest } from "./src/manifest.ts";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "VITE_");
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set. Copy apps/extension/.env.example to .env.`);
    return value;
  };

  // manifest.json is written at build time so its host permissions and CSP
  // name exactly the API and Supabase addresses in .env, and nothing else.
  const manifest = (): Plugin => ({
    name: "dogear-manifest",
    apply: "build",
    generateBundle() {
      const json = buildManifest({ apiUrl: required("VITE_API_URL"), supabaseUrl: required("VITE_SUPABASE_URL") });
      this.emitFile({ type: "asset", fileName: "manifest.json", source: `${JSON.stringify(json, null, 2)}\n` });
    },
  });

  return {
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
