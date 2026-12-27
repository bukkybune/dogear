// Accessibility audit fixes that live in global.css.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
const rule = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[\\s,}])${escaped}\\s*(,[^{]*)?\\{([^}]*)\\}`, "m").exec(css)?.[3] ?? "";
};
const token = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)?.[1];
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe("skip link", () => {
  it("the skip link is hidden until focused, then a 44px target", () => {
    expect(rule(".skip-link")).toMatch(/position:\s*absolute/);
    expect(css).toMatch(/\.skip-link:focus(-visible)?\s*\{[^}]*min-height:\s*44px/);
  });
});

describe("contrast fixes", () => {
  it("--field-border is #928472: at least 3:1 on the card and on the page", () => {
    expect(token("field-border")).toBe("#928472");
    expect(ratio("#928472", token("card")!)).toBeGreaterThanOrEqual(3);
    expect(ratio("#928472", token("page")!)).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ["input", "border"],
    [".touch-chip", "border"],
    [".choice-chip", "border"],
    [".view-toggle", "border"],
    [".chart-switch", "border"],
    [".switch", "border"],
  ])("%s uses --field-border", (selector) => {
    expect(rule(selector)).toMatch(/border[^;]*var\(--field-border\)/);
  });

  it("the Get started open circle uses --field-border", () => {
    expect(rule(".setup-mark")).toMatch(/stroke:\s*var\(--field-border\)/);
  });

  it("placeholders use the muted text color", () => {
    expect(rule("::placeholder")).toMatch(/color:\s*var\(--text-muted\)/);
  });

  it("Home's 'time passed' fill is at least 3:1 on the bar track", () => {
    expect(ratio(token("home-passed")!, token("bar-track")!)).toBeGreaterThanOrEqual(3);
  });
});
