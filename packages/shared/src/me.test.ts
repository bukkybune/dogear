// PATCH /me: the Authorization switch and "Your name" (templates sign off with it).
import { describe, expect, it } from "vitest";
import { MY_NAME_MAX, updateMeSchema } from "./index";

describe("updateMeSchema", () => {
  it("takes the Authorization switch, a name, or both", () => {
    expect(updateMeSchema.parse({ authorizationEnabled: false })).toEqual({ authorizationEnabled: false });
    expect(updateMeSchema.parse({ name: "  Sam Rivera " })).toEqual({ name: "Sam Rivera" });
    expect(updateMeSchema.parse({ name: null })).toEqual({ name: null });
  });

  it(`a name is 1 to ${MY_NAME_MAX} characters; blank, too long, empty bodies and extra fields are refused`, () => {
    expect(MY_NAME_MAX).toBe(80);
    expect(updateMeSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(updateMeSchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(updateMeSchema.safeParse({ name: "x".repeat(80) }).success).toBe(true);
    expect(updateMeSchema.safeParse({}).success).toBe(false);
    expect(updateMeSchema.safeParse({ name: "B", userId: "x" }).success).toBe(false);
  });
});
