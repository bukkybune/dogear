import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  savedJobSuggestions,
  addJobUrlSchema,
  applicationMatchSchema,
  JOB_EXTRA_URLS_MAX,
  listApplicationsQuerySchema,
  cleanJobUrl,
  companiesMatch,
  createApplicationSchema,
  findJobMatch,
  normalizeCompany,
  normalizeTitle,
  siteName,
  tidyJobUrl,
  titleCloseness,
  updateStatusSchema,
  type MatchCandidate,
} from "./index";

// Property tests use random inputs. fast-check 5's assert returns a promise:
// every call is awaited, or a failure would surface only as a stray rejection
// after the test had passed. On a failure fast-check prints the seed and the
// counterexample (verbose); rerun one with FC_SEED=<seed>. A stress run:
//   FC_RUNS=20000 pnpm vitest run src/job-match.test.ts
// The shared package has no Node types; read the environment through globalThis.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
fc.configureGlobal({
  numRuns: Number(env.FC_RUNS ?? 100),
  verbose: fc.VerbosityLevel.Verbose,
  ...(env.FC_SEED !== undefined && { seed: Number(env.FC_SEED) }),
});

describe("cleanJobUrl (the match key)", () => {
  it.each([
    // Generic: fragment, trailing slash, tracking parameters, www, http.
    ["http://www.Example.com/careers/123/?utm_source=x&utm_medium=y#apply", "https://example.com/careers/123"],
    ["https://example.com/jobs?id=7&ref=feed&gclid=abc", "https://example.com/jobs?id=7"],
    ["https://example.com/jobs?b=2&a=1", "https://example.com/jobs?a=1&b=2"],
    ["https://example.com/", "https://example.com"],
    // Greenhouse: both hosts are the same board; gh_src is tracking.
    ["https://boards.greenhouse.io/acme/jobs/123?gh_src=abc&utm_source=linkedin", "https://greenhouse.io/acme/jobs/123"],
    ["https://job-boards.greenhouse.io/acme/jobs/123/", "https://greenhouse.io/acme/jobs/123"],
    // A company site with an embedded Greenhouse board keeps gh_jid.
    ["https://acme.com/careers?gh_jid=4567&gh_src=x", "https://acme.com/careers?gh_jid=4567"],
    // LinkedIn: one form for the view page, slugged view pages and search pages.
    ["https://www.linkedin.com/jobs/view/3901234567/?refId=abc&trackingId=xyz", "https://linkedin.com/jobs/view/3901234567"],
    ["https://www.linkedin.com/jobs/view/software-engineer-at-acme-3901234567", "https://linkedin.com/jobs/view/3901234567"],
    ["https://www.linkedin.com/jobs/search/?currentJobId=3901234567&keywords=swe", "https://linkedin.com/jobs/view/3901234567"],
    ["https://www.linkedin.com/jobs/collections/recommended/?currentJobId=3901234567", "https://linkedin.com/jobs/view/3901234567"],
    // Indeed: only jk identifies the job; a search page's vjk is the same id.
    ["https://www.indeed.com/viewjob?jk=abc123&from=serp&tk=1x", "https://indeed.com/viewjob?jk=abc123"],
    ["https://www.indeed.com/jobs?q=engineer&l=Austin&vjk=abc123", "https://indeed.com/viewjob?jk=abc123"],
    ["https://ca.indeed.com/viewjob?jk=abc123", "https://ca.indeed.com/viewjob?jk=abc123"],
    // Lever: the path is the job; /apply is the same job; all parameters are tracking.
    ["https://jobs.lever.co/acme/0b1c2d3e-aaaa-bbbb-cccc-1234567890ab/apply?lever-source=LinkedIn", "https://jobs.lever.co/acme/0b1c2d3e-aaaa-bbbb-cccc-1234567890ab"],
    // Workday: the id is in the path; locale prefix, /apply and parameters dropped.
    ["https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Austin-TX/Software-Engineer_R12345?source=LinkedIn", "https://acme.wd5.myworkdayjobs.com/Careers/job/Austin-TX/Software-Engineer_R12345"],
    ["https://acme.wd5.myworkdayjobs.com/Careers/job/Austin-TX/Software-Engineer_R12345/apply", "https://acme.wd5.myworkdayjobs.com/Careers/job/Austin-TX/Software-Engineer_R12345"],
    // Handshake: one id across school subdomains.
    ["https://app.joinhandshake.com/stu/postings/9876543?ref=email", "https://joinhandshake.com/jobs/9876543"],
    ["https://utexas.joinhandshake.com/jobs/9876543/share_preview", "https://joinhandshake.com/jobs/9876543"],
  ])("%s", (raw, key) => {
    expect(cleanJobUrl(raw)).toBe(key);
  });

  it("keeps parameters it does not know (a missed match beats a wrong one)", () => {
    expect(cleanJobUrl("https://acme.com/job?posting=12")).toBe("https://acme.com/job?posting=12");
    expect(cleanJobUrl("https://acme.com/job?posting=12")).not.toBe(cleanJobUrl("https://acme.com/job?posting=13"));
  });

  it("different Indeed jobs never share a key", () => {
    expect(cleanJobUrl("https://www.indeed.com/viewjob?jk=abc123")).not.toBe(
      cleanJobUrl("https://www.indeed.com/viewjob?jk=def456"),
    );
  });

  it.each(["", "not a link", "javascript:alert(1)", "ftp://example.com/x", "chrome://newtab"])(
    "returns null for %j",
    (raw) => expect(cleanJobUrl(raw)).toBeNull(),
  );

  it("is stable: cleaning a key again gives the same key, and it never throws", async () => {
    await fc.assert(
      fc.property(fc.webUrl({ withQueryParameters: true, withFragments: true }), (url) => {
        const key = cleanJobUrl(url);
        if (key !== null) expect(cleanJobUrl(key)).toBe(key);
      }),
    );
    await fc.assert(fc.property(fc.string(), (s) => void cleanJobUrl(s)));
  });

  it("tracking parameters never change the key", async () => {
    await fc.assert(
      fc.property(
        fc.webUrl(),
        fc.constantFrom("utm_source", "utm_campaign", "gclid", "fbclid", "trackingId", "refId", "gh_src"),
        fc.stringMatching(/^[a-z0-9]{1,8}$/),
        (url, param, value) => {
          const u = new URL(url);
          u.searchParams.append(param, value);
          expect(cleanJobUrl(u.toString())).toBe(cleanJobUrl(url));
        },
      ),
    );
  });
});

