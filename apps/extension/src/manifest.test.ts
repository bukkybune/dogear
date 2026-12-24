import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildManifest } from "./manifest";

const manifest = buildManifest({
  apiUrl: "http://127.0.0.1:3000",
  supabaseUrl: "https://abcd.supabase.co",
});

describe("manifest", () => {
  it("is Manifest V3", () => {
    expect(manifest.manifest_version).toBe(3);
  });

  it("asks for exactly activeTab, scripting and storage", () => {
    expect(manifest.permissions).toEqual(["activeTab", "scripting", "storage"]);
  });

  it("reaches only the Dogear API and Supabase, never every website", () => {
    expect(manifest.host_permissions).toEqual(["http://127.0.0.1:3000/*", "https://abcd.supabase.co/*"]);
    const text = JSON.stringify(manifest);
    expect(text).not.toMatch(/<all_urls>|\*:\/\/\*|https?:\/\/\*\//);
    expect(manifest).not.toHaveProperty("content_scripts");
    expect(manifest).not.toHaveProperty("background");
  });

  it("has a strict CSP: scripts and styles from the extension only", () => {
    const csp = manifest.content_security_policy.extension_pages;
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src http://127.0.0.1:3000 https://abcd.supabase.co");
    expect(csp).not.toMatch(/unsafe/);
  });

  it("points at the four icon files", () => {
    expect(Object.values(manifest.icons)).toEqual([
      "icons/icon-16.png",
      "icons/icon-32.png",
      "icons/icon-48.png",
      "icons/icon-128.png",
    ]);
    for (const file of Object.values(manifest.icons)) {
      expect(readFileSync(new URL(`../public/${file}`, import.meta.url)).subarray(1, 4).toString()).toBe("PNG");
    }
  });
});
