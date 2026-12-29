// Find people: addresses built from the job (the company's LinkedIn People
// tab, a LinkedIn company search, Google searches of public profiles).
// Dogear only opens them in a new tab; it never reads the results.
import { describe, expect, it } from "vitest";
import { findPeopleLinks, isLinkedInJobPost, linkedInCompanyPage, mainFieldWord, PEOPLE_SEARCH_VALUE_MAX, simplifyJobTitle } from "../index";

const job = { company: "Acme", roleTitle: "Senior Software Engineer, Platform" };

describe("simplifyJobTitle", () => {
  it.each([
    ["Senior Software Engineer, Platform", "Software Engineer"],
    ["Sr. Data Scientist II", "Data Scientist"],
    ["Junior Product Designer (Remote)", "Product Designer"],
    ["Lead Backend Engineer - Payments", "Backend Engineer"],
    ["Principal Staff Associate Engineer III", "Engineer"],
    ["Software Engineer Intern 2027", "Software Engineer"],
    ["Jr Front-End Developer", "Front-End Developer"],
    ["Software Engineer – AI Training", "Software Engineer"],
    ["  Account   Executive  ", "Account Executive"],
  ])("%s → %s", (title, expected) => {
    expect(simplifyJobTitle(title)).toBe(expected);
  });

  it("when nothing is left, the cleaned full title cut to 100 characters", () => {
    expect(simplifyJobTitle("Senior Lead")).toBe("Senior Lead");
    expect(simplifyJobTitle('Intern "II"')).toBe("Intern II");
    expect(simplifyJobTitle(`Senior ${"Staff ".repeat(40)}`).length).toBeLessThanOrEqual(PEOPLE_SEARCH_VALUE_MAX);
    expect(simplifyJobTitle("")).toBe("");
  });

  it("cuts a very long title to 100 characters", () => {
    expect(simplifyJobTitle(`${"Word ".repeat(60)}Engineer`).length).toBeLessThanOrEqual(PEOPLE_SEARCH_VALUE_MAX);
  });

  it("the main field word is the first core word", () => {
    expect(mainFieldWord("Software Engineer")).toBe("Software");
    expect(mainFieldWord("Nurse")).toBe("Nurse");
    expect(mainFieldWord("")).toBe("");
  });
});

// Fix round 1: no keyword-only LinkedIn people search any more. With the
// company's LinkedIn page: its People tab with one keyword. Without it: a
// LinkedIn company search to find the page. Google searches of public
// profiles always; Alumni only with a school.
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

describe("findPeopleLinks", () => {
  const page = "https://www.linkedin.com/company/acme/";
  const q = (url: string) => new URL(url).searchParams.get("q");
  const kw = (url: string) => new URL(url).searchParams.get("keywords");

  it("with the company page: the People tab with a keyword for each choice", () => {
    const { linkedin } = findPeopleLinks({ ...job, linkedinCompanyUrl: page });
    expect(linkedin.map((l) => l.label)).toEqual(["Recruiters", "University recruiters", "People on the team", "Hiring managers"]);
    for (const link of linkedin) expect(link.url.startsWith("https://www.linkedin.com/company/acme/people/?keywords=")).toBe(true);
    expect(linkedin.map((l) => kw(l.url))).toEqual(["recruiter", "university recruiter", "Software Engineer", "Software manager"]);
  });

  it("without the company page: only 'Find the company on LinkedIn' (a company search), never a keyword people search", () => {
    const { linkedin } = findPeopleLinks({ ...job, linkedinCompanyUrl: null });
    expect(linkedin).toEqual([{ key: "company_search", label: "Find the company on LinkedIn", url: "https://www.linkedin.com/search/results/companies/?keywords=Acme" }]);
    for (const withPage of [null, page]) {
      const all = findPeopleLinks({ ...job, linkedinCompanyUrl: withPage }, "State University");
      for (const link of [...all.linkedin, ...all.google]) expect(link.url).not.toContain("/search/results/people/");
    }
  });

  it("Google: recruiters, university recruiters and people in this role, as site:linkedin.com/in searches", () => {
    const { google } = findPeopleLinks(job);
    expect(google.map((l) => l.label)).toEqual(["Recruiters", "University recruiters", "People in this role"]);
    for (const link of google) expect(link.url.startsWith("https://www.google.com/search?q=")).toBe(true);
    expect(google.map((l) => q(l.url))).toEqual([
      'site:linkedin.com/in "Acme" recruiter',
      'site:linkedin.com/in "Acme" ("university recruiter" OR "campus recruiter")',
      'site:linkedin.com/in "Acme" "Software Engineer"',
    ]);
  });

  it("Alumni only with a school: a Google search with the school and the company", () => {
    expect(findPeopleLinks(job, null).google.some((l) => l.key === "alumni")).toBe(false);
    expect(findPeopleLinks(job, "   ").google.some((l) => l.key === "alumni")).toBe(false);
    const alumni = findPeopleLinks(job, "State University").google.find((l) => l.key === "alumni")!;
    expect(alumni.label).toBe("Alumni from State University");
    expect(q(alumni.url)).toBe('site:linkedin.com/in "State University" "Acme"');
  });

  it("without a title: no team, role or manager-field links; the rest stay", () => {
    const { linkedin, google } = findPeopleLinks({ company: "Acme", roleTitle: "  ", linkedinCompanyUrl: page });
    expect(linkedin.map((l) => [l.label, kw(l.url)])).toEqual([
      ["Recruiters", "recruiter"],
      ["University recruiters", "university recruiter"],
      ["Hiring managers", "manager"],
    ]);
    expect(google.map((l) => l.label)).toEqual(["Recruiters", "University recruiters"]);
  });

  it("encodes every value, so nothing can start a new parameter or break a phrase", () => {
    const all = findPeopleLinks({ company: 'AT&T "Labs" #1?', roleTitle: "C++ / C# Engineer (Remote)", linkedinCompanyUrl: null }, "Ecole d'Art & Design");
    const search = all.linkedin[0]!.url;
    expect([...new URL(search).searchParams.keys()]).toEqual(["keywords"]);
    expect(search.split("?keywords=")[1]).not.toMatch(/[ #&+"?()]/);
    expect(kw(search)).toBe("AT&T Labs #1?");
    for (const link of all.google) {
      expect([...new URL(link.url).searchParams.keys()]).toEqual(["q"]);
      expect(link.url.split("?q=")[1]).not.toMatch(/[ #&+"?()]/);
    }
    expect(q(all.google[2]!.url)).toBe('site:linkedin.com/in "AT&T Labs #1?" "C++ / C# Engineer"');
    expect(q(all.google.at(-1)!.url)).toBe('site:linkedin.com/in "Ecole d\'Art & Design" "AT&T Labs #1?"');
    const team = findPeopleLinks({ company: "Acme", roleTitle: "C# & .NET Developer", linkedinCompanyUrl: page }).linkedin[2]!.url;
    expect(kw(team)).toBe("C# & .NET Developer");
    expect([...new URL(team).searchParams.keys()]).toEqual(["keywords"]);
  });

  it("a stored page that is not a company page is treated as unknown", () => {
    expect(findPeopleLinks({ ...job, linkedinCompanyUrl: "https://www.linkedin.com/in/someone/" }).linkedin.map((l) => l.key)).toEqual(["company_search"]);
  });

  it("cuts long values to 100 characters", () => {
    const { google } = findPeopleLinks({ company: "C".repeat(500), roleTitle: "Analyst" });
    expect(q(google[0]!.url)).toBe(`site:linkedin.com/in "${"C".repeat(PEOPLE_SEARCH_VALUE_MAX)}" recruiter`);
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