describe("tidyJobUrl (the link that is saved)", () => {
  it.each([
    ["https://www.linkedin.com/jobs/view/3901234567/?refId=abc&trackingId=xyz", "https://www.linkedin.com/jobs/view/3901234567/"],
    ["https://www.linkedin.com/jobs/search/?currentJobId=3901234567&keywords=swe", "https://www.linkedin.com/jobs/view/3901234567/"],
    ["https://www.indeed.com/jobs?q=engineer&vjk=abc123", "https://www.indeed.com/viewjob?jk=abc123"],
    ["https://boards.greenhouse.io/acme/jobs/123?gh_src=abc#app", "https://boards.greenhouse.io/acme/jobs/123"],
    ["https://acme.com/careers/123?utm_source=x&team=eng", "https://acme.com/careers/123?team=eng"],
  ])("%s", (raw, saved) => {
    expect(tidyJobUrl(raw)).toBe(saved);
  });

  it("is a real link with the same match key", async () => {
    await fc.assert(
      fc.property(fc.webUrl({ withQueryParameters: true, withFragments: true }), (url) => {
        const saved = tidyJobUrl(url);
        if (saved === null) return;
        expect(new URL(saved).protocol).toMatch(/^https?:$/);
        expect(cleanJobUrl(saved)).toBe(cleanJobUrl(url));
      }),
    );
  });

  it("returns null for pages that are not web pages", () => {
    expect(tidyJobUrl("chrome://extensions")).toBeNull();
    expect(tidyJobUrl("about:blank")).toBeNull();
  });
});

describe("siteName", () => {
  it.each([
    ["https://www.linkedin.com/jobs/view/1", "LinkedIn"],
    ["https://ca.indeed.com/viewjob?jk=1", "Indeed"],
    ["https://app.joinhandshake.com/jobs/1", "Handshake"],
    ["https://job-boards.greenhouse.io/acme/jobs/1", "Greenhouse"],
    ["https://jobs.lever.co/acme/x", "Lever"],
    ["https://acme.wd1.myworkdayjobs.com/x", "Workday"],
    ["https://www.glassdoor.com/job-listing/x", "Other"],
    ["https://careers.acme.com/jobs/1", "Company site"],
    ["chrome://newtab", "Other"],
  ])("%s → %s", (url, site) => {
    expect(siteName(url)).toBe(site);
  });
});

