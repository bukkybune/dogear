// Message templates: pure text with fill-ins. Only the connection note has a
// limit (200 characters); every connection note fits with realistic long values.
import { describe, expect, it } from "vitest";
import { applyDetail, CONNECTION_NOTE_MAX, DETAIL_HELP, DETAIL_SLOT, DETAIL_SLOTS, fillTemplate, MESSAGE_SITUATIONS, MESSAGE_TEMPLATES, type MessageSituation } from "../index";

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
    // Only this template's own detail bracket may be left in brackets.
    for (const bracket of text.match(/\[[^\]]*\]/g) ?? []) expect([DETAIL_SLOTS[situation]]).toContain(bracket);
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

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

describe("the rewrite: short, one ask, a personal-detail slot", () => {
  it("every template except the connection note is under about 80 words", () => {
    for (const s of MESSAGE_SITUATIONS.filter((x) => x !== "connection_note") as MessageSituation[]) {
      expect(words(fillTemplate(s, long)), s).toBeLessThanOrEqual(80);
    }
  });

  it("one ask per message: exactly one question mark (thank you: one offer, no question)", () => {
    for (const s of ["after_accept", "recruiter", "team_member", "hiring_manager"] as MessageSituation[]) {
      expect((fillTemplate(s, full).match(/\?/g) ?? []).length, s).toBe(1);
    }
    expect(fillTemplate("thank_you", full)).not.toContain("?");
  });

  it("no filler lines", () => {
    for (const s of MESSAGE_SITUATIONS) expect(fillTemplate(s, full)).not.toMatch(/excited to contribute|reach out|touch base|synergy|passionate/i);
  });

  it("every template but the connection note has its own detail bracket once; the note has none", () => {
    for (const s of MESSAGE_SITUATIONS) {
      const slot = DETAIL_SLOTS[s];
      if (s === "connection_note") {
        expect(slot).toBeNull();
        expect(MESSAGE_TEMPLATES[s]).not.toMatch(/\[/);
      } else {
        expect(MESSAGE_TEMPLATES[s].split(slot!).length - 1, s).toBe(1);
      }
    }
  });

  it("a detail fills the slot; empty or blank keeps the bracket visible (default bracket)", () => {
    const filled = fillTemplate("team_member", { ...full, detail: "  the open-source scheduler your team released  " });
    expect(filled).toContain("the open-source scheduler your team released");
    expect(filled).not.toContain(DETAIL_SLOT);
    expect(fillTemplate("team_member", { ...full, detail: "   " })).toContain(DETAIL_SLOT);
    expect(fillTemplate("team_member", full)).toContain(DETAIL_SLOT);
  });
});

describe("applyDetail: changing the detail never wipes hand edits", () => {
  it("replaces the bracket in edited text and keeps everything else", () => {
    const edited = `Hi Dana, I loved ${DETAIL_SLOT}. PS: my own line.`;
    expect(applyDetail(edited, "", "your talk on caching")).toBe("Hi Dana, I loved your talk on caching. PS: my own line.");
  });

  it("swaps a previous detail for the new one; clearing it brings the bracket back", () => {
    const edited = "Hi Dana, I loved your talk on caching. PS: mine.";
    expect(applyDetail(edited, "your talk on caching", "the payments rewrite")).toBe("Hi Dana, I loved the payments rewrite. PS: mine.");
    expect(applyDetail(edited, "your talk on caching", "")).toBe(`Hi Dana, I loved ${DETAIL_SLOT}. PS: mine.`);
  });

  it("returns null when it cannot find where the detail goes (the caller leaves the text alone)", () => {
    expect(applyDetail("Hi Dana, I rewrote this whole thing.", "", "x")).toBeNull();
    expect(applyDetail("I said caching and caching again.", "caching", "y")).toBeNull();
  });
});

describe("per-template detail wording", () => {
  it("each template has its own bracket", () => {
    expect(DETAIL_SLOTS).toEqual({
      connection_note: null,
      after_accept: "[one specific detail about their work]",
      recruiter: "[what stood out to you about the role]",
      team_member: "[one specific detail about their work]",
      hiring_manager: "[one specific detail about their work]",
      thank_you: "[something they said in the interview]",
    });
    expect(DETAIL_SLOT).toBe("[one specific detail about their work]");
  });

  it("the detail field's help line matches the template", () => {
    expect(DETAIL_HELP).toEqual({
      connection_note: null,
      after_accept: "Add one real detail before you send.",
      recruiter: "Add what stood out to you about the role.",
      team_member: "Add one real detail before you send.",
      hiring_manager: "Add one real detail before you send.",
      thank_you: "Add something they said in the interview.",
    });
  });

  it.each(["recruiter", "thank_you"] as MessageSituation[])("%s: the detail fills its own bracket; empty keeps it visible", (situation) => {
    const slot = DETAIL_SLOTS[situation]!;
    expect(fillTemplate(situation, full)).toContain(slot);
    const filled = fillTemplate(situation, { ...full, detail: "the focus on accessibility" });
    expect(filled).toContain("the focus on accessibility");
    expect(filled).not.toContain(slot);
    expect(filled).not.toContain(DETAIL_SLOT);
  });

  it("applyDetail works with a template's own bracket and leaves other edits alone", () => {
    const slot = DETAIL_SLOTS.thank_you!;
    const edited = `Hi Dana, I keep thinking about ${slot}. PS: mine.`;
    expect(applyDetail(edited, "", "your take on code review", slot)).toBe("Hi Dana, I keep thinking about your take on code review. PS: mine.");
    expect(applyDetail("Hi Dana, I keep thinking about your take on code review.", "your take on code review", "", slot)).toBe(`Hi Dana, I keep thinking about ${slot}.`);
    // The default bracket is not this template's: nothing to swap.
    expect(applyDetail(edited, "", "x", DETAIL_SLOT)).toBeNull();
  });
});
