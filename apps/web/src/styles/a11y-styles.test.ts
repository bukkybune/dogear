// Accessibility audit fixes that live in global.css.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
const rule = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[\\s,}])${escaped}\\s*(,[^{]*)?\\{([^}]*)\\}`, "m").exec(css)?.[3] ?? "";
};

describe("skip link", () => {
  it("the skip link is hidden until focused, then a 44px target", () => {
    expect(rule(".skip-link")).toMatch(/position:\s*absolute/);
    expect(css).toMatch(/\.skip-link:focus(-visible)?\s*\{[^}]*min-height:\s*44px/);
  });
});
