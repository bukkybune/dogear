import { siteName, tidyJobUrl } from "@dogear/shared";

// Reading the job on the current tab, in two parts:
// 1. readJobPage runs INSIDE the tab (chrome.scripting.executeScript sends its
//    source text there, so it must not use imports or anything outside its
//    own body). It returns a few short strings and nothing else: the job
//    description and the page's text never leave the page.
// 2. extractJob runs in the popup and picks the title and company from them:
//    the JSON-LD JobPosting first, then site title patterns and Open Graph,
//    then the page title (title only). Anything not found stays empty for the
//    user to type.

export type RawPage = {
  url: string;
  jsonLd: { title: string; company: string } | null;
  ogTitle: string;
  ogSiteName: string;
  docTitle: string;
};

export type PageJob = { url: string | null; title: string; company: string };

export function readJobPage(): RawPage {
  const MAX = 300;
  const text = (value: unknown): string =>
    typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MAX) : "";
  const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;
  const isPosting = (node: Record<string, unknown>) => {
    const type = node["@type"];
    return type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"));
  };
  const findPosting = (node: unknown, depth: number): Record<string, unknown> | null => {
    if (depth > 6 || !isObject(node)) return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = findPosting(item, depth + 1);
        if (found) return found;
      }
      return null;
    }
    if (isPosting(node)) return node;
    return findPosting(node["@graph"], depth + 1);
  };

  let jsonLd: RawPage["jsonLd"] = null;
  for (const script of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
    let data: unknown;
    try {
      data = JSON.parse(script.textContent ?? "");
    } catch {
      continue;
    }
    const posting = findPosting(data, 0);
    if (!posting) continue;
    const org = Array.isArray(posting.hiringOrganization) ? posting.hiringOrganization[0] : posting.hiringOrganization;
    const company = typeof org === "string" ? org : isObject(org) ? org.name : "";
    jsonLd = { title: text(posting.title ?? posting.name), company: text(company) };
    break;
  }

  const meta = (property: string) =>
    text(document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`)?.content);
  return {
    url: location.href.slice(0, 2048),
    jsonLd,
    ogTitle: meta("og:title"),
    ogSiteName: meta("og:site_name"),
    docTitle: text(document.title),
  };
}

// The API's limits for company and role title.
const FIELD_MAX = 200;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

// JSON-LD often carries HTML entities ("R&amp;D"). Decoded by hand: no HTML
// parsing, so nothing on the page can turn into markup.
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

const clean = (value: string) => decodeEntities(value).replace(/\s+/g, " ").trim().slice(0, FIELD_MAX);

// LinkedIn writes the job into its titles in three ways:
// "Software Engineer at Acme — Austin, TX | LinkedIn Jobs" (the guest page),
// "Acme hiring Software Engineer in Austin, TX | LinkedIn" (older Open Graph),
// "Software Engineer | Acme | LinkedIn" (the page title when signed in).
// " at " is taken as the last one before the dash, so a title with "at" in
// it still splits at the company.
function linkedIn(raw: RawPage) {
  for (const text of [raw.ogTitle, raw.docTitle]) {
    const at = /^(.+) at (.+?) [—–] .+$/.exec(text);
    if (at) return { title: at[1]!, company: at[2]! };
    const hiring = /^(.+?) hiring (.+?) in .+$/i.exec(text);
    if (hiring) return { company: hiring[1]!, title: hiring[2]! };
  }
  const piped = /^(?:\(\d+\)\s*)?(.+?) \| (.+?) \| LinkedIn$/i.exec(raw.docTitle);
  return piped ? { title: piped[1]!, company: piped[2]! } : null;
}

// "Job Application for Software Engineer at Acme" (job-boards pages carry no
// JSON-LD; the company is only in the page title).
function greenhouse(raw: RawPage) {
  const m = /^Job Application for (.+) at (.+)$/.exec(raw.docTitle);
  return m ? { title: m[1]!, company: m[2]! } : null;
}

// "Software Engineer - Acme - Austin, TX - Indeed.com"
function indeed(raw: RawPage) {
  const m = /^(.+?) - (.+?) - .*indeed(?:\.com)?$/i.exec(raw.docTitle) ?? /^(.+?) - (.+?) - .*indeed(?:\.com)?$/i.exec(raw.ogTitle);
  return m ? { title: m[1]!, company: m[2]! } : null;
}

const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

// ownOrigins: Dogear's own web app. Its pages are never a job posting, so
// they come back empty, with no link, like chrome:// pages.
export function extractJob(raw: RawPage | null, tabUrl: string | null, ownOrigins: readonly string[] = []): PageJob {
  const pageUrl = tabUrl ?? raw?.url ?? null;
  const own = pageUrl !== null && ownOrigins.some((o) => originOf(o) !== null && originOf(o) === originOf(pageUrl));
  const url = pageUrl && !own && tidyJobUrl(pageUrl) ? pageUrl : null;
  if (!raw || !url) return { url, title: "", company: "" };

  const site = siteName(url);
  let title = raw.jsonLd?.title ?? "";
  let company = raw.jsonLd?.company ?? "";

  const pattern =
    site === "LinkedIn" ? linkedIn(raw) : site === "Indeed" ? indeed(raw) : site === "Greenhouse" ? greenhouse(raw) : null;
  if (pattern) {
    title ||= pattern.title;
    company ||= pattern.company;
  }
  // The page title is a last resort for the job title only, and never on
  // LinkedIn or Indeed: there it names a search, a feed or the sign-in page.
  if (site !== "LinkedIn" && site !== "Indeed") title ||= raw.ogTitle || raw.docTitle;
  // og:site_name names the company only on its own site; on a job board it
  // names the board.
  if (!company && site === "Company site") company = raw.ogSiteName.replace(/\s+(careers|jobs)$/i, "");

  return { url, title: clean(title), company: clean(company) };
}
