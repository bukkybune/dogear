// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { extractJob, JOB_PLATFORMS, readJobPage, type PageRead, type ReadOptions } from "./read-page";

// Tiny made-up pages, one signal at a time. happy-dom has no layout, so the
// reader falls back to tag sizes (h1 > h2 > h3) and style rules for size.
// "Jobly" is a made-up job board.
const PLATFORMS = ["Jobly"];
const COMPANY_SITE = "https://careers.acme.example/jobs/42";
const BOARD = "https://www.jobly.example/jobs/42";

function page(body: string, { title = "", head = "" } = {}) {
  document.head.innerHTML = head;
  document.title = title;
  document.body.innerHTML = body;
}
afterEach(() => page(""));

const read = (options: Partial<ReadOptions> = {}) =>
  readJobPage({ platforms: PLATFORMS, pageUrl: BOARD, waitForDetails: false, ...options }) as Promise<PageRead>;
const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const og = (property: string, content: string) => `<meta property="${property}" content="${content}">`;
const DESCRIPTION = "Secret team plans and the whole job description.";

describe("readJobPage: privacy and shape", () => {
  it("returns only a title, a company, the link and short suggestions; never the description", async () => {
    page(`<main><h1>Backend Engineer</h1><p>${DESCRIPTION}</p></main>`, {
      head: ld({ "@type": "JobPosting", title: "Backend Engineer", description: DESCRIPTION, hiringOrganization: { name: "Acme" } }),
    });
    const result = await read();
    expect(Object.keys(result).sort()).toEqual(["company", "companyPageUrl", "companySuggestions", "title", "titleSuggestions", "url"]);
    expect(result).toMatchObject({ title: "Backend Engineer", company: "Acme", url: BOARD });
    expect(JSON.stringify(result)).not.toContain("Secret team plans");
  });

  it("is self-contained, so Chrome can run it in the page with JSON options", async () => {
    const source = readJobPage.toString();
    expect(source).not.toMatch(/\bimport\b|require\(|__vite|_extract/);
    page(`<main><h1>Designer</h1></main>`, { title: "Designer | Acme" });
    const result = await new Function(`return (${source})(${JSON.stringify({ platforms: PLATFORMS, pageUrl: COMPANY_SITE })})`)();
    expect(result).toMatchObject({ title: "Designer", company: "Acme" });
  });

  it("keeps suggestions to 3 and every string to 200 characters", async () => {
    page(`<main>${["Alpha", "Bravo", "Charlie", "Delta"].map((t) => `<h2>${t} ${"x".repeat(300)}</h2>`).join("")}</main>`);
    const result = await read();
    expect(result.titleSuggestions.length).toBeLessThanOrEqual(3);
    for (const s of [...result.titleSuggestions, result.title]) expect(s.length).toBeLessThanOrEqual(200);
  });
});

describe("readJobPage: job title", () => {
  it("takes the main heading the tab title confirms", async () => {
    page(`<main><h2>Overview</h2><h1>Backend Engineer</h1></main>`, { title: "Backend Engineer | Acme" });
    expect((await read()).title).toBe("Backend Engineer");
  });

  it("lets the tab title extend the heading across dashes", async () => {
    page(`<main><h1>Software Engineer</h1></main>`, { title: "Software Engineer – AI Training (Remote) | Acme" });
    expect((await read()).title).toBe("Software Engineer – AI Training (Remote)");
  });

  it("never extends across a pipe: what follows is a site or company", async () => {
    page(`<main><h1>Security Researcher</h1></main>`, { title: "Security Researcher | Acme | Jobly" });
    expect((await read()).title).toBe("Security Researcher");
  });

  it("drops a trailing id, place and site name from the tab title", async () => {
    page(`<main><h1>Engineer 2027</h1></main>`, { title: "Engineer 2027 - 146407 - Austin, TX - Acme" });
    expect((await read()).title).toBe("Engineer 2027");
  });

  it("drops 'Job Application for … at <company>' wording", async () => {
    page(`<main><h1>Data Analyst</h1></main>`, { title: "Job Application for Data Analyst at Globex" });
    expect(await read()).toMatchObject({ title: "Data Analyst", company: "Globex" });
  });

  it("uses the JSON-LD title when no heading matches", async () => {
    page(`<main><h1>Join our team</h1><h1>We are growing</h1></main>`, { head: ld({ "@type": "JobPosting", title: "QA Lead" }) });
    expect((await read()).title).toBe("QA Lead");
  });

  it("takes a heading that clearly stands out, even without a tab title", async () => {
    page(`<main><h1>Platform Engineer</h1><h3>What you will do</h3></main>`);
    expect((await read()).title).toBe("Platform Engineer");
  });

  it("counts large short text as a heading (a styled paragraph)", async () => {
    page(`<style>.big { font-size: 28px }</style><main><p class="big">Support Engineer</p><p>Body text.</p></main>`, {
      title: "Support Engineer | Acme",
    });
    expect((await read()).title).toBe("Support Engineer");
  });

  it("ignores navigation, footers, side panels, dialogs and hidden headings", async () => {
    page(
      `<nav><h1>Product Manager</h1></nav><aside><h1>Product Manager</h1></aside><footer><h1>Product Manager</h1></footer>` +
        `<dialog open><h1>Product Manager</h1></dialog><main><h1 hidden>Product Manager</h1><h1 style="display:none">Product Manager</h1></main>`,
      { title: "Product Manager | Acme" },
    );
    const result = await read();
    expect(result.title).toBe("");
    // Unconfirmed by anything visible: only a suggestion.
    expect(result.titleSuggestions).toContain("Product Manager");
  });

  it("never takes page furniture or the company name as the title", async () => {
    page(`<main><h1>Acme</h1><h2>Apply now</h2><h2>About the job</h2></main>`, { head: og("og:site_name", "Acme") });
    expect((await read()).title).toBe("");
  });

  it("never suggests the company's name as the title", async () => {
    page(`<main><h2>Engineering</h2><h2>Sales</h2></main>`, { title: "Globex Corporation", head: og("og:site_name", "Globex Corporation") });
    const result = await read();
    expect(result.title).toBe("");
    expect(result.titleSuggestions).not.toContain("Globex Corporation");
  });

  it("several job postings in the data mean a list: no title", async () => {
    page(`<main><h1>Engineer</h1></main>`, { head: ld([{ "@type": "JobPosting", title: "A" }, { "@type": "JobPosting", title: "B" }]) });
    expect((await read()).title).toBe("");
  });
});

describe("readJobPage: search results and list-plus-detail pages", () => {
  const cards = (titles: string[]) => titles.map((t) => `<li><h3>${t}</h3></li>`).join("");

  it("a search results page has no single job: the title stays empty", async () => {
    page(`<main><h1>50 Engineer Jobs in Austin, TX</h1><ul>${cards(["Data Engineer", "QA Engineer", "Web Engineer"])}</ul></main>`, {
      title: "50 Engineer Jobs in Austin, TX | Jobly",
    });
    const result = await read();
    expect(result.title).toBe("");
    expect(result.titleSuggestions).toEqual([]);
  });

  it("with a job open beside the list: the visible job, not the search title", async () => {
    page(
      `<main><h1>Engineer jobs</h1><ul>${cards(["Data Engineer", "QA Engineer", "Web Engineer"])}</ul>` +
        `<section><div><h2>QA Engineer</h2><a href="/c/globex">Globex</a></div><p>${DESCRIPTION}</p></section></main>`,
      { title: "Engineer Jobs | Jobly", head: ld({ "@type": "JobPosting", title: "Search page" }) },
    );
    expect(await read()).toMatchObject({ title: "QA Engineer", company: "Globex" });
  });

  it("a category or company jobs page keeps the title empty but can name the company", async () => {
    page(`<main><h1>Cybersecurity</h1><h2>Overview</h2></main>`, {
      title: "Cybersecurity - Civilian Careers - Acme Space Agency",
      head: ld({ "@type": "JobPosting", title: "Cybersecurity - Civilian Careers - Acme Space Agency", hiringOrganization: "Acme Space Agency" }),
    });
    expect(await read()).toMatchObject({ title: "", company: "Acme Space Agency" });
    page(`<main><h2>Globex</h2><h3>Why join Globex</h3></main>`, { title: "Jobs at Globex | Jobly" });
    expect(await read()).toMatchObject({ title: "", company: "Globex" });
  });

  it("a sign-in wall fills nothing; the tab title is only a suggestion", async () => {
    page(`<dialog open><h1>Sign in</h1><input type="password"></dialog>`, {
      title: "Support Engineer",
      head: og("og:title", "| Acme Careers"),
    });
    const result = await read({ pageUrl: COMPANY_SITE });
    expect(result).toMatchObject({ title: "", company: "" });
    expect(result.titleSuggestions).toEqual(["Support Engineer"]);
    expect(result.companySuggestions).toEqual(["Acme"]);
  });
});

describe("readJobPage: company signals", () => {
  const job = `<main><h1>Backend Engineer</h1></main>`;

  it("structured job data (hiringOrganization)", async () => {
    page(job, { head: ld({ "@graph": [{ "@type": "Organization" }, { "@type": ["JobPosting"], title: "Backend Engineer", hiringOrganization: [{ name: "Beta Corp" }] }] }) });
    expect((await read()).company).toBe("Beta Corp");
  });

  it("'at <company>' in the tab title", async () => {
    page(job, { title: "Backend Engineer at Initech | Jobly" });
    expect((await read()).company).toBe("Initech");
  });

  it("an 'About <company>' heading", async () => {
    page(`<main><h1>Backend Engineer</h1><h2>About Hooli</h2><h2>About the role</h2></main>`);
    expect((await read()).company).toBe("Hooli");
  });

  it("a 'Company:' label, inline or next to its value", async () => {
    page(`${job}<p>Company: Vandelay Industries</p>`);
    expect((await read()).company).toBe("Vandelay Industries");
    page(`${job}<dl><dt>Employer</dt><dd>Wonka Ltd</dd></dl>`);
    expect((await read()).company).toBe("Wonka Ltd");
  });

  it("a logo's alt text, with the word logo removed, agreeing with a title part", async () => {
    page(`<main><img class="logo" alt="Umbrella logo"><h1>Backend Engineer</h1></main>`, { title: "Backend Engineer | Umbrella" });
    expect((await read()).company).toBe("Umbrella");
  });

  it("a short company link right by the heading, never a link inside a sentence", async () => {
    page(`<main><div><h1>Backend Engineer</h1><a href="/co">Soylent</a></div></main>`);
    expect((await read()).company).toBe("Soylent");
    page(`<main><div><h1>Backend Engineer</h1><p>Read about our <a href="/m">Mission</a> and how we work every day.</p></div></main>`);
    expect((await read()).company).toBe("");
  });

  it("the web address agrees with a title part, but only off job platforms", async () => {
    page(job, { title: "Backend Engineer | Acme" });
    expect((await read({ pageUrl: COMPANY_SITE })).company).toBe("Acme");
    // On a job board, the title part alone is not enough: a suggestion.
    const onBoard = await read({ pageUrl: BOARD });
    expect(onBoard.company).toBe("");
    expect(onBoard.companySuggestions).toEqual(["Acme"]);
  });

  it("a copyright line agrees with another signal but is never enough alone", async () => {
    page(`${job}<footer>© 2026 Stark Industries, Inc.</footer>`);
    expect(await read()).toMatchObject({ company: "", companySuggestions: [] });
    page(`${job}<footer>© 2026 Stark Industries, Inc.</footer>`, { title: "Backend Engineer | Stark Industries" });
    expect((await read()).company).toBe("Stark Industries");
  });

  it("the company saved before for this host", async () => {
    page(job);
    expect((await read({ knownCompany: "Massive Dynamic", pageUrl: COMPANY_SITE })).company).toBe("Massive Dynamic");
  });

  it("groups names that differ only in case, punctuation or endings like Inc", async () => {
    page(`<main><h1>Backend Engineer</h1><h2>About Acme, Inc.</h2></main>`, { title: "Backend Engineer | ACME" });
    expect((await read()).company).toBe("Acme, Inc.");
  });

  it("a platform name from site signals is never the employer; from job signals it can be", async () => {
    page(`${job}<footer>© 2026 Jobly Inc</footer>`, { title: "Backend Engineer | Jobly", head: og("og:site_name", "Jobly") });
    expect(await read()).toMatchObject({ company: "", companySuggestions: [] });
    // Jobly's own job posting, on its own board.
    page(job, { title: "Job Application for Backend Engineer at Jobly" });
    expect((await read()).company).toBe("Jobly");
  });

  it("uses the real platform list for well-known boards", async () => {
    page(job, { title: "Backend Engineer | LinkedIn", head: og("og:site_name", "LinkedIn") });
    expect((await readJobPage({ platforms: JOB_PLATFORMS, pageUrl: "https://www.linkedin.com/jobs/view/1/", waitForDetails: false })).company).toBe("");
  });

  it("low confidence: two names that disagree equally fill nothing and become suggestions", async () => {
    page(`<main><h1>Backend Engineer</h1><h2>About Hooli</h2><h2>About Pied Piper</h2></main>`);
    const result = await read();
    expect(result.company).toBe("");
    expect(result.companySuggestions.sort()).toEqual(["Hooli", "Pied Piper"]);
  });
});

describe("readJobPage: logo signals (weak: suggestions unless another signal agrees)", () => {
  const job = `<main><h1>Backend Engineer</h1></main>`;

  it("the logo image's file name, cleaned, becomes a suggestion", async () => {
    page(`<header><img src="/assets/acme-corp_logo@2x.a1b2c3d4.png" alt=""></header>${job}`);
    const result = await read();
    expect(result.company).toBe("");
    expect(result.companySuggestions).toEqual(["Acme Corp"]);
  });

  it("splits a joined name and drops sizes and generic words", async () => {
    page(`<header><img src="https://cdn.example/img/HooliBrand-header-200x60.svg"></header>${job}`);
    expect((await read()).companySuggestions).toEqual(["Hooli"]);
  });

  it("a file name with nothing but generic words, sizes or a hash gives nothing", async () => {
    page(`<header><img src="/size.jpg"><img class="logo" src="/static/logo-O35E636P.png" alt="Logo"></header>${job}`);
    expect(await read()).toMatchObject({ company: "", companySuggestions: [] });
  });

  it("the link the logo sits in, off job platforms, names the company by its host", async () => {
    page(`<header><a href="https://www.initech.example/"><img src="/x/mark.png" alt=""></a></header>${job}`);
    expect(await read()).toMatchObject({ company: "", companySuggestions: ["Initech"] });
  });

  it("a logo link to a job platform is ignored", async () => {
    page(`<header><a href="https://www.jobly.example/"><img class="logo" src="/a.png" alt=""></a></header>${job}`);
    expect(await read()).toMatchObject({ company: "", companySuggestions: [] });
  });

  it("an image-map link counts when the map belongs to a shown logo; a map no image uses does not", async () => {
    page(`<header><img src="/b.jpg" usemap="#m"><map name="m"><area shape="rect" coords="0,0,9,9" href="http://globex.example/"></map></header>${job}`);
    expect((await read()).companySuggestions).toEqual(["Globex"]);
    page(`<header><img src="/b.jpg"><map name="m"><area shape="rect" coords="0,0,9,9" href="http://globex.example/"></map></header>${job}`);
    expect((await read()).companySuggestions).toEqual([]);
  });

  it("all logo signals together still never fill the field on their own", async () => {
    page(
      `<header><a href="https://initech.example/"><img src="/initech-logo.png" alt=""></a><a href="https://initech.example/about">About</a></header>` +
        `${job}<footer><a href="https://initech.example/privacy">Privacy</a></footer>`,
    );
    expect(await read()).toMatchObject({ company: "", companySuggestions: ["Initech"] });
  });

  it("agreeing with another signal, a logo signal can complete the fill", async () => {
    page(`<header><a href="https://initech.example/"><img src="/m.png" alt=""></a></header>${job}`, { title: "Backend Engineer | Initech" });
    expect((await read()).company).toBe("Initech");
  });

  it("logo signals do not unseat a strong company signal", async () => {
    page(`<header><a href="https://globex.example/"><img src="/globex-logo.png" alt=""></a></header>${job}`, {
      head: ld({ "@type": "JobPosting", title: "Backend Engineer", hiringOrganization: "Acme" }),
    });
    expect((await read()).company).toBe("Acme");
  });
});

describe("readJobPage: a page still loading", () => {
  it("reads once more after a short wait when nothing has rendered yet", async () => {
    page(`<main></main>`, { title: "Backend Engineer | Acme" });
    setTimeout(() => {
      document.querySelector("main")!.innerHTML = "<h1>Backend Engineer</h1>";
    }, 100);
    const started = Date.now();
    expect((await read({ waitForDetails: true })).title).toBe("Backend Engineer");
    // No company on this page: it waits until the page has been quiet a while.
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it("a single-page job site: the shell has loaded, the job details arrive later", async () => {
    // The page shell already has a heading, so this is not "nothing rendered".
    page(`<header><h2>Contoso</h2><nav><a href="/search">Search jobs</a></nav></header><main></main>`, { title: "Contoso" });
    setTimeout(() => {
      document.title = "Software Engineering, CoreAI | Contoso";
      document.querySelector("main")!.innerHTML =
        "<h1>Software Engineering, CoreAI</h1>" +
        ld({ "@type": "JobPosting", title: "Software Engineering, CoreAI", hiringOrganization: { "@type": "Organization", name: "Contoso" } });
    }, 700);
    const result = await read({ pageUrl: COMPANY_SITE, waitForDetails: true });
    expect(result.title).toBe("Software Engineering, CoreAI");
    expect(result.company).toBe("Contoso");
  });

  it("a page that never stops changing is read for about 2 seconds at most", async () => {
    page(`<main><h1>Backend Engineer</h1><p id="tick"></p></main>`, { title: "Backend Engineer" });
    const timer = setInterval(() => (document.getElementById("tick")!.textContent = String(Date.now())), 50);
    const started = Date.now();
    try {
      expect((await read({ pageUrl: COMPANY_SITE, waitForDetails: true })).title).toBe("Backend Engineer");
    } finally {
      clearInterval(timer);
    }
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("a page that has loaded and stops changing is not waited on for long", async () => {
    page(`<main><h1>Backend Engineer</h1></main>`, { title: "Backend Engineer" });
    const started = Date.now();
    const result = await read({ pageUrl: COMPANY_SITE, waitForDetails: true });
    expect(result.title).toBe("Backend Engineer");
    expect(Date.now() - started).toBeLessThan(1500);
  });
});

const result = (over: Partial<PageRead> = {}): PageRead => ({
  url: "https://example.com/job",
  title: "",
  company: "",
  titleSuggestions: [],
  companySuggestions: [],
  companyPageUrl: "",
  ...over,
});

describe("extractJob (in the popup)", () => {
  it("decodes entities and keeps suggestions only for an empty field", () => {
    expect(
      extractJob(result({ title: "R&amp;D Engineer", titleSuggestions: ["x"], companySuggestions: ["Acme", "Acme", "Beta"] }), "https://acme.example/1"),
    ).toEqual({ url: "https://acme.example/1", title: "R&D Engineer", company: "", titleSuggestions: [], companySuggestions: ["Acme", "Beta"], companyPageUrl: null });
  });

  it("leaves everything empty when nothing is usable", () => {
    expect(extractJob(null, "chrome://newtab/")).toEqual({ url: null, title: "", company: "", titleSuggestions: [], companySuggestions: [], companyPageUrl: null });
    expect(extractJob(result(), "https://acme.example/")).toMatchObject({ title: "", company: "" });
  });

  it("leaves Dogear's own pages and chrome:// pages empty", () => {
    const own = ["http://localhost:5173", "https://dogear.example"];
    const tracker = result({ title: "Dogear", company: "Dogear", titleSuggestions: ["Dogear"] });
    expect(extractJob(tracker, "http://localhost:5173/tracker/abc", own)).toMatchObject({ url: null, title: "", company: "", titleSuggestions: [] });
    expect(extractJob(tracker, "https://dogear.example/calendar", own)).toMatchObject({ url: null, title: "" });
    expect(extractJob(result({ title: "Extensions" }), "chrome://extensions/", own)).toMatchObject({ url: null, title: "" });
    // Another site on localhost is not Dogear.
    expect(extractJob(result({ title: "Job" }), "http://localhost:8080/job", own).title).toBe("Job");
  });

  it("cuts fields to the API's limits", () => {
    const out = extractJob(result({ title: "t".repeat(300), company: "c".repeat(300) }), "https://x.example/");
    expect(out.title).toHaveLength(200);
    expect(out.company).toHaveLength(200);
  });
});

// Fix round 1 (Find people): on a LinkedIn job page the user is viewing, the
// company's LinkedIn page link (only that link). Never on another site.
describe("readJobPage: the company's LinkedIn page", () => {
  const LI_JOB = "https://www.linkedin.com/jobs/view/4242/";
  const posting = ld({ "@type": "JobPosting", title: "Data Analyst", hiringOrganization: { name: "Acme" } });
  const readLi = (pageUrl = LI_JOB) => readJobPage({ platforms: JOB_PLATFORMS, pageUrl, waitForDetails: false }) as Promise<PageRead>;

  it("reads the company link on a LinkedIn job page", async () => {
    page(`<main><h1>Data Analyst</h1><div class="top-card"><a href="https://www.linkedin.com/company/acme/life/">Acme</a></div></main>`, { head: posting });
    expect((await readLi()).companyPageUrl).toBe("https://www.linkedin.com/company/acme/life/");
  });

  it("a relative link works too", async () => {
    page(`<main><h1>Data Analyst</h1><a href="/company/acme/">Acme</a></main>`, { head: posting });
    expect((await readLi()).companyPageUrl).toBe("https://www.linkedin.com/company/acme/");
  });

  it("with several companies on the page (a search list), the one named like the job's company", async () => {
    page(
      `<main><ul><li><a href="/company/globex/">Globex</a></li><li><a href="/company/initech/">Initech</a></li></ul>
       <h1>Data Analyst</h1><a href="/company/acme-inc/">Acme</a></main>`,
      { head: posting },
    );
    expect((await readLi("https://www.linkedin.com/jobs/search/?currentJobId=4242")).companyPageUrl).toBe("https://www.linkedin.com/company/acme-inc/");
  });

  it("when it cannot tell which company is the job's, nothing", async () => {
    page(`<main><h1>Data Analyst</h1><a href="/company/globex/">Globex</a><a href="/company/initech/">Initech</a></main>`, { head: posting });
    expect((await readLi()).companyPageUrl).toBe("");
  });

  it("never on another site, even with a LinkedIn company link on the page", async () => {
    page(`<main><h1>Data Analyst</h1><a href="https://www.linkedin.com/company/acme/">Acme on LinkedIn</a></main>`, { head: posting });
    expect((await readLi("https://careers.acme.example/jobs/1")).companyPageUrl).toBe("");
  });

  it("extractJob keeps only a real company page, normalized", () => {
    const base = { url: LI_JOB, title: "Data Analyst", company: "Acme", titleSuggestions: [], companySuggestions: [] };
    expect(extractJob({ ...base, companyPageUrl: "https://www.linkedin.com/company/acme/life/" }, LI_JOB).companyPageUrl).toBe("https://www.linkedin.com/company/acme/");
    expect(extractJob({ ...base, companyPageUrl: "https://www.linkedin.com/in/someone/" }, LI_JOB).companyPageUrl).toBeNull();
    expect(extractJob({ ...base, companyPageUrl: "" }, LI_JOB).companyPageUrl).toBeNull();
    expect(extractJob(null, LI_JOB).companyPageUrl).toBeNull();
  });
});
