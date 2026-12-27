// Message templates: pure text with fill-ins. Only the connection note has a
// limit (200 characters); every connection note fits with realistic long values.
import { describe, expect, it } from "vitest";
import { CONNECTION_NOTE_MAX, fillTemplate, MESSAGE_SITUATIONS, MESSAGE_TEMPLATES, type MessageSituation } from "../index";

const full = { name: "Dana Whitfield", company: "Acme", jobTitle: "Backend Engineer", myName: "Sam Rivera" };
// Realistic long values: a long first name, company and title, and a full name.
const long = {
  name: "Christopher Montgomery-Okafor",
  company: "Northwind Health Technologies",
  jobTitle: "Senior Software Engineer, Platform",
  myName: "Samantha Rivera-Castellanos",
};

describe("message templates", () => {
  it("has the six situations, in chip order", () => {
    expect(MESSAGE_SITUATIONS).toEqual(["connection_note", "after_accept", "recruiter", "team_member", "hiring_manager", "thank_you"]);
    for (const s of MESSAGE_SITUATIONS) expect(MESSAGE_TEMPLATES[s].length).toBeGreaterThan(40);
  });

  it.each(MESSAGE_SITUATIONS)("%s: fills the first name, company, job title and my name; no braces left", (situation) => {
    const text = fillTemplate(situation, full);
    expect(text).toContain("Dana");
    expect(text).not.toContain("Whitfield");
    expect(text).toContain("Acme");
    expect(text).toContain("Backend Engineer");
    expect(text).toContain("Sam Rivera");
    expect(text).not.toMatch(/[{}]/);
    expect(text).not.toMatch(/deadline/i);
    expect(text).not.toContain("!");
  });

  it.each(MESSAGE_SITUATIONS)("%s: missing values become plain placeholders to fill in", (situation) => {
    const text = fillTemplate(situation, { name: "", company: "Acme", jobTitle: "Backend Engineer", myName: "  " });
    expect(text).toContain("[Name]");
    expect(text).toContain("[Your name]");
    expect(text).not.toMatch(/[{}]/);
    const noJob = fillTemplate(situation, { name: "Dana", company: "", jobTitle: "", myName: "B" });
    expect(noJob).toContain("[Company]");
    expect(noJob).toContain("[Job title]");
  });

  it("uses the first word of the name, trimmed", () => {
    expect(fillTemplate("thank_you", { ...full, name: "  Dana   Whitfield " })).toMatch(/^Hi Dana,/);
  });

  it(`every connection note fits in ${CONNECTION_NOTE_MAX} characters with realistic long values`, () => {
    expect(CONNECTION_NOTE_MAX).toBe(200);
    const note = fillTemplate("connection_note", long);
    expect(note.length).toBeLessThanOrEqual(CONNECTION_NOTE_MAX);
    expect(fillTemplate("connection_note", { name: "", company: long.company, jobTitle: long.jobTitle, myName: "" }).length).toBeLessThanOrEqual(CONNECTION_NOTE_MAX);
  });

  it("the other templates are full messages with a greeting and a sign-off", () => {
    for (const s of MESSAGE_SITUATIONS.filter((x) => x !== "connection_note") as MessageSituation[]) {
      const text = fillTemplate(s, full);
      expect(text.startsWith("Hi Dana,")).toBe(true);
      expect(text.trimEnd().endsWith("Sam Rivera")).toBe(true);
    }
  });
});
