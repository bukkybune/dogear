// @vitest-environment happy-dom
// Where the card goes (mockup "Calendar · agenda rows open a card beside the
// row"): beside the agenda panel with a clear gap, level with the row.
import { afterEach, describe, expect, it, vi } from "vitest";
import { AGENDA_GAP, place } from "./ItemCard";

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
function el(r: DOMRect, size?: { w: number; h: number }) {
  const e = document.createElement("div");
  e.getBoundingClientRect = () => r;
  if (size) {
    Object.defineProperty(e, "offsetWidth", { value: size.w });
    Object.defineProperty(e, "offsetHeight", { value: size.h });
  }
  return e;
}

afterEach(() => vi.restoreAllMocks());

describe("card placement", () => {
  it("an agenda row: the card starts a clear gap past the agenda panel's right edge, not the row's", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1440);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    const card = el(rect(0, 0, 0, 0), { w: 356, h: 300 });
    const row = el(rect(293, 424, 666, 52)); // the tile
    const panel = el(rect(260, 87, 720, 800)); // the agenda card, right edge 980
    expect(place(card, row, panel)).toBe("right");
    expect(card.style.left).toBe(`${980 + AGENDA_GAP}px`);
    expect(AGENDA_GAP).toBeGreaterThanOrEqual(24);
    // Level with the row; the notch points at the row's middle.
    expect(parseInt(card.style.top)).toBeLessThanOrEqual(424);
    expect(parseInt(card.style.top) + parseInt(card.style.getPropertyValue("--cal-notch"))).toBe(424 + 26);
  });

  it("a month chip (no panel): beside the chip itself", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1440);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    const card = el(rect(0, 0, 0, 0), { w: 356, h: 300 });
    const chip = el(rect(734, 601, 94, 23));
    expect(place(card, chip)).toBe("right");
    expect(card.style.left).toBe(`${828 + 14}px`);
  });
});