describe("normalizing company and title", () => {
  it.each([
    ["Acme, Inc.", "acme"],
    ["ACME Corporation", "acme"],
    ["The Acme Co.", "acme"],
    ["Acme Health", "acme health"],
    ["Société Générale S.A.", "societe generale"],
    ["Procter & Gamble", "procter and gamble"],
  ])("company %j → %j", (raw, normal) => expect(normalizeCompany(raw)).toBe(normal));

  it("companies match only when equal after normalizing", () => {
    expect(companiesMatch("Acme, Inc.", "acme")).toBe(true);
    expect(companiesMatch("Acme Health", "Acme")).toBe(false);
    expect(companiesMatch("", "")).toBe(false);
    expect(companiesMatch("Inc.", "LLC")).toBe(false);
  });

  it.each([
    ["Sr. Software Engineer (Remote)", ["senior", "software", "engineer"]],
    ["Software Eng II – Payments", ["software", "engineer", "2", "payments"]],
    ["Jr Data Analyst [Contract]", ["junior", "data", "analyst"]],
  ])("title %j", (raw, words) => expect(normalizeTitle(raw)).toEqual(words));
});

describe("titleCloseness", () => {
  it("is 1 for the same title written differently", () => {
    expect(titleCloseness("Sr. Software Engineer (Remote)", "Senior Software Engineer")).toBe(1);
  });
  it("is 0 when the levels differ", () => {
    expect(titleCloseness("Software Engineer II", "Software Engineer")).toBe(0);
    expect(titleCloseness("Senior Software Engineer", "Staff Software Engineer")).toBe(0);
    expect(titleCloseness("Software Engineer Intern", "Software Engineer")).toBe(0);
  });
  it("is the share of words in common", () => {
    expect(titleCloseness("Software Engineer, Backend", "Software Engineer, Frontend")).toBe(0.5);
    expect(titleCloseness("Backend Software Engineer Payments Platform", "Backend Software Engineer Payments")).toBe(0.8);
  });
});

describe("findJobMatch", () => {
  const job = (id: string, company: string, roleTitle: string, jobUrl: string | null = null): MatchCandidate => ({
    id,
    company,
    roleTitle,
    jobUrl,
  });

  it("1. matches the same Greenhouse job through tracking parameters", () => {
    const saved = [job("a", "Acme", "Backend engineer", "https://boards.greenhouse.io/acme/jobs/123/")];
    expect(
      findJobMatch(saved, { url: "https://boards.greenhouse.io/acme/jobs/123?gh_src=x&utm_source=li" }),
    ).toEqual({ kind: "link", id: "a" });
  });

  it("2. matches a LinkedIn search page to the saved job view link", () => {
    const saved = [job("a", "Acme", "SWE", "https://www.linkedin.com/jobs/view/3901234567/?trackingId=abc")];
    expect(
      findJobMatch(saved, { url: "https://www.linkedin.com/jobs/search/?currentJobId=3901234567&keywords=swe" }),
    ).toEqual({ kind: "link", id: "a" });
  });

  it("3. never matches a different Indeed job by link", () => {
    const saved = [job("a", "Acme", "SWE", "https://www.indeed.com/viewjob?jk=abc123")];
    expect(findJobMatch(saved, { url: "https://www.indeed.com/viewjob?jk=def456" })).toBeNull();
  });

  it("4. suggests a job saved by hand with the same company and a close title", () => {
    const saved = [job("a", "Acme", "Senior Software Engineer")];
    expect(
      findJobMatch(saved, {
        url: "https://jobs.lever.co/acme/x",
        company: "Acme, Inc.",
        roleTitle: "Sr. Software Engineer (Remote)",
      }),
    ).toEqual({ kind: "similar", id: "a" });
  });

  it("4b. also suggests a saved job that has a different link", () => {
    const saved = [job("a", "Acme", "Senior Software Engineer", "https://acme.com/careers/77")];
    expect(
      findJobMatch(saved, { url: "https://jobs.lever.co/acme/x", company: "Acme", roleTitle: "Senior Software Engineer" }),
    ).toEqual({ kind: "similar", id: "a" });
  });

  it("5. does not suggest a different level, company, or team", () => {
    const page = { url: "https://jobs.lever.co/acme/x" };
    expect(findJobMatch([job("a", "Acme", "Software Engineer")], { ...page, company: "Acme", roleTitle: "Software Engineer II" })).toBeNull();
    expect(findJobMatch([job("a", "Acme", "Software Engineer")], { ...page, company: "Acme Health", roleTitle: "Software Engineer" })).toBeNull();
    expect(
      findJobMatch([job("a", "Acme", "Software Engineer, Backend")], { ...page, company: "Acme", roleTitle: "Software Engineer, Frontend" }),
    ).toBeNull();
  });

  it("does not suggest anything without both a company and a title", () => {
    const saved = [job("a", "Acme", "Software Engineer")];
    expect(findJobMatch(saved, { url: "https://x.com/1", company: "Acme" })).toBeNull();
    expect(findJobMatch(saved, { url: "https://x.com/1", roleTitle: "Software Engineer" })).toBeNull();
  });

  it("suggests nothing when two saved jobs are equally close", () => {
    const saved = [job("a", "Acme", "Software Engineer"), job("b", "Acme Inc", "Software Engineer")];
    expect(findJobMatch(saved, { url: "https://x.com/1", company: "Acme", roleTitle: "Software Engineer" })).toBeNull();
  });

  it("picks the closest title when one is clearly closer", () => {
    const saved = [
      job("a", "Acme", "Backend Software Engineer Payments"),
      job("b", "Acme", "Backend Software Engineer Payments Platform"),
    ];
    expect(
      findJobMatch(saved, { url: "https://x.com/1", company: "Acme", roleTitle: "Backend Software Engineer Payments Platform" }),
    ).toEqual({ kind: "similar", id: "b" });
  });

  it("a link match wins over a similar one, and the first listed wins among link matches", () => {
    const saved = [
      job("a", "Acme", "Software Engineer"),
      job("b", "Other", "Other", "https://acme.com/jobs/1"),
      job("c", "Other", "Other", "https://acme.com/jobs/1?utm_source=x"),
    ];
    expect(
      findJobMatch(saved, { url: "https://acme.com/jobs/1/", company: "Acme", roleTitle: "Software Engineer" }),
    ).toEqual({ kind: "link", id: "b" });
  });
});

