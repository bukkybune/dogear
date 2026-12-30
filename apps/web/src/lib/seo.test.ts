// @vitest-environment happy-dom
// Search engines and link previews (seo.ts): the public pages' heads,
// robots.txt, sitemap.xml and the noindex headers written at build time.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pagesHeadersFile } from "../../csp";
import { APP_ROUTES, NOINDEX_ROUTES, pageHtml, PUBLIC_PAGES, publicPage, robotsTxt, SEO_PLACEHOLDER, seoHead, sitemapXml } from "../../seo";

// Vitest runs in apps/web.
const WEB = process.cwd();
const INDEX_HTML = readFileSync(join(WEB, "index.html"), "utf8");
const built = INDEX_HTML.replace(SEO_PLACEHOLDER, seoHead(publicPage("/")));

describe("public pages: titles and descriptions", () => {
  it("each page has its own title and description, with no 'free' claim and never 'deadline'", () => {
    expect(new Set(PUBLIC_PAGES.map((p) => p.title)).size).toBe(PUBLIC_PAGES.length);
    expect(new Set(PUBLIC_PAGES.map((p) => p.description)).size).toBe(PUBLIC_PAGES.length);
    for (const page of PUBLIC_PAGES) {
      for (const text of [page.title, page.description]) {
        expect(text).not.toMatch(/\bfree\b|deadline|!/i);
      }
      expect(page.description.length).toBeGreaterThan(50);
      expect(page.description.length).toBeLessThanOrEqual(160);
    }
  });

  it("index.html has the placeholder and no title or description of its own", () => {
    expect(INDEX_HTML).toContain(SEO_PLACEHOLDER);
    expect(INDEX_HTML).not.toMatch(/<title>|name="description"/);
  });

  it.each(PUBLIC_PAGES.map((p) => [p.path, p] as const))("%s: title, description, canonical, Open Graph and Twitter tags", (path, page) => {
    const html = pageHtml(built, page);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const url = path === "/" ? "https://dogearapp.app/" : `https://dogearapp.app${path}`;
    const content = (selector: string) => doc.head.querySelector(selector)?.getAttribute("content");
    expect(doc.title).toBe(page.title);
    expect(doc.head.querySelectorAll("title")).toHaveLength(1);
    expect(doc.head.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(content('meta[name="description"]')).toBe(page.description);
    expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(url);
    expect(content('meta[property="og:title"]')).toBe(page.title);
    expect(content('meta[property="og:description"]')).toBe(page.description);
    expect(content('meta[property="og:url"]')).toBe(url);
    expect(content('meta[property="og:image"]')).toBe("https://dogearapp.app/og-image.png");
    expect(content('meta[name="twitter:card"]')).toBe("summary_large_image");
    expect(content('meta[name="twitter:image"]')).toBe("https://dogearapp.app/og-image.png");
    // Strict CSP: no inline scripts or styles, only the app's own module.
    expect([...doc.querySelectorAll("script")].every((s) => s.getAttribute("src"))).toBe(true);
    expect(doc.querySelectorAll("style, [style]")).toHaveLength(0);
    // Public pages are indexable.
    expect(doc.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("public pages are served from their own files (Pages serves privacy.html at /privacy)", () => {
    expect(PUBLIC_PAGES.map((p) => [p.path, p.file])).toEqual([
      ["/", "index.html"],
      ["/privacy", "privacy.html"],
      ["/accessibility", "accessibility.html"],
    ]);
  });

  it("the preview image is a 1200 x 630 PNG in public/", () => {
    const png = readFileSync(join(WEB, "public", "og-image.png"));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});

describe("robots.txt and sitemap.xml", () => {
  it("robots.txt allows the public pages, disallows the signed-in app and names the sitemap", () => {
    const robots = robotsTxt();
    expect(robots).toContain("User-agent: *\nAllow: /\n");
    for (const route of APP_ROUTES) expect(robots).toContain(`Disallow: ${route}\n`);
    for (const page of PUBLIC_PAGES.filter((p) => p.path !== "/")) expect(robots).not.toContain(`Disallow: ${page.path}`);
    expect(robots).toContain("Sitemap: https://dogearapp.app/sitemap.xml");
  });

  it("sitemap.xml lists only the public pages", () => {
    const locs = [...sitemapXml().matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(["https://dogearapp.app/", "https://dogearapp.app/privacy", "https://dogearapp.app/accessibility"]);
  });
});

describe("_headers: signed-in and account routes are never indexed", () => {
  const headers = pagesHeadersFile("default-src 'self'");
  const rules = (path: string) => {
    const lines = headers.split("\n");
    const at = lines.indexOf(path);
    if (at < 0) return [];
    const out: string[] = [];
    for (let i = at + 1; i < lines.length && lines[i]!.startsWith("  "); i++) out.push(lines[i]!.trim());
    return out;
  };

  it.each([...APP_ROUTES, ...NOINDEX_ROUTES])("%s and its sub-paths: X-Robots-Tag noindex", (route) => {
    expect(rules(route)).toContain("X-Robots-Tag: noindex, nofollow");
    expect(rules(`${route}/*`)).toContain("X-Robots-Tag: noindex, nofollow");
  });

  it("public pages and the site-wide rule have no X-Robots-Tag", () => {
    for (const path of ["/*", "/privacy", "/accessibility", "/"]) expect(rules(path).join("\n")).not.toContain("X-Robots-Tag");
  });
});
