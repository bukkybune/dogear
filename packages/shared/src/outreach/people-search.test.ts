// Find people: LinkedIn people-search addresses built from the job. Dogear
// only opens them; it never reads the results.
import { describe, expect, it } from "vitest";
import { PEOPLE_SEARCH_KINDS, peopleSearchUrl, PEOPLE_SEARCH_VALUE_MAX } from "../index";

const keywords = (url: string) => new URL(url).searchParams.get("keywords");

describe("peopleSearchUrl", () => {
  it("has the three kinds, in menu order", () => {
    expect(PEOPLE_SEARCH_KINDS).toEqual(["recruiters", "team", "hiring_managers"]);
  });

  it("builds LinkedIn's people search with the company in quotes", () => {
    const job = { company: "Acme", roleTitle: "Backend Engineer" };
    expect(peopleSearchUrl("recruiters", job)).toBe("https://www.linkedin.com/search/results/people/?keywords=%22Acme%22%20recruiter");
    expect(keywords(peopleSearchUrl("team", job))).toBe('"Acme" Backend Engineer');
    expect(keywords(peopleSearchUrl("hiring_managers", job))).toBe('"Acme" hiring manager');
  });

  it("encodes special characters so they cannot change the address", () => {
    const url = peopleSearchUrl("team", { company: "AT&T Labs #1?", roleTitle: "C++ / C# Engineer (Remote) 100%" });
    expect(url.startsWith("https://www.linkedin.com/search/results/people/?keywords=")).toBe(true);
    expect([...new URL(url).searchParams.keys()]).toEqual(["keywords"]);
    expect(keywords(url)).toBe('"AT&T Labs #1?" C++ / C# Engineer (Remote) 100%');
    // Nothing unencoded after keywords= could start a new parameter or a fragment.
    expect(url.split("?keywords=")[1]).not.toMatch(/[ #&+"?]/);
    expect(keywords(peopleSearchUrl("recruiters", { company: "Zoë Café", roleTitle: "" }))).toBe('"Zoë Café" recruiter');
  });

  it("drops quotes inside the company or title (they would break the phrase) and tidies spaces", () => {
    expect(keywords(peopleSearchUrl("team", { company: '  The "Best"  Co ', roleTitle: ' Lead  "Data"  Analyst ' }))).toBe('"The Best Co" Lead Data Analyst');
  });

  it("without a job title, the team search is the company alone", () => {
    expect(keywords(peopleSearchUrl("team", { company: "Acme", roleTitle: "" }))).toBe('"Acme"');
    expect(keywords(peopleSearchUrl("team", { company: "Acme", roleTitle: null }))).toBe('"Acme"');
  });

  it("cuts very long values so the address stays reasonable", () => {
    const url = peopleSearchUrl("team", { company: "C".repeat(500), roleTitle: "T".repeat(500) });
    const k = keywords(url)!;
    expect(k).toBe(`"${"C".repeat(PEOPLE_SEARCH_VALUE_MAX)}" ${"T".repeat(PEOPLE_SEARCH_VALUE_MAX)}`);
    expect(url.length).toBeLessThan(400);
  });
});