describe("schemas", () => {
  it("the match body is strict and limited", () => {
    expect(applicationMatchSchema.safeParse({ url: "https://acme.com/1" }).success).toBe(true);
    expect(applicationMatchSchema.safeParse({ url: "https://acme.com/1", company: "", roleTitle: "" }).success).toBe(true);
    expect(applicationMatchSchema.safeParse({ url: "https://acme.com/1", userId: "x" }).success).toBe(false);
    expect(applicationMatchSchema.safeParse({ url: "javascript:alert(1)" }).success).toBe(false);
    expect(applicationMatchSchema.safeParse({}).success).toBe(false);
    expect(applicationMatchSchema.safeParse({ url: "https://acme.com/1", company: "a".repeat(201) }).success).toBe(false);
  });

  it("via is manual or extension on create and status changes, never email", () => {
    const base = { company: "Acme", roleTitle: "SWE" };
    expect(createApplicationSchema.parse(base).via).toBe("manual");
    expect(createApplicationSchema.parse({ ...base, via: "extension" }).via).toBe("extension");
    expect(createApplicationSchema.safeParse({ ...base, via: "email" }).success).toBe(false);
    expect(updateStatusSchema.parse({ status: "applied" }).via).toBe("manual");
    expect(updateStatusSchema.parse({ status: "applied", via: "extension" }).via).toBe("extension");
    expect(updateStatusSchema.safeParse({ status: "applied", via: "email" }).success).toBe(false);
  });
});

// Fix round 1: extra addresses (an apply form on another address or site).
describe("findJobMatch with a job's extra addresses", () => {
  const job = (id: string, jobUrl: string | null, extraUrls: string[] = []) => ({ id, company: "Acme", roleTitle: "Analyst", jobUrl, extraUrls });

  it("a page whose address is one of a job's extra addresses is that job (a link match)", () => {
    const jobs = [job("a", "https://www.linkedin.com/jobs/view/1/", ["https://acme.wd1.myworkdayjobs.com/careers/job/Analyst_R1/apply"])];
    expect(findJobMatch(jobs, { url: "https://acme.wd1.myworkdayjobs.com/careers/job/Analyst_R1/apply?utm_source=x#top" })).toEqual({ kind: "link", id: "a" });
  });

  it("compares canonical keys: tracking parameters, fragment and trailing slash do not matter", () => {
    const jobs = [job("a", null, ["https://careers.acme.com/apply/42?step=1"])];
    expect(findJobMatch(jobs, { url: "https://www.careers.acme.com/apply/42/?step=1&utm_medium=email#form" })).toEqual({ kind: "link", id: "a" });
    expect(findJobMatch(jobs, { url: "https://careers.acme.com/apply/43?step=1" })).toBeNull();
  });

  it("a job without extra addresses still matches on its link", () => {
    expect(findJobMatch([{ id: "a", company: "Acme", roleTitle: "Analyst", jobUrl: "https://acme.com/jobs/1" }], { url: "https://acme.com/jobs/1" })).toEqual({ kind: "link", id: "a" });
  });
});

