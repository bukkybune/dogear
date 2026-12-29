// Fix round 1 (Find people): the company's LinkedIn page on a job, and the
// user's school in Settings. Both optional; strict bodies; never a user id.
import { describe, expect, it } from "vitest";
import { createApplicationSchema, SCHOOL_MAX, updateApplicationSchema, updateMeSchema } from "./index";

const base = { company: "Acme", roleTitle: "Analyst" };

describe("linkedinCompanyUrl on a job", () => {
  it("is optional, and stored as the normalized company page", () => {
    expect(createApplicationSchema.parse(base).linkedinCompanyUrl).toBeUndefined();
    expect(createApplicationSchema.parse({ ...base, linkedinCompanyUrl: "https://linkedin.com/company/acme/jobs/" }).linkedinCompanyUrl).toBe(
      "https://www.linkedin.com/company/acme/",
    );
    expect(updateApplicationSchema.parse({ linkedinCompanyUrl: "https://uk.linkedin.com/company/acme" }).linkedinCompanyUrl).toBe(
      "https://www.linkedin.com/company/acme/",
    );
  });

  it("null and blank clear it", () => {
    expect(updateApplicationSchema.parse({ linkedinCompanyUrl: null }).linkedinCompanyUrl).toBeNull();
    expect(updateApplicationSchema.parse({ linkedinCompanyUrl: "   " }).linkedinCompanyUrl).toBeNull();
  });

  it("anything but a linkedin.com/company/... address is refused with a plain message", () => {
    for (const bad of ["https://www.linkedin.com/in/someone/", "https://acme.com/company/acme", "javascript:alert(1)", "acme"]) {
      const result = updateApplicationSchema.safeParse({ linkedinCompanyUrl: bad });
      expect(result.success).toBe(false);
      expect(result.error!.issues[0]!.message).toBe("Use the company's LinkedIn page, like https://www.linkedin.com/company/acme.");
    }
  });
});

describe("school in Settings", () => {
  it("is trimmed, up to 100 characters; null or blank clears it", () => {
    expect(SCHOOL_MAX).toBe(100);
    expect(updateMeSchema.parse({ school: "  State University  " }).school).toBe("State University");
    expect(updateMeSchema.parse({ school: null }).school).toBeNull();
    expect(updateMeSchema.parse({ school: "   " }).school).toBeNull();
    expect(updateMeSchema.safeParse({ school: "S".repeat(101) }).success).toBe(false);
    expect(updateMeSchema.safeParse({ school: "S".repeat(100) }).success).toBe(true);
  });

  it("the body stays strict", () => {
    expect(updateMeSchema.safeParse({ school: "State", userId: "x" }).success).toBe(false);
  });
});
