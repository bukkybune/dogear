// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { dismissNudge, isNudgeDismissed } from "./outreach";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("Not now on the thank-you nudge, remembered per job", () => {
  it("is remembered for that job only", () => {
    expect(isNudgeDismissed("job1", "thank_you")).toBe(false);
    dismissNudge("job1", "thank_you");
    expect(isNudgeDismissed("job1", "thank_you")).toBe(true);
    expect(isNudgeDismissed("job2", "thank_you")).toBe(false);
  });

  it("never throws when storage is unavailable or broken", () => {
    const get = vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      expect(() => dismissNudge("job1", "thank_you")).not.toThrow();
      expect(isNudgeDismissed("job1", "thank_you")).toBe(false);
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });

  it("ignores a stored value that is not valid JSON", () => {
    localStorage.setItem("dogear.outreach.nudges", "{not json");
    expect(isNudgeDismissed("job1", "thank_you")).toBe(false);
    dismissNudge("job1", "thank_you");
    expect(isNudgeDismissed("job1", "thank_you")).toBe(true);
  });
});