describe("addJobUrlSchema and the list's status filter", () => {
  it("accepts only an http(s) address up to 2048 characters, and nothing else in the body", () => {
    expect(addJobUrlSchema.safeParse({ url: "https://acme.com/apply" }).success).toBe(true);
    expect(addJobUrlSchema.safeParse({ url: "javascript:alert(1)" }).success).toBe(false);
    expect(addJobUrlSchema.safeParse({ url: "ftp://acme.com/x" }).success).toBe(false);
    expect(addJobUrlSchema.safeParse({ url: `https://acme.com/${"a".repeat(2048)}` }).success).toBe(false);
    expect(addJobUrlSchema.safeParse({ url: "https://acme.com/apply", userId: "x" }).success).toBe(false);
    expect(addJobUrlSchema.safeParse({}).success).toBe(false);
  });

  it("the list takes an optional status (a known one only)", () => {
    expect(listApplicationsQuerySchema.parse({ status: "saved" }).status).toBe("saved");
    expect(listApplicationsQuerySchema.parse({}).status).toBeUndefined();
    expect(listApplicationsQuerySchema.safeParse({ status: "nope" }).success).toBe(false);
  });

  it("at most 10 extra addresses per job", () => {
    expect(JOB_EXTRA_URLS_MAX).toBe(10);
  });
});

describe("savedJobSuggestions (Is this one of your saved jobs?)", () => {
  const job = (id: string, company: string, roleTitle: string, createdAt = "2026-12-01T00:00:00.000Z") => ({ id, company, roleTitle, createdAt });
  const ids = (list: { id: string }[]) => list.map((j) => j.id);

  it("the same title at another company is never suggested", () => {
    const saved = [
      job("a", "Fabrikam Health", "Software Engineer"),
      job("b", "Northwind", "Software Engineer"),
      job("c", "Tailspin Electronics", "Engineer"),
      job("d", "Harlow Manufacturing", "Software Engineering"),
    ];
    expect(savedJobSuggestions(saved, { company: "Contoso", roleTitle: "Software Engineering, CoreAI" })).toEqual([]);
    expect(savedJobSuggestions(saved, { company: "Contoso", roleTitle: "Software Engineer" })).toEqual([]);
  });

  it("the same company with a similar title is suggested; a different title at that company is not", () => {
    const saved = [job("a", "Contoso Corporation", "Software Engineer, CoreAI"), job("b", "Contoso", "Product Designer")];
    expect(ids(savedJobSuggestions(saved, { company: "contoso", roleTitle: "Software Engineer" }))).toEqual(["a"]);
  });

  it("companies compare after case, punctuation and endings like Inc, Corp, LLC and US", () => {
    const saved = [job("a", "Acme, Inc.", "Data Engineer"), job("b", "ACME LLC", "Data Engineer"), job("c", "Acme Corp.", "Data Engineer"), job("d", "Acme US", "Data Engineer")];
    expect(ids(savedJobSuggestions(saved, { company: "acme", roleTitle: "Data Engineer" })).sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("level words must agree (Engineer vs Engineer II)", () => {
    expect(savedJobSuggestions([job("a", "Acme", "Software Engineer II")], { company: "Acme", roleTitle: "Software Engineer" })).toEqual([]);
  });

  it("no company or no title read from the page: nothing", () => {
    const saved = [job("a", "Acme", "Data Engineer")];
    expect(savedJobSuggestions(saved, { company: "", roleTitle: "Data Engineer" })).toEqual([]);
    expect(savedJobSuggestions(saved, { company: "  ", roleTitle: "Data Engineer" })).toEqual([]);
    expect(savedJobSuggestions(saved, { company: null, roleTitle: "Data Engineer" })).toEqual([]);
    expect(savedJobSuggestions(saved, { company: "Acme", roleTitle: "" })).toEqual([]);
  });

  it("closest title first, then newest created", () => {
    const saved = [
      job("old", "Acme", "Data Engineer, Payments", "2026-12-01T00:00:00.000Z"),
      job("new", "Acme", "Senior Data Engineer", "2026-12-05T00:00:00.000Z"),
      job("exact", "Acme", "Data Engineer", "2026-11-01T00:00:00.000Z"),
      job("near", "Acme", "Data Platform Engineer", "2026-12-09T00:00:00.000Z"),
    ];
    // "Senior" is a level word: not suggested for "Data Engineer".
    expect(ids(savedJobSuggestions(saved, { company: "Acme", roleTitle: "Data Engineer" }))).toEqual(["exact", "near", "old"]);
  });
});
