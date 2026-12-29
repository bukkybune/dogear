// Find people: the company's LinkedIn page (stored on a job), the one fallback
// link shown when suggestions cannot help, and the hiring-team hint.
// Dogear only opens these in a new tab; it never reads the results.
import { describe, expect, it } from "vitest";
import { findPeopleFallback, isLinkedInJobPost, linkedInCompanyPage, PEOPLE_SEARCH_VALUE_MAX } from "../index";


describe("linkedInCompanyPage (the address stored on a job)", () => {
  it.each([
    ["https://www.linkedin.com/company/acme/", "https://www.linkedin.com/company/acme/"],
    ["https://www.linkedin.com/company/acme", "https://www.linkedin.com/company/acme/"],
    ["https://linkedin.com/company/acme-corp/people/?keywords=x", "https://www.linkedin.com/company/acme-corp/"],
    ["http://uk.linkedin.com/company/acme/about/", "https://www.linkedin.com/company/acme/"],
    ["  https://www.linkedin.com/company/acme/life/#x  ", "https://www.linkedin.com/company/acme/"],
    ["https://www.linkedin.com/company/1234567/", "https://www.linkedin.com/company/1234567/"],
    ["https://www.linkedin.com/company/caf%C3%A9-co/", "https://www.linkedin.com/company/caf%C3%A9-co/"],
  ])("%s → %s", (raw, expected) => {
    expect(linkedInCompanyPage(raw)).toBe(expected);
  });

  it.each([
    "https://www.linkedin.com/in/someone/",
    "https://www.linkedin.com/school/state-university/",
    "https://www.linkedin.com/company/",
    "https://www.linkedin.com/jobs/view/1/",
    "https://notlinkedin.com/company/acme/",
    "https://linkedin.com.evil.com/company/acme/",
    "https://www.linkedin.com/company/acme%22onmouseover/",
    "javascript:alert(1)",
    "ftp://www.linkedin.com/company/acme/",
    "acme",
    "",
  ])("%s → null", (raw) => {
    expect(linkedInCompanyPage(raw)).toBeNull();
  });
});

// Suggest people (Exa) replaced the standing links; only one fallback link
// remains, for when suggestions cannot help. No Google links anywhere.
describe("findPeopleFallback", () => {
  it("with the company page: its People tab with the keyword recruiter", () => {
    expect(findPeopleFallback({ company: "Acme & Sons", linkedinCompanyUrl: "https://www.linkedin.com/company/acme/" })).toEqual({
      label: "See Acme & Sons's people on LinkedIn",
      url: "https://www.linkedin.com/company/acme/people/?keywords=recruiter",
    });
  });

  it("without it (or with a page that is not a company page): a LinkedIn company search", () => {
    for (const linkedinCompanyUrl of [null, undefined, "https://www.linkedin.com/in/someone/"]) {
      expect(findPeopleFallback({ company: "AT&T Labs #1?", linkedinCompanyUrl })).toEqual({
        label: "Find the company on LinkedIn",
        url: "https://www.linkedin.com/search/results/companies/?keywords=AT%26T%20Labs%20%231%3F",
      });
    }
  });

  it("cuts a very long company name, and never builds a Google or keyword people search", () => {
    const link = findPeopleFallback({ company: "C".repeat(500) });
    expect(new URL(link.url).searchParams.get("keywords")).toBe("C".repeat(PEOPLE_SEARCH_VALUE_MAX));
    expect(link.url).not.toMatch(/google\.com|\/search\/results\/people/);
  });
});

describe("isLinkedInJobPost (the hiring-team hint)", () => {
  it.each([
    ["https://www.linkedin.com/jobs/view/4480381039/", true],
    ["https://linkedin.com/jobs/view/1", true],
    ["https://uk.linkedin.com/jobs/view/1", true],
    ["https://www.linkedin.com/in/someone", false],
    ["https://www.notlinkedin.com/jobs/view/1", false],
    ["https://boards.greenhouse.io/acme/jobs/1", false],
    ["not a link", false],
    [null, false],
  ])("%s → %s", (url, expected) => {
    expect(isLinkedInJobPost(url)).toBe(expected);
  });
});
