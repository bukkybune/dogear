// Suggest people: the queries built from stored data, and the filtering and
// ranking of a provider's raw results into the safe response shape. Every
// person here is made up.
import { describe, expect, it } from "vitest";
import {
  buildSuggestQueries,
  lookupHelpText,
  lookupLimitMessage,
  lookupsLeftText,
  companyForQuery,
  jobTypeOf,
  peopleSuggestionsSchema,
  rankPeopleSuggestions,
  roleParts,
  sameOrganization,
  type RawSearchResult,
  type SuggestSource,
} from "./people-suggest";

describe("companyForQuery and sameOrganization", () => {
  it.each([
    ["Acme, Inc.", "Acme"],
    ["Globex LLC", "Globex"],
    ["Initech Corp", "Initech"],
    ["Umbrella Ltd", "Umbrella"],
    ["Contoso Co", "Contoso"],
    ["Microsoft Corporation", "Microsoft"],
    ["Unverferth Mfg US", "Unverferth Mfg US"],
    ["Co", "Co"],
  ])("%s → %s", (company, expected) => {
    expect(companyForQuery(company)).toBe(expected);
  });

  it.each([
    ["Unverferth Mfg", "Unverferth Manufacturing Co., Inc.", true],
    ["Unverferth Mfg US", "Unverferth Manufacturing", true],
    ["Microsoft", "Microsoft Corporation", true],
    ["AT&T", "AT and T Inc.", true],
    ["Fisk University", "fisk university", true],
    ["Microsoft", "Microsoft Research", true],
    ["Chalk", "Chalkboard Labs", false],
    ["MongoDB", "Fivetran", false],
    ["", "Acme", false],
  ])("%s ~ %s: %s", (a, b, expected) => {
    expect(sameOrganization(a, b)).toBe(expected);
  });
});

describe("roleParts and jobTypeOf", () => {
  it.each([
    ["Software Engineer II, Azure Networking", "software engineer", "Azure Networking"],
    ["Senior Software Engineer - Payments", "software engineer", "Payments"],
    ["Sr. Data Scientist III", "data scientist", null],
    ["Software Engineer Intern", "software engineer", null],
    ["Lead Staff iOS Developer", "iOS developer", null],
    ["Associate Solutions Architect", "associate solutions architect", null],
    ["Software Engineer, New Grad 2027", "software engineer", null],
    ["application programmer(entry level)", "application programmer", null],
    ["Co-op, Mechanical Engineering", "", "Mechanical Engineering"],
    ["Junior AI Engineer IV", "AI engineer", null],
  ])("%s → family %s, team %s", (title, family, team) => {
    expect(roleParts(title)).toEqual({ family, team });
  });

  it.each([
    ["Software Engineer Intern", "internship"],
    ["Software Engineering Internship", "internship"],
    ["Co-op Engineer", "internship"],
    ["Software Engineer, New Grad", "new_grad"],
    ["New Graduate Analyst", "new_grad"],
    ["application programmer(entry level)", "new_grad"],
    ["Early Career Product Manager", "new_grad"],
    ["Associate Solutions Architect", "new_grad"],
    ["Graduate Engineer", "new_grad"],
    ["Senior Software Engineer", "experienced"],
  ])("%s → %s", (title, type) => {
    expect(jobTypeOf(title)).toBe(type);
  });
});

