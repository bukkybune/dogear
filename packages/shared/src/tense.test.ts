// Date labels in the right tense for the user's own day: a date before today
// is past ("Program ended"), today and later are present ("ends today").
import { describe, expect, it } from "vitest";
import { TENSE_VERBS, tense } from "./tense";

describe("tense", () => {
  const today = "2026-12-29";

  it.each([
    ["ends", "ended"],
    ["starts", "started"],
    ["opens", "opened"],
    ["closes", "closed"],
    ["expires", "expired"],
    ["is due", "was due"],
  ] as const)("%s / %s", (present, past) => {
    expect(tense(present, "2026-12-30", today)).toBe(present);
    expect(tense(present, "2026-12-28", today)).toBe(past);
  });

  it("today counts as present", () => {
    expect(tense("ends", today, today)).toBe("ends");
    expect(tense("is due", today, today)).toBe("is due");
  });

  it("compares calendar days, across months and years", () => {
    expect(tense("ends", "2026-11-30", "2026-12-01")).toBe("ended");
    expect(tense("ends", "2027-01-01", "2026-12-31")).toBe("ends");
    expect(tense("ends", "2025-12-31", "2026-01-01")).toBe("ended");
  });

  it("covers exactly the six verbs", () => {
    expect(Object.keys(TENSE_VERBS)).toEqual(["ends", "starts", "opens", "closes", "expires", "is due"]);
  });
});
