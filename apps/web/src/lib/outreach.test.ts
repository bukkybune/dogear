import { describe, expect, it } from "vitest";
import { peopleCountLabel, removePersonPrompt } from "./outreach";

describe("peopleCountLabel", () => {
  it("counts people in plain words", () => {
    expect(peopleCountLabel(0)).toBe("0 people");
    expect(peopleCountLabel(1)).toBe("1 person");
    expect(peopleCountLabel(12)).toBe("12 people");
  });
});

describe("removePersonPrompt", () => {
  it("says plainly that someone on no other job is deleted with their history", () => {
    expect(removePersonPrompt("Dana Whitfield", 1)).toBe(
      "Remove Dana Whitfield from this job? Dana Whitfield is not on any other job, so Dana Whitfield and their history will be deleted.",
    );
  });

  it("says they stay when another job uses them", () => {
    expect(removePersonPrompt("Dana Whitfield", 2)).toBe("Remove Dana Whitfield from this job? Dana Whitfield stays on your other job.");
    expect(removePersonPrompt("Dana Whitfield", 3)).toBe("Remove Dana Whitfield from this job? Dana Whitfield stays on your 2 other jobs.");
  });
});
