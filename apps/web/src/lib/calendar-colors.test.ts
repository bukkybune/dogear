// Every calendar color pair (text on background) must read at 4.5:1 or
// better (WCAG AA). Reads the values from global.css, so a palette change
// that breaks contrast fails here.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CALENDAR_COLORS } from "@dogear/shared";

const css = readFileSync(`${process.cwd()}/src/styles/global.css`, "utf8");
const token = (name: string) => {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!match) throw new Error(`--${name} not found`);
  return match[1]!;
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

describe("calendar colors", () => {
  it("each of the 8 colors has a class and its text reads at 4.5:1 or better", () => {
    for (const key of CALENDAR_COLORS) {
      expect(css).toContain(`.cal-c-${key} {`);
      const ratio = contrast(token(`cal-${key}-fg`), token(`cal-${key}-bg`));
      expect(ratio, `${key}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("the Overdue tag, the Today badge and muted dates on a shaded past day also pass", () => {
    expect(contrast(token("cal-overdue-fg"), token("cal-overdue-bg"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token("text-muted"), token("cal-past-bg"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token("text"), token("cal-today-bg"))).toBeGreaterThanOrEqual(4.5);
    // Agenda tiles, at rest and on hover: titles, muted dates and details.
    for (const bg of ["cal-tile-bg", "cal-tile-hover"]) {
      expect(contrast(token("text"), token(bg)), bg).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token("text-muted"), token(bg)), bg).toBeGreaterThanOrEqual(4.5);
    }
  });
});
