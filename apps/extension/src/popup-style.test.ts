import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// The popup's motion rules, read from the stylesheet.
const css = readFileSync(new URL("./popup.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// Removes @keyframes blocks (their own braces nest).
function withoutKeyframes(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf("@keyframes", i);
    if (at < 0) return out + text.slice(i);
    out += text.slice(i, at);
    let depth = 0;
    let j = text.indexOf("{", at);
    for (; j < text.length; j++) {
      if (text[j] === "{") depth++;
      if (text[j] === "}" && --depth === 0) break;
    }
    i = j + 1;
  }
  return out;
}

// Innermost rules: [selector, declarations].
const rules = [...withoutKeyframes(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!] as const);

describe("popup motion", () => {
  it("nothing is tilted at rest: rotation only on hover, keyboard focus, press, or a one-time animation", () => {
    const rotating = rules.filter(([, body]) => /rotate\(|transform:(?!\s*none)/.test(body));
    expect(rotating.length).toBeGreaterThan(0);
    for (const [selector] of rotating) {
      for (const part of selector.split(",")) {
        expect(part, part).toMatch(/:hover|:focus-visible|:active/);
      }
    }
  });

  it("the Saved sticker settles once, by animation, to about -4 degrees", () => {
    expect(css).toMatch(/@keyframes sticker-settle\s*\{[\s\S]*rotate\(-4deg\)/);
    const sticker = rules.find(([selector]) => selector === ".sticker")?.[1] ?? "";
    expect(sticker).toMatch(/animation:\s*sticker-settle[^;]*forwards/);
  });

  it("with prefers-reduced-motion nothing moves or turns", () => {
    const block = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(block).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{/);
    expect(block).toMatch(/transform:\s*none !important/);
    expect(block).toMatch(/animation:\s*none !important/);
    expect(block).toMatch(/transition:\s*none !important/);
  });

  it("tap targets: fields 46px, primary 52px, chips and other buttons 44px", () => {
    const decl = (selector: string) => rules.filter(([s]) => s.split(",").map((p) => p.trim()).includes(selector)).map(([, b]) => b).join(";");
    expect(decl("input")).toMatch(/min-height:\s*46px/);
    expect(decl(".button-primary")).toMatch(/min-height:\s*52px/);
    expect(decl(".button-primary")).toMatch(/border-bottom:\s*4px solid/);
    expect(decl(".button-secondary")).toMatch(/min-height:\s*44px/);
    expect(decl(".chip")).toMatch(/min-height:\s*44px/);
    expect(decl(".link-button")).toMatch(/min-height:\s*44px/);
  });

  it("one surface edge to edge: the cream fills the popup, no rounded outer card", () => {
    const decl = (selector: string) => rules.filter(([s]) => s === selector).map(([, b]) => b).join(";");
    expect(decl("body")).toMatch(/background:\s*var\(--surface\)/);
    expect(decl("body")).toMatch(/padding:\s*0/);
    expect(decl(".popup")).toMatch(/padding:\s*16px/);
    expect(decl(".popup")).not.toMatch(/border-radius|background/);
  });

  it("the account bubble floats over the form; status chips are 44px, the chosen one with a 3px underside", () => {
    const decl = (selector: string) => rules.filter(([s]) => s.split(",").map((p) => p.trim()).includes(selector)).map(([, b]) => b).join(";");
    expect(decl(".popup")).toMatch(/position:\s*relative/);
    expect(decl(".account-menu")).toMatch(/position:\s*absolute/);
    expect(decl(".account-signout")).toMatch(/min-height:\s*44px/);
    expect(decl(".chip")).toMatch(/min-height:\s*44px/);
    expect(decl(".chip-checked")).toMatch(/border-bottom:\s*3px solid/);
    // The native radio is hidden from sight only, never from the keyboard.
    expect(decl(".chip-input")).not.toMatch(/display:\s*none|visibility:\s*hidden|pointer-events/);
    expect(decl(".chip-input")).toMatch(/position:\s*absolute/);
    expect(decl(".tile")).toMatch(/width:\s*36px/);
    expect(decl(".tile")).toMatch(/border-bottom:\s*3px solid/);
  });
});
