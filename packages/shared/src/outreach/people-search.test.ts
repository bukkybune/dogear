// Find people: LinkedIn people-search addresses built from the job, with
// Boolean AND / OR, quotes and parentheses. Dogear only opens them; it never
// reads the results. No connection-level or company-id parameters.
import { describe, expect, it } from "vitest";
import { isLinkedInJobPost, mainFieldWord, PEOPLE_SEARCH_KINDS, peopleSearchUrl, PEOPLE_SEARCH_VALUE_MAX, simplifyJobTitle } from "../index";

const keywords = (url: string) => new URL(url).searchParams.get("keywords");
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

describe("peopleSearchUrl", () => {
  it("has four choices in menu order; University recruiters second", () => {
    expect(PEOPLE_SEARCH_KINDS).toEqual(["recruiters", "university_recruiters", "team", "hiring_managers"]);
  });

  it("builds Boolean searches with quotes and parentheses", () => {
    expect(keywords(peopleSearchUrl("recruiters", job))).toBe('"Acme" AND recruiter AND ("Software Engineer" OR Software)');
    expect(keywords(peopleSearchUrl("university_recruiters", job))).toBe(
      '"Acme" AND ("university recruiter" OR "campus recruiter" OR "early careers" OR "talent acquisition")',
    );
    expect(keywords(peopleSearchUrl("team", job))).toBe('"Acme" AND "Software Engineer"');
    expect(keywords(peopleSearchUrl("hiring_managers", job))).toBe('"Acme" AND (manager OR director OR "head of") AND Software');
  });

  it("a one-word title does not repeat itself in the OR", () => {
    const nurse = { company: "Acme", roleTitle: "Senior Nurse" };
    expect(keywords(peopleSearchUrl("recruiters", nurse))).toBe('"Acme" AND recruiter AND "Nurse"');
    expect(keywords(peopleSearchUrl("hiring_managers", nurse))).toBe('"Acme" AND (manager OR director OR "head of") AND Nurse');
  });

  it("missing title: company plus the base words only, for every choice", () => {
    for (const roleTitle of ["", null, "   "]) {
      const noTitle = { company: "Acme", roleTitle };
      expect(keywords(peopleSearchUrl("recruiters", noTitle))).toBe('"Acme" AND recruiter');
      expect(keywords(peopleSearchUrl("university_recruiters", noTitle))).toBe(
        '"Acme" AND ("university recruiter" OR "campus recruiter" OR "early careers" OR "talent acquisition")',
      );
      expect(keywords(peopleSearchUrl("team", noTitle))).toBe('"Acme"');
      expect(keywords(peopleSearchUrl("hiring_managers", noTitle))).toBe('"Acme" AND (manager OR director OR "head of")');
    }
  });

  it("encodes everything after keywords=, so nothing can start a new parameter", () => {
    const url = peopleSearchUrl("team", { company: "AT&T Labs #1?", roleTitle: "C++ / C# Engineer (Remote)" });
    expect(url.startsWith("https://www.linkedin.com/search/results/people/?keywords=")).toBe(true);
    expect([...new URL(url).searchParams.keys()]).toEqual(["keywords"]);
    expect(url.split("?keywords=")[1]).not.toMatch(/[ #&+"?()]/);
    expect(keywords(url)).toBe('"AT&T Labs #1?" AND "C++ / C# Engineer"');
  });

  it("drops quotes inside names, tidies spaces, cuts long values", () => {
    expect(keywords(peopleSearchUrl("team", { company: ' The "Best"  Co ', roleTitle: 'Lead "Data" Analyst' }))).toBe('"The Best Co" AND "Data Analyst"');
    const url = peopleSearchUrl("team", { company: "C".repeat(500), roleTitle: "T".repeat(500) });
    expect(keywords(url)).toBe(`"${"C".repeat(PEOPLE_SEARCH_VALUE_MAX)}" AND "${"T".repeat(PEOPLE_SEARCH_VALUE_MAX)}"`);
  });

  it("a field word that reads like an operator is quoted", () => {
    expect(keywords(peopleSearchUrl("hiring_managers", { company: "Acme", roleTitle: "OR Nurse" }))).toBe('"Acme" AND (manager OR director OR "head of") AND "OR"');
  });

  it("adds no connection-level or company-id parameters", () => {
    for (const kind of PEOPLE_SEARCH_KINDS) {
      const url = peopleSearchUrl(kind, job);
      expect(url).not.toMatch(/network|currentCompany|facet|origin/i);
    }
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
