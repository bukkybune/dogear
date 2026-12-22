// The Agenda separates rows and groups with space only (updated mockup
// "Calendar · agenda view"): no dashed or dotted line in any agenda rule.
// The Month view's day panel keeps its dashed dividers.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
// Every rule whose selector mentions an agenda class, as "selector { body }".
const agendaRules = [...css.matchAll(/([^{}]*\.cal-agenda[^{}]*)\{([^}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));

describe("agenda: space, not lines", () => {
  it("has agenda rules, and none of them draws a dashed or dotted line", () => {
    expect(agendaRules.length).toBeGreaterThan(3);
    for (const { selector, body } of agendaRules) expect(body, selector).not.toMatch(/dashed|dotted/);
  });
  it("the empty rows ('Nothing today.') have no line either; the day panel keeps its dividers", () => {
    expect(css).not.toMatch(/\.cal-empty\s*\{[^}]*(dashed|dotted)/);
    expect(css).toMatch(/\.cal-panel-list > li\s*\{[^}]*dashed/);
  });
});
