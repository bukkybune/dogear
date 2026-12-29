// The landing page's previews: board moves (with wrapping), counts and
// announcements, and the Done / Added toggles. Sample data only.
import { describe, expect, it } from "vitest";
import {
  columnCounts,
  columnOf,
  FUNNEL,
  funnelReadout,
  INITIAL_BOARD,
  moveAnnouncement,
  moveCard,
  moveToNext,
  nextColumn,
  OPT_SAMPLE,
  toggle,
} from "./landing";

describe("the sample board", () => {
  it("starts with the mockup's cards and counts", () => {
    expect(INITIAL_BOARD).toEqual({ applied: ["analyst", "intern"], interview: ["engineer"], offer: ["data"] });
    expect(columnCounts(INITIAL_BOARD)).toEqual({ applied: 2, interview: 1, offer: 1 });
  });

  it("the next column wraps from Offer back to Applied", () => {
    expect(nextColumn("applied")).toBe("interview");
    expect(nextColumn("interview")).toBe("offer");
    expect(nextColumn("offer")).toBe("applied");
  });

  it("moveToNext moves one card and keeps the others; counts follow", () => {
    const b = moveToNext(INITIAL_BOARD, "analyst");
    expect(b).toEqual({ applied: ["intern"], interview: ["engineer", "analyst"], offer: ["data"] });
    expect(columnCounts(b)).toEqual({ applied: 1, interview: 2, offer: 1 });
    expect(columnOf(moveToNext(INITIAL_BOARD, "data"), "data")).toBe("applied");
    expect(INITIAL_BOARD.applied).toEqual(["analyst", "intern"]); // not mutated
  });

  it("moveCard to a column (a drop); the same column or an unknown card changes nothing", () => {
    expect(moveCard(INITIAL_BOARD, "intern", "offer").offer).toEqual(["data", "intern"]);
    expect(moveCard(INITIAL_BOARD, "intern", "applied")).toBe(INITIAL_BOARD);
    expect(moveCard(INITIAL_BOARD, "nope", "offer")).toBe(INITIAL_BOARD);
    expect(moveToNext(INITIAL_BOARD, "nope")).toBe(INITIAL_BOARD);
  });

  it("announces the move with the new count", () => {
    expect(moveAnnouncement(moveToNext(INITIAL_BOARD, "analyst"), "analyst")).toBe("Product Analyst moved to Interview. Interview has 2 cards.");
    expect(moveAnnouncement(moveToNext(INITIAL_BOARD, "engineer"), "engineer")).toBe("Software Engineer moved to Offer. Offer has 2 cards.");
    expect(moveAnnouncement(moveToNext(INITIAL_BOARD, "data"), "data")).toBe("Data Engineer moved to Applied. Applied has 3 cards.");
  });
});

describe("the other previews", () => {
  it("the work authorization switch has two sample states", () => {
    expect(OPT_SAMPLE.between).toEqual({ label: "Unemployment days used", value: "34 of 90" });
    expect(OPT_SAMPLE.working).toEqual({ label: "Permit ends Jun 14, 2027", value: "167 days left" });
  });

  it("toggle turns one id on and off without touching the others", () => {
    const on = toggle(new Set(["a"]), "b");
    expect([...on].sort()).toEqual(["a", "b"]);
    expect([...toggle(on, "a")]).toEqual(["b"]);
  });

  it("the analytics readout", () => {
    expect(FUNNEL.map((b) => funnelReadout(b.label, b.count))).toEqual([
      "Applied: 24 applications",
      "Screen: 11 applications",
      "Interview: 6 applications",
      "Offer: 2 applications",
    ]);
    expect(funnelReadout("Offer", 1)).toBe("Offer: 1 application");
  });
});
