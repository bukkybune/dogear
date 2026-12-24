// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { extractJob, readJobPage, type RawPage } from "./read-page";

function page(head: string, title = "") {
  document.head.innerHTML = head;
  document.title = title;
}
afterEach(() => page(""));

const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const DESCRIPTION = "<p>Secret team plans and the whole job description.</p>";

describe("readJobPage (runs inside the tab)", () => {
  it("reads a JSON-LD JobPosting and never returns its description", () => {
    page(
      ld({
        "@context": "https://schema.org",
        "@type": "JobPosting",
        title: "Backend Engineer",
        description: DESCRIPTION,
        hiringOrganization: { "@type": "Organization", name: "Acme" },
      }),
    );
    const raw = readJobPage();
    expect(raw.jsonLd).toEqual({ title: "Backend Engineer", company: "Acme" });
    expect(JSON.stringify(raw)).not.toContain("Secret team plans");
  });

  it("finds a posting in an array, in @graph, and with a list of types", () => {
    page(ld([{ "@type": "WebSite" }, { "@type": "JobPosting", title: "A", hiringOrganization: "Acme" }]));
    expect(readJobPage().jsonLd).toEqual({ title: "A", company: "Acme" });
    page(ld({ "@graph": [{ "@type": "Organization" }, { "@type": ["JobPosting"], title: "B", hiringOrganization: [{ name: "Beta" }] }] }));
    expect(readJobPage().jsonLd).toEqual({ title: "B", company: "Beta" });
  });

  it("skips broken JSON-LD and reads the next one", () => {
    page(`<script type="application/ld+json">{not json</script>${ld({ "@type": "JobPosting", title: "C" })}`);
    expect(readJobPage().jsonLd).toEqual({ title: "C", company: "" });
  });

  it("reads Open Graph and the page title", () => {
    page(`<meta property="og:title" content="Designer"><meta property="og:site_name" content="Acme Careers">`, "Designer | Acme");
    expect(readJobPage()).toMatchObject({ jsonLd: null, ogTitle: "Designer", ogSiteName: "Acme Careers", docTitle: "Designer | Acme" });
  });

  it("cuts long values", () => {
    page(ld({ "@type": "JobPosting", title: "x".repeat(5000) }));
    expect(readJobPage().jsonLd?.title.length).toBeLessThanOrEqual(300);
  });

  it("is self-contained, so Chrome can run it in the page", () => {
    // executeScript sends the function's source text; it cannot use imports
    // or anything outside its own body.
    const source = readJobPage.toString();
    expect(source).not.toMatch(/\bimport\b|require\(|__vite|_extract/);
    expect(() => new Function(`return (${source})()`)()).not.toThrow();
  });
});

const raw = (over: Partial<RawPage>): RawPage => ({
  url: "https://example.com/job",
  jsonLd: null,
  ogTitle: "",
  ogSiteName: "",
  docTitle: "",
  ...over,
});

describe("extractJob", () => {
  it("prefers JSON-LD", () => {
    expect(
      extractJob(raw({ jsonLd: { title: "Backend &amp; Infra Engineer", company: "Acme" }, ogTitle: "Other" }), "https://boards.greenhouse.io/acme/jobs/1"),
    ).toEqual({ url: "https://boards.greenhouse.io/acme/jobs/1", title: "Backend & Infra Engineer", company: "Acme" });
  });

  it("splits a LinkedIn title", () => {
    const url = "https://www.linkedin.com/jobs/view/3901234567/";
    expect(extractJob(raw({ ogTitle: "Acme hiring Software Engineer in Austin, TX | LinkedIn" }), url)).toMatchObject({
      title: "Software Engineer",
      company: "Acme",
    });
    expect(extractJob(raw({ docTitle: "Software Engineer | Acme | LinkedIn" }), url)).toMatchObject({
      title: "Software Engineer",
      company: "Acme",
    });
  });

  it("splits the LinkedIn guest page title (seen 2026-12-23)", () => {
    const title = "Software Development Engineer, AWS IAM at Amazon Web Services (AWS) — Seattle, WA | LinkedIn Jobs";
    expect(extractJob(raw({ ogTitle: title, docTitle: title }), "https://www.linkedin.com/jobs/view/4455904267/")).toMatchObject({
      title: "Software Development Engineer, AWS IAM",
      company: "Amazon Web Services (AWS)",
    });
  });

  it("never takes a LinkedIn or Indeed page title that is not a job", () => {
    expect(
      extractJob(raw({ ogTitle: "LinkedIn: Log In or Sign Up", docTitle: "LinkedIn: Log In or Sign Up" }), "https://www.linkedin.com/"),
    ).toMatchObject({ title: "", company: "" });
    expect(extractJob(raw({ docTitle: "(3) Software Engineer Jobs | LinkedIn" }), "https://www.linkedin.com/jobs/search/?keywords=x")).toMatchObject({
      title: "",
      company: "",
    });
    expect(extractJob(raw({ docTitle: "Job Search | Indeed" }), "https://www.indeed.com/jobs?q=x")).toMatchObject({ title: "", company: "" });
  });

  it("splits the Greenhouse page title (no JSON-LD on job-boards pages, seen 2026-12-23)", () => {
    expect(
      extractJob(
        raw({ ogTitle: "Account Executive, Netherlands Public Sector", docTitle: "Job Application for Account Executive, Netherlands Public Sector at GitLab" }),
        "https://job-boards.greenhouse.io/gitlab/jobs/8985068002",
      ),
    ).toMatchObject({ title: "Account Executive, Netherlands Public Sector", company: "GitLab" });
  });

  it("splits an Indeed title", () => {
    expect(
      extractJob(raw({ docTitle: "Software Engineer - Acme - Austin, TX - Indeed.com" }), "https://www.indeed.com/viewjob?jk=1"),
    ).toMatchObject({ title: "Software Engineer", company: "Acme" });
  });

  it("uses og:site_name as the company only on a company site", () => {
    expect(extractJob(raw({ ogTitle: "Designer", ogSiteName: "Acme Careers" }), "https://careers.acme.com/1")).toMatchObject({
      title: "Designer",
      company: "Acme",
    });
    expect(
      extractJob(raw({ ogTitle: "Designer", ogSiteName: "Greenhouse" }), "https://job-boards.greenhouse.io/acme/jobs/1"),
    ).toMatchObject({ title: "Designer", company: "" });
  });

  it("falls back to the page title for the title, never guessing a company", () => {
    expect(extractJob(raw({ docTitle: "Data Analyst at Acme" }), "https://acme.example/jobs/1")).toEqual({
      url: "https://acme.example/jobs/1",
      title: "Data Analyst at Acme",
      company: "",
    });
  });

  it("leaves everything empty when nothing is usable", () => {
    expect(extractJob(raw({}), "https://acme.example/")).toEqual({ url: "https://acme.example/", title: "", company: "" });
    expect(extractJob(null, "chrome://newtab/")).toEqual({ url: null, title: "", company: "" });
  });

  it("leaves Dogear's own pages and chrome:// pages empty", () => {
    const own = ["http://localhost:5173", "https://dogear.example"];
    const tracker = raw({ docTitle: "Dogear", ogTitle: "Dogear" });
    expect(extractJob(tracker, "http://localhost:5173/tracker/abc", own)).toEqual({ url: null, title: "", company: "" });
    expect(extractJob(tracker, "https://dogear.example/calendar", own)).toEqual({ url: null, title: "", company: "" });
    expect(extractJob(raw({ docTitle: "Extensions" }), "chrome://extensions/", own)).toEqual({ url: null, title: "", company: "" });
    // Another site on localhost is not Dogear.
    expect(extractJob(raw({ docTitle: "Job" }), "http://localhost:8080/job", own).title).toBe("Job");
  });

  it("cuts fields to the API's limits", () => {
    const out = extractJob(raw({ jsonLd: { title: "t".repeat(300), company: "c".repeat(300) } }), "https://x.example/");
    expect(out.title).toHaveLength(200);
    expect(out.company).toHaveLength(200);
  });
});
