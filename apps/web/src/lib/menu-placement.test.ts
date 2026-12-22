// Filter menus open under their button and stay fully inside the screen
// (the Source menu used to run 80px off the right edge on a phone).
import { describe, expect, it } from "vitest";
import { menuAlign, MENU_EDGE } from "./menu-placement";

const trigger = (left: number, width: number) => ({ left, right: left + width });

describe("menuAlign", () => {
  it("opens from the button's left edge when the panel fits", () => {
    expect(menuAlign(trigger(20, 90), 180, 768)).toBe("start");
  });

  it("flips to the button's right edge when it would run off the right (the old Source bug: 290→470 at 390)", () => {
    expect(menuAlign(trigger(290, 88), 180, 390)).toBe("end");
    // Exactly at the edge (keeping the 8px margin) still fits.
    expect(menuAlign(trigger(390 - MENU_EDGE - 180, 88), 180, 390)).toBe("start");
  });

  it("when neither side fits, keeps it on screen from the left margin", () => {
    // A panel wider than the space either side of a mid-screen button.
    expect(menuAlign(trigger(150, 60), 300, 360)).toBe("fill");
  });
});
