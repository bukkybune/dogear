// Outreach (people contacted about a job): the shared lists, limits and
// request schemas. Names and links here are made up.
import { describe, expect, it } from "vitest";
import {
  createPersonSchema,
  MAX_PEOPLE_PER_APPLICATION,
  MAX_PEOPLE_PER_USER,
  MAX_TOUCHES_PER_PERSON,
  OUTREACH_STATUSES,
  PERSON_NAME_MAX,
  PERSON_NOTE_MAX,
  PERSON_ROLE_MAX,
  personParamsSchema,
  personIdParamsSchema,
  PROFILE_URL_MAX,
  TOUCH_KINDS,
  updatePersonSchema,
} from "./index";

const issues = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : result.error!.issues.map((i) => i.path.join("."));

describe("outreach lists and limits", () => {
  it("has the four statuses and four kinds of touch, in display order", () => {
    expect(OUTREACH_STATUSES).toEqual(["to_contact", "messaged", "replied", "no_reply"]);
    expect(TOUCH_KINDS).toEqual(["connection_request", "message", "email", "call"]);
  });

  it("uses the approved caps", () => {
    expect([MAX_PEOPLE_PER_APPLICATION, MAX_PEOPLE_PER_USER, MAX_TOUCHES_PER_PERSON]).toEqual([50, 500, 50]);
  });
});

describe("createPersonSchema", () => {
  it("needs only a name; the status starts at To contact", () => {
    expect(createPersonSchema.parse({ name: "  Dana Whitfield  " })).toEqual({ name: "Dana Whitfield", status: "to_contact" });
  });

  it("takes a role, an https profile link, a note and a status", () => {
    const input = {
      name: "Dana Whitfield",
      role: "Technical recruiter",
      profileUrl: "https://www.linkedin.com/in/dana-example",
      note: "Met at the career fair.",
      status: "messaged",
    };
    expect(createPersonSchema.parse(input)).toEqual(input);
  });

  it.each(["http://www.linkedin.com/in/dana", "javascript:alert(1)", "ftp://example.com/x", "linkedin.com/in/dana", "not a link"])(
    "refuses a profile link that is not https: %s",
    (profileUrl) => {
      expect(issues(createPersonSchema.safeParse({ name: "Dana", profileUrl }))).toEqual(["profileUrl"]);
    },
  );

  it("refuses a missing or blank name and fields over their limits", () => {
    expect(issues(createPersonSchema.safeParse({}))).toEqual(["name"]);
    expect(issues(createPersonSchema.safeParse({ name: "   " }))).toEqual(["name"]);
    expect(issues(createPersonSchema.safeParse({ name: "x".repeat(PERSON_NAME_MAX + 1) }))).toEqual(["name"]);
    expect(issues(createPersonSchema.safeParse({ name: "Dana", role: "x".repeat(PERSON_ROLE_MAX + 1) }))).toEqual(["role"]);
    expect(issues(createPersonSchema.safeParse({ name: "Dana", note: "x".repeat(PERSON_NOTE_MAX + 1) }))).toEqual(["note"]);
    const longUrl = `https://example.com/${"a".repeat(PROFILE_URL_MAX)}`;
    expect(issues(createPersonSchema.safeParse({ name: "Dana", profileUrl: longUrl }))).toEqual(["profileUrl"]);
  });

  it("keeps the data minimal: no email, phone, user id or other extra field", () => {
    for (const extra of ["email", "phone", "userId", "applicationId"]) {
      expect(createPersonSchema.safeParse({ name: "Dana", [extra]: "x" }).success).toBe(false);
    }
  });

  it("refuses an unknown status", () => {
    expect(issues(createPersonSchema.safeParse({ name: "Dana", status: "ghosted" }))).toEqual(["status"]);
  });
});

describe("updatePersonSchema", () => {
  it("changes only what is sent; null clears an optional field", () => {
    expect(updatePersonSchema.parse({ role: null, note: null, profileUrl: null })).toEqual({ role: null, note: null, profileUrl: null });
    expect(updatePersonSchema.parse({ status: "replied" })).toEqual({ status: "replied" });
  });

  it("refuses an empty body, a cleared name and extra fields", () => {
    expect(updatePersonSchema.safeParse({}).success).toBe(false);
    expect(issues(updatePersonSchema.safeParse({ name: null }))).toEqual(["name"]);
    expect(updatePersonSchema.safeParse({ email: "dana@example.com" }).success).toBe(false);
  });
});

describe("route params", () => {
  it("need real ids", () => {
    expect(personIdParamsSchema.safeParse({ id: "not-an-id" }).success).toBe(false);
    const id = "11111111-1111-4111-8111-111111111111";
    expect(personParamsSchema.parse({ id, personId: id })).toEqual({ id, personId: id });
  });
});
