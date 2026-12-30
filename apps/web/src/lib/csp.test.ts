// The production CSP and the Cloudflare Pages files written at build time.
import { describe, expect, it } from "vitest";
import { buildCsp, pagesHeadersFile, PAGES_REDIRECTS_FILE } from "../../csp";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `))?.split(" ").slice(1);

describe("buildCsp", () => {
  it("production: connect-src is exactly self, the API origin and the Supabase origin; no inline anything", () => {
    const csp = buildCsp({ supabaseUrl: "https://abc.supabase.co/", apiUrl: "https://dogear-api.onrender.com/", mode: "production" });
    expect(directive(csp, "connect-src")).toEqual(["'self'", "https://dogear-api.onrender.com", "https://abc.supabase.co"]);
    expect(directive(csp, "script-src")).toEqual(["'self'"]);
    expect(directive(csp, "style-src")).toEqual(["'self'"]);
    expect(directive(csp, "font-src")).toEqual(["'self'"]);
    expect(directive(csp, "default-src")).toEqual(["'none'"]);
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(csp).not.toMatch(/unsafe|\*|ws:/);
  });

  it("without an API address (dev proxy) connect-src stays self and Supabase", () => {
    expect(directive(buildCsp({ supabaseUrl: "http://127.0.0.1:54321", mode: "production" }), "connect-src")).toEqual(["'self'", "http://127.0.0.1:54321"]);
  });

  it("keeps only the origin of the API address (no path)", () => {
    expect(directive(buildCsp({ supabaseUrl: "https://abc.supabase.co", apiUrl: "https://api.example.com/v1/", mode: "production" }), "connect-src")).toContain("https://api.example.com");
  });
});

describe("Cloudflare Pages files", () => {
  it("_headers sends the CSP and the security headers on every path, and caches /assets for a year", () => {
    const file = pagesHeadersFile("default-src 'none'");
    expect(file.startsWith("/*\n  Content-Security-Policy: default-src 'none'\n")).toBe(true);
    for (const h of ["X-Content-Type-Options: nosniff", "Referrer-Policy: strict-origin-when-cross-origin", "X-Frame-Options: DENY", "Strict-Transport-Security: max-age=31536000", "Permissions-Policy: camera=()"]) expect(file).toContain(h);
    expect(file).toContain("/assets/*\n  Cache-Control: public, max-age=31536000, immutable");
    for (const line of file.split("\n")) expect(line.length).toBeLessThan(2000);
  });

  it("_redirects has no catch-all rule (it would rewrite /assets too)", () => {
    const rules = PAGES_REDIRECTS_FILE.split("\n").filter((l) => l.trim() && !l.startsWith("#"));
    expect(rules).toEqual([]);
  });
});