describe("buildSuggestQueries", () => {
  it("experienced engineering, with team words", () => {
    const q = buildSuggestQueries({ company: "Microsoft Corporation", roleTitle: "Software Engineer II, Azure Networking" });
    expect(q.recruiters).toBe("technical recruiter hiring software engineers, Azure Networking, at Microsoft");
    expect(q.hiringTeam).toBe("engineering manager, Azure Networking, at Microsoft");
    expect(q.school).toBeNull();
    expect(q.jobType).toBe("experienced");
  });

  it("experienced, no team: the team is left out", () => {
    const q = buildSuggestQueries({ company: "Globex, Inc.", roleTitle: "Senior Backend Developer" });
    expect(q.recruiters).toBe("technical recruiter hiring backend developers at Globex");
    expect(q.hiringTeam).toBe("engineering manager, backend developers, at Globex");
  });

  it("non-engineering roles: a recruiter and a hiring manager", () => {
    const q = buildSuggestQueries({ company: "Contoso LLC", roleTitle: "Product Marketing Manager, Growth" });
    expect(q.recruiters).toBe("recruiter hiring product marketing managers, Growth, at Contoso");
    expect(q.hiringTeam).toBe("hiring manager product marketing managers, Growth, at Contoso");
  });

  it("internship and new grad", () => {
    expect(buildSuggestQueries({ company: "Microsoft", roleTitle: "Software Engineer Intern" }).recruiters).toBe(
      "university recruiter for software engineer internships at Microsoft",
    );
    expect(buildSuggestQueries({ company: "MongoDB", roleTitle: "Associate Solutions Architect" }).recruiters).toBe(
      "early careers recruiter, new grad associate solutions architects, at MongoDB",
    );
  });

  it("the school query only with a School saved", () => {
    expect(buildSuggestQueries({ company: "Microsoft", roleTitle: "Analyst" }, "  ").school).toBeNull();
    expect(buildSuggestQueries({ company: "Microsoft Corp", roleTitle: "Analyst" }, "Fisk University").school).toBe("Fisk University alumni working at Microsoft");
  });

  it("plural forms", () => {
    expect(buildSuggestQueries({ company: "A", roleTitle: "Security Analyst" }).recruiters).toContain("security analysts");
    expect(buildSuggestQueries({ company: "A", roleTitle: "Sales" }).recruiters).toContain("hiring sales at");
    expect(buildSuggestQueries({ company: "A", roleTitle: "Data Technology" }).recruiters).toContain("data technologies");
  });
});

// --- Ranking fixtures ---------------------------------------------------------------

type Fake = {
  name: string;
  url?: string | null;
  headline?: string;
  location?: string;
  work?: { title: string; company: string; to?: string | null }[];
  education?: string[];
};
const raw = ({ name, url, headline = "", location = "Seattle, Washington", work = [], education = [] }: Fake) => ({
  id: name,
  title: name,
  ...(url !== null && { url: url ?? `https://www.linkedin.com/in/${name.toLowerCase().replace(/\W+/g, "-")}` }),
  publishedDate: "2026-01-01",
  highlights: [`# ${name} ${headline} ${location} 500 connections`],
  image: "https://example.com/x.png",
  entities: [
    {
      id: "e",
      type: "person",
      version: 1,
      properties: {
        name,
        location,
        workHistory: work.map((w) => ({ title: w.title, location, dates: { from: "2024-01", to: w.to ?? null }, company: { id: "c", name: w.company } })),
        educationHistory: education.map((school) => ({ school: { name: school }, degree: "BS", dates: { from: "2018", to: "2022" } })),
      },
    },
  ],
});
const at = (source: SuggestSource, ...people: Fake[]): RawSearchResult[] => people.map((p) => ({ source, result: raw(p) }));
const ctx = (over: Partial<Parameters<typeof rankPeopleSuggestions>[1]> = {}) => ({
  company: "Microsoft",
  roleTitle: "Software Engineer II, Azure Networking",
  jobType: "experienced" as const,
  ...over,
});
const recruiterAt = (name: string, title = "Recruiter", company = "Microsoft Corporation", headline = `${title} at Microsoft`): Fake => ({
  name,
  headline,
  work: [{ title, company }],
});

