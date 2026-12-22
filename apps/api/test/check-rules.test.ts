// Offline tests for the rules checker's parsing (no network, no database).
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { RULES_TODO, SOURCES } from "@dogear/shared";
import { cfrEdition, govinfoMostRecent, htmlToText, isBlocked, lastUpdated, missingPhrases, normalize, pdfToText, verdict, type CheckResult } from "../scripts/check-rules-lib";

describe("htmlToText and normalize", () => {
  it("drops scripts, styles and tags, decodes entities, and evens out quotes", () => {
    const html = `<html><head><style>p{color:red}</style><script>var x = "90 days";</script></head>
      <body><p>A student on post&#8209;completion OPT can be unemployed for a total of&nbsp;90&nbsp;days.</p>
      <p>The student&rsquo;s record &amp; &#x201C;employer&#x201D;</p></body></html>`;
    const text = htmlToText(html);
    expect(text).not.toContain("color:red");
    expect(text).not.toContain("var x");
    expect(normalize(text)).toContain("can be unemployed for a total of 90 days.");
    expect(normalize(text)).toContain(`the student's record & "employer"`);
  });
});

describe("missingPhrases", () => {
  it("matches across line breaks, case and curly quotes, and lists what is gone", () => {
    const text = "Start Date must be on or after\n the Program  End Date. It cannot be more than 60 days after the student’s program end date.";
    expect(missingPhrases(text, ["start date must be on or after the program end date", "the student's program end date"])).toEqual([]);
    expect(missingPhrases(text, ["can be unemployed for a total of 90 days"])).toEqual(["can be unemployed for a total of 90 days"]);
  });
});

describe("lastUpdated", () => {
  it("reads Study in the States' date", () => {
    expect(lastUpdated("... Last updated: July 27, 2026 ...")).toBe("2026-07-27");
    expect(lastUpdated("Last Updated:   May 9, 2025")).toBe("2025-05-09");
    expect(lastUpdated("no date here")).toBeNull();
  });
});

describe("isBlocked", () => {
  it("spots a redirect to an unblock page, and 403/429", () => {
    expect(isBlocked("https://www.federalregister.gov/d/2026-20660", "https://unblock.federalregister.gov/", 200)).toBe(true);
    expect(isBlocked("https://www.uscis.gov/x", "https://www.uscis.gov/x", 403)).toBe(true);
    expect(isBlocked("https://studyinthestates.dhs.gov/a", "https://studyinthestates.dhs.gov/b", 200)).toBe(false);
  });
});

describe("pdfToText", () => {
  it("reads text from a compressed content stream, with escapes", () => {
    const content = "BT (This Broadcast Message is enjoined and stayed and should not be relied on) Tj (\\(BCM\\) caf\\351) Tj ET";
    const pdf = Buffer.concat([
      Buffer.from("%PDF-1.4\n1 0 obj << /Filter /FlateDecode >>\nstream\n", "latin1"),
      deflateSync(Buffer.from(content, "latin1")),
      Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
    ]);
    const text = pdfToText(pdf);
    expect(text).toContain("enjoined and stayed");
    expect(text).toContain("(BCM) café");
  });
});

describe("verdict", () => {
  const base: CheckResult = { name: "opt", url: "https://x", status: 200, blocked: false, missing: [], pageUpdated: null, recordedUpdated: "2025-05-19" };

  it("is ok when the link works, every phrase is there, and the page has not changed", () => {
    expect(verdict({ ...base, pageUpdated: "2025-05-19" }, "2026-12-19")).toEqual({ verdict: "ok", reasons: [] });
  });

  it("needs a look for a dead link, a missing phrase, or a newer page", () => {
    expect(verdict({ ...base, status: 404 }, "2026-12-19").verdict).toBe("needs a look");
    expect(verdict({ ...base, missing: ["90 days"] }, "2026-12-19").reasons).toEqual(['phrase missing: "90 days"']);
    expect(verdict({ ...base, pageUpdated: "2026-12-01" }, "2026-12-19").reasons).toEqual(["page updated 2026-12-01 (after 2025-05-19)"]);
    expect(verdict({ ...base, status: null, error: "timeout" }, "2026-12-19").verdict).toBe("needs a look");
  });

  it("compares with the check date when no page date was recorded, and leaves blocked sites to a person", () => {
    expect(verdict({ ...base, recordedUpdated: null, pageUpdated: "2026-12-20" }, "2026-12-19").verdict).toBe("needs a look");
    expect(verdict({ ...base, blocked: true }, "2026-12-19")).toEqual({ verdict: "check by hand", reasons: ["the site blocks automated readers"] });
  });
});

describe("the sources it checks", () => {
  it("every official source has phrases to look for", () => {
    for (const [key, source] of Object.entries(SOURCES)) {
      expect((source as { expect?: readonly string[] }).expect?.length ?? 0, key).toBeGreaterThan(0);
    }
  });
});

describe("CFR edition watch (govinfo)", () => {
  const copy2025 = "https://www.govinfo.gov/content/pkg/CFR-2025-title8-vol1/xml/CFR-2025-title8-vol1-sec214-2.xml";

  it("reads the edition year, title, part and section of a govinfo CFR copy", () => {
    expect(cfrEdition(copy2025)).toEqual({ year: 2025, title: 8, part: 214, section: "2" });
    expect(cfrEdition("https://www.ecfr.gov/current/title-8")).toBeNull();
  });

  it("builds govinfo's most-recent link for the same section", () => {
    expect(govinfoMostRecent(copy2025)).toBe(
      "https://www.govinfo.gov/link/cfr/8/214?sectionnum=2&year=mostrecent&link-type=xml",
    );
    expect(govinfoMostRecent("https://www.ecfr.gov/current/title-8")).toBeNull();
  });

  it("keeps the to-dos: the regulation source (still the 2025 copy) and the Policy Manual's cap-gap section", () => {
    expect(RULES_TODO).toEqual([
      { source: "regulation", text: "Switch the regulation source to the 2026 Title 8 edition when govinfo publishes it." },
      { source: "uscisPolicyManual", text: "Recheck the USCIS Policy Manual cap-gap section (still says October 1)." },
    ]);
    expect(cfrEdition(SOURCES.regulation.checkUrl)?.year).toBe(2025);
  });
});
