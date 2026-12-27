// One page title per route (no job titles or company names).
import { describe, expect, it } from "vitest";
import { pageTitle } from "./page-title";

describe("pageTitle", () => {
  it.each([
    ["/", "Home · Dogear"],
    ["/tracker", "Tracker · Dogear"],
    ["/tracker/0b9f3c1e-5a2d-4c1b-9e3f-1a2b3c4d5e6f", "Tracker · Dogear"],
    ["/calendar", "Calendar · Dogear"],
    ["/analytics", "Analytics · Dogear"],
    ["/authorization", "Authorization · Dogear"],
    ["/settings", "Settings · Dogear"],
    ["/login", "Sign in · Dogear"],
    ["/signup", "Create an account · Dogear"],
    ["/forgot-password", "Forgot password · Dogear"],
    ["/reset-password", "Reset password · Dogear"],
    ["/somewhere-else", "Dogear"],
  ])("%s → %s", (path, title) => {
    expect(pageTitle(path)).toBe(title);
  });
});