describe("rankPeopleSuggestions", () => {
  it("hides people with no current role at the company, and counts them", () => {
    const result = rankPeopleSuggestions(
      at(
        "recruiters",
        recruiterAt("Jordan Ellis"),
        { name: "Pat Moreno", headline: "Talent @ Ramp", work: [{ title: "Recruiter", company: "Microsoft", to: "2025-06" }, { title: "Recruiting Coordinator", company: "Ramp" }] },
        { name: "Sam Ito", headline: "Recruiter", work: [] },
      ),
      ctx(),
    );
    expect(result.recruiters.map((p) => p.name)).toEqual(["Jordan Ellis"]);
    expect(result.hiddenCount).toBe(2);
  });

  it("drops a developer at a small company from every group, silently", () => {
    const result = rankPeopleSuggestions(
      [
        ...at("recruiters", { name: "Casey Roe", work: [{ title: "Application Developer", company: "Unverferth Manufacturing Co., Inc." }] }),
        ...at("hiringTeam", { name: "Casey Roe", work: [{ title: "Application Developer", company: "Unverferth Manufacturing Co., Inc." }] }),
        ...at("school", { name: "Casey Roe", work: [{ title: "Application Developer", company: "Unverferth Manufacturing Co., Inc." }] }),
      ],
      ctx({ company: "Unverferth Mfg", school: "Fisk University" }),
    );
    expect([...result.recruiters, ...result.hiringTeam, ...result.school]).toEqual([]);
    expect(result.hiddenCount).toBe(0);
  });

  it("tolerant company matching: Unverferth Mfg finds Unverferth Manufacturing Co., Inc.", () => {
    const result = rankPeopleSuggestions(at("recruiters", recruiterAt("Lee Park", "Human Resources Generalist", "Unverferth Manufacturing Co., Inc.", "HR at Unverferth Manufacturing")), ctx({ company: "Unverferth Mfg US" }));
    expect(result.recruiters.map((p) => [p.name, p.title])).toEqual([["Lee Park", "Human Resources Generalist"]]);
  });

  it("drops results with no web address; labels a non-LinkedIn address with its host", () => {
    const result = rankPeopleSuggestions(
      at(
        "recruiters",
        { ...recruiterAt("No Link"), url: null },
        { ...recruiterAt("Bad Link"), url: "javascript:alert(1)" },
        { ...recruiterAt("Site Person"), url: "https://www.example.org/team/site-person" },
        recruiterAt("Li Person"),
      ),
      ctx(),
    );
    expect(result.recruiters.map((p) => [p.name, p.linkLabel])).toEqual([
      ["Site Person", "example.org"],
      ["Li Person", "LinkedIn"],
    ]);
  });

  it("dedupes by profile address across searches", () => {
    const jordan = recruiterAt("Jordan Ellis");
    const result = rankPeopleSuggestions([...at("recruiters", jordan), ...at("hiringTeam", { ...jordan, url: "https://www.linkedin.com/in/jordan-ellis/" })], ctx());
    expect(result.recruiters).toHaveLength(1);
  });

  it("groups by current title; caps at 5 recruiters and 3 hiring team; smallTeam below 5 recruiting people", () => {
    const many = Array.from({ length: 7 }, (_, i) => recruiterAt(`Recruiter ${i}`));
    const managers = Array.from({ length: 4 }, (_, i) => ({ name: `Manager ${i}`, work: [{ title: "Engineering Manager", company: "Microsoft" }] }));
    const big = rankPeopleSuggestions([...at("recruiters", ...many), ...at("hiringTeam", ...managers)], ctx());
    expect(big.recruiters).toHaveLength(5);
    expect(big.hiringTeam).toHaveLength(3);
    expect(big.smallTeam).toBe(false);
    const small = rankPeopleSuggestions(at("recruiters", ...many.slice(0, 4)), ctx());
    expect(small.smallTeam).toBe(true);
  });

  it("a recruiting manager is a recruiter, never hiring team", () => {
    const result = rankPeopleSuggestions(at("hiringTeam", { name: "Talent Lead", work: [{ title: "Talent Acquisition Manager", company: "Microsoft" }] }), ctx());
    expect(result.recruiters.map((p) => p.name)).toEqual(["Talent Lead"]);
    expect(result.hiringTeam).toEqual([]);
  });

  it("experienced: technical recruiters first; internship: early talent and university recruiters first", () => {
    const people = at(
      "recruiters",
      recruiterAt("General Recruiter", "Recruiter"),
      recruiterAt("Campus Recruiter", "University Recruiter"),
      recruiterAt("Tech Recruiter", "Technical Recruiter"),
    );
    expect(rankPeopleSuggestions(people, ctx()).recruiters[0]!.name).toBe("Tech Recruiter");
    expect(rankPeopleSuggestions(people, ctx({ roleTitle: "Software Engineer Intern", jobType: "internship" })).recruiters[0]!.name).toBe("Campus Recruiter");
  });

  it("a headline naming another company is demoted to the bottom of its group", () => {
    const result = rankPeopleSuggestions(
      at("recruiters", recruiterAt("Moved On", "Technical Recruiter", "Microsoft", "Recruiter at Fivetran"), recruiterAt("Stays", "Recruiter")),
      ctx(),
    );
    expect(result.recruiters.map((p) => p.name)).toEqual(["Stays", "Moved On"]);
  });

  it("hiring team prefers the team words and the role family", () => {
    const result = rankPeopleSuggestions(
      at(
        "hiringTeam",
        { name: "Other Manager", work: [{ title: "Finance Manager", company: "Microsoft" }] },
        { name: "Team Manager", headline: "Engineering Manager, Azure Networking", work: [{ title: "Engineering Manager", company: "Microsoft" }] },
      ),
      ctx(),
    );
    expect(result.hiringTeam[0]!.name).toBe("Team Manager");
  });

  it("recruitsFor comes only from the person's own words; omitted when unsure", () => {
    const result = rankPeopleSuggestions(
      at(
        "recruiters",
        recruiterAt("A Comma", "Senior Recruiter, Cloud & AI"),
        recruiterAt("B For", "Technical Recruiter for Azure Networking"),
        recruiterAt("C Paren", "Recruiter (Early Talent)"),
        recruiterAt("D None", "Recruiter"),
        recruiterAt("E Long", "Recruiter, Customer Engineering and Go To Market Strategy Teams Worldwide"),
      ),
      ctx(),
    );
    const tags = Object.fromEntries(result.recruiters.map((p) => [p.name, p.recruitsFor]));
    expect(tags).toEqual({ "A Comma": "Cloud & AI", "B For": "Azure Networking", "C Paren": "Early Talent", "D None": undefined, "E Long": undefined });
  });

  describe("the school group", () => {
    const sctx = ctx({ school: "Fisk University" });
    it("needs an education entry (Studied at) or a work entry (Worked at) naming the school", () => {
      const result = rankPeopleSuggestions(
        at(
          "school",
          { name: "Studied Person", work: [{ title: "Software Engineer", company: "Microsoft" }], education: ["Fisk University"] },
          { name: "Worked Person", work: [{ title: "Program Manager II", company: "Microsoft" }, { title: "Lab Assistant", company: "Fisk University", to: "2020-05" }] },
          { name: "Headline Only", headline: "Proud Fisk University alum", work: [{ title: "Software Engineer", company: "Microsoft" }] },
        ),
        sctx,
      );
      // Program Manager II is a manager: hiring team, not the school group.
      expect(result.school.map((p) => [p.name, p.connection])).toEqual([["Studied Person", "Studied at Fisk University"]]);
      expect(result.hiringTeam.map((p) => p.name)).toEqual(["Worked Person"]);
      expect(result.schoolName).toBe("Fisk University");
    });

    it("a work entry at the school says Worked at, never Studied at", () => {
      const result = rankPeopleSuggestions(
        at("school", { name: "Worked There", work: [{ title: "Data Analyst", company: "Microsoft" }, { title: "Tutor", company: "Fisk University", to: "2021-01" }] }),
        sctx,
      );
      expect(result.school.map((p) => p.connection)).toEqual(["Worked at Fisk University"]);
    });

    it("a recruiter from the school search stays a recruiter only", () => {
      const result = rankPeopleSuggestions(at("school", { ...recruiterAt("Alum Recruiter", "University Recruiter"), education: ["Fisk University"] }), sctx);
      expect(result.recruiters.map((p) => p.name)).toEqual(["Alum Recruiter"]);
      expect(result.school).toEqual([]);
    });

    it("without a School: no school group and no school name", () => {
      const result = rankPeopleSuggestions(at("school", { name: "X", work: [{ title: "Analyst", company: "Microsoft" }], education: ["Fisk University"] }), ctx());
      expect(result.school).toEqual([]);
      expect(result).not.toHaveProperty("schoolName");
    });
  });

  it("returns only the response fields, which the schema accepts", () => {
    const result = rankPeopleSuggestions(at("recruiters", recruiterAt("Jordan Ellis", "Technical Recruiter, Azure")), ctx());
    expect(peopleSuggestionsSchema.safeParse({ ...result, limit: 10, periodDays: 1, remaining: 9 }).success).toBe(true);
    expect(Object.keys(result.recruiters[0]!).sort()).toEqual(["company", "linkLabel", "location", "name", "recruitsFor", "title", "url"]);
    expect(JSON.stringify(result)).not.toMatch(/workHistory|educationHistory|highlights|entities|publishedDate|image/);
  });

  it("ignores malformed results", () => {
    const result = rankPeopleSuggestions([{ source: "recruiters", result: null }, { source: "recruiters", result: "x" }, { source: "recruiters", result: { url: 5 } }], ctx());
    expect(result).toMatchObject({ recruiters: [], hiringTeam: [], school: [], hiddenCount: 0 });
  });

  it("company: the name from the person's own matching work entry, not the job's; omitted when missing", () => {
    const result = rankPeopleSuggestions(
      at(
        "recruiters",
        recruiterAt("Own Name", "Recruiter", "Microsoft Corporation"),
        { name: "No Company", headline: "Recruiter", work: [{ title: "Recruiter", company: "Microsoft" }] },
      ),
      ctx({ company: "Microsoft" }),
    );
    expect(result.recruiters.find((p) => p.name === "Own Name")!.company).toBe("Microsoft Corporation");
    expect(result.recruiters.find((p) => p.name === "No Company")!.company).toBe("Microsoft");
    const missing = rankPeopleSuggestions(
      [{ source: "recruiters", result: { ...raw(recruiterAt("Blank")), entities: [{ properties: { name: "Blank", workHistory: [{ title: "Recruiter", company: { name: "Microsoft" } }] } }] } }],
      ctx(),
    );
    expect(missing.recruiters[0]!.company).toBe("Microsoft");
    expect(peopleSuggestionsSchema.safeParse({ ...missing, limit: 10, periodDays: 1, remaining: 1 }).success).toBe(true);
  });
});

describe("wording that follows the lookup settings", () => {
  it("daily, monthly, and every N days", () => {
    expect(lookupHelpText({ limit: 10, periodDays: 1 })).toBe("Searches public profiles. Uses 1 of your 10 daily lookups.");
    expect(lookupHelpText({ limit: 40, periodDays: 30 })).toBe("Searches public profiles. Uses 1 of your 40 monthly lookups.");
    expect(lookupHelpText({ limit: 15, periodDays: 7 })).toBe("Searches public profiles. Uses 1 of your 15 lookups every 7 days.");
  });
  it("what is left, and the limit message", () => {
    expect(lookupsLeftText(9, 1)).toBe("9 left today");
    expect(lookupsLeftText(3, 30)).toBe("3 left this month");
    expect(lookupsLeftText(2, 7)).toBe("2 left for these 7 days");
    expect(lookupLimitMessage({ limit: 10, periodDays: 1 })).toBe("You've used your 10 suggestions for today. Try again later.");
    expect(lookupLimitMessage({ limit: 40, periodDays: 30 })).toBe("You've used your 40 suggestions for this month. Try again later.");
    expect(lookupLimitMessage({ limit: 15, periodDays: 7 })).toBe("You've used your 15 suggestions for these 7 days. Try again later.");
    for (const t of [lookupHelpText({ limit: 1, periodDays: 2 }), lookupLimitMessage({ limit: 1, periodDays: 2 })]) expect(t).not.toMatch(/deadline/i);
  });
  it("the response carries the limit, its period and what is left", () => {
    const base = { recruiters: [], hiringTeam: [], school: [], hiddenCount: 0, smallTeam: true };
    expect(peopleSuggestionsSchema.safeParse({ ...base, limit: 40, periodDays: 30, remaining: 39 }).success).toBe(true);
    expect(peopleSuggestionsSchema.safeParse({ ...base, remainingToday: 9 }).success).toBe(false);
  });
});
