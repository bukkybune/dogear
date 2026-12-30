// Recognizing a job the user already saved (Chrome extension, v1).
//
// Two link functions:
// - cleanJobUrl: the MATCH KEY. Two links with the same key are the same job.
//   It may not be a working link (both Greenhouse hosts become one key), so it
//   is never saved or shown.
// - tidyJobUrl: the link that is SAVED. The page's own link without its
//   fragment and tracking parameters, so it still opens the job.
// The rules are conservative on purpose: when unsure, keep a parameter. A
// missed match only means the user sees "new job"; a wrong match could put
// their status change on the wrong job.
//
// Matching runs on the server (the API calls findJobMatch); nothing here is
// stored, so changing a rule never leaves stale data behind.

// Parameters that only say how the user got to the page, never which job.
const TRACKING_PARAMS = new Set([
  "gclid", "gbraid", "wbraid", "fbclid", "msclkid", "dclid", "yclid", "igshid", "twclid", "li_fat_id",
  "_hsenc", "_hsmi", "mkt_tok", "ref", "refid", "ref_id", "referer", "referrer", "trackingid", "trk",
  "trkinfo", "src", "source", "gh_src", "lever-source", "lever-origin", "lever-via", "from", "iis",
  "iisn", "ebp", "recommendedflavor", "tk",
]);
const TRACKING_PREFIXES = ["utm_", "mc_", "hsa_"];

const isTracking = (name: string) => {
  const lower = name.toLowerCase();
  return TRACKING_PARAMS.has(lower) || TRACKING_PREFIXES.some((p) => lower.startsWith(p));
};

function parseWebUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  return url.protocol === "http:" || url.protocol === "https:" ? url : null;
}

const bareHost = (url: URL) => url.hostname.toLowerCase().replace(/^(www\.)+/, "");
const hostIs = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

const GREENHOUSE_HOSTS = new Set(["boards.greenhouse.io", "job-boards.greenhouse.io"]);
const GREENHOUSE_EU_HOSTS = new Set(["boards.eu.greenhouse.io", "job-boards.eu.greenhouse.io"]);
const isWorkday = (host: string) => hostIs(host, "myworkdayjobs.com") || hostIs(host, "myworkdaysite.com");

// The job id in a LinkedIn link: /jobs/view/<id>, /jobs/view/<slug>-<id>, or
// a search or collections page with the job open (?currentJobId=<id>).
function linkedInJobId(url: URL): string | null {
  const view = /\/jobs\/view\/(?:[^/]*?-)?(\d+)(?:\/|$)/.exec(url.pathname);
  if (view?.[1]) return view[1];
  const current = url.searchParams.get("currentJobId");
  return current && /^\d+$/.test(current) ? current : null;
}

// Indeed: jk on a job page, vjk on a search page with the job open.
const indeedJobKey = (url: URL) => url.searchParams.get("jk") || url.searchParams.get("vjk") || null;

// The parameters that are left, sorted by name (stable, so repeated names
// keep their order) and encoded the same way every time.
function withoutTrackingQuery(url: URL): string {
  const kept = [...url.searchParams].filter(([name]) => !isTracking(name));
  kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = kept.map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join("&");
  return query ? `?${query}` : "";
}

// The match key: https, no www, no default port, no fragment, no trailing
// slash, no tracking parameters, the rest sorted; plus the site rules.
export function cleanJobUrl(raw: string): string | null {
  const url = parseWebUrl(raw);
  if (!url) return null;
  let host = bareHost(url);
  if (url.port && url.port !== "80" && url.port !== "443") host += `:${url.port}`;
  let path = url.pathname.replace(/\/+$/, "");

  if (hostIs(host, "linkedin.com")) {
    const id = linkedInJobId(url);
    if (id) return `https://linkedin.com/jobs/view/${id}`;
  }
  if (hostIs(host, "indeed.com")) {
    const jk = indeedJobKey(url);
    if (jk) return `https://${host}/viewjob?jk=${encodeURIComponent(jk)}`;
  }
  if (hostIs(host, "joinhandshake.com")) {
    const id = /\/(?:jobs|postings)\/(\d+)/.exec(path)?.[1];
    if (id) return `https://joinhandshake.com/jobs/${id}`;
  }
  if (GREENHOUSE_HOSTS.has(host)) host = "greenhouse.io";
  if (GREENHOUSE_EU_HOSTS.has(host)) host = "eu.greenhouse.io";
  if (hostIs(host, "lever.co")) {
    // Every Lever parameter is tracking (lever-source, lever-origin).
    return `https://${host}${path.replace(/\/apply$/, "")}`;
  }
  if (isWorkday(host)) {
    path = path
      .replace(/^(\/[a-z]{2}-[A-Z]{2})+(?=\/)/, "") // /en-US/
      .replace(/\/apply(\/.*)?$/, "")
      .replace(/\/+$/, "");
    return `https://${host}${path}`;
  }
  return `https://${host}${path}${withoutTrackingQuery(url)}`;
}

// The link to save: the page's own link, still working, without the fragment
// and tracking parameters. LinkedIn and Indeed search pages become the job's
// own page, since the search page would not open the job later.
export function tidyJobUrl(raw: string): string | null {
  const url = parseWebUrl(raw);
  if (!url) return null;
  const host = bareHost(url);
  if (hostIs(host, "linkedin.com")) {
    const id = linkedInJobId(url);
    if (id) return `https://www.linkedin.com/jobs/view/${id}/`;
  }
  if (hostIs(host, "indeed.com")) {
    const jk = indeedJobKey(url);
    if (jk) return `${url.protocol}//${url.host}/viewjob?jk=${encodeURIComponent(jk)}`;
  }
  url.hash = "";
  const tracking = [...url.searchParams.keys()].filter(isTracking);
  for (const name of tracking) url.searchParams.delete(name);
  return url.toString();
}

// "Site" in the popup, from the link. Display only; never stored (the
// application's Source is how the job was found, a different question).
export const SITE_NAMES = [
  "LinkedIn",
  "Indeed",
  "Handshake",
  "Greenhouse",
  "Lever",
  "Workday",
  "Company site",
  "Other",
] as const;
export type SiteName = (typeof SITE_NAMES)[number];

// Job boards that are not in the list above: "Other", not "Company site".
const OTHER_BOARDS = [
  "glassdoor.com", "ziprecruiter.com", "monster.com", "simplyhired.com", "dice.com", "wellfound.com",
  "angel.co", "builtin.com", "welcometothejungle.com", "otta.com", "careerbuilder.com", "idealist.org",
  "usajobs.gov", "google.com", "workatastartup.com", "hired.com", "jooble.org", "talent.com",
  "snagajob.com", "flexjobs.com", "remoteok.com", "weworkremotely.com",
];

export function siteName(raw: string): SiteName {
  const url = parseWebUrl(raw);
  if (!url) return "Other";
  const host = bareHost(url);
  if (hostIs(host, "linkedin.com")) return "LinkedIn";
  if (hostIs(host, "indeed.com")) return "Indeed";
  if (hostIs(host, "joinhandshake.com")) return "Handshake";
  if (hostIs(host, "greenhouse.io")) return "Greenhouse";
  if (hostIs(host, "lever.co")) return "Lever";
  if (isWorkday(host)) return "Workday";
  if (OTHER_BOARDS.some((board) => hostIs(host, board))) return "Other";
  return "Company site";
}

// --- Company and title -------------------------------------------------------

// Lowercase, no accents, "&" as "and", dots dropped (so "S.A." is "sa"),
// every other mark a space.
function words(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\./g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

const COMPANY_ENDINGS = new Set([
  "inc", "incorporated", "llc", "ltd", "limited", "corp", "corporation", "co", "company", "gmbh", "plc",
  "sa", "ag", "bv", "nv", "llp", "lp", "pbc", "pty", "srl",
  // A country tag on a company's name ("Acme US"), not a different company.
  "us",
]);

export function normalizeCompany(company: string): string {
  const parts = words(company);
  if (parts[0] === "the") parts.shift();
  while (parts.length > 0 && COMPANY_ENDINGS.has(parts[parts.length - 1]!)) parts.pop();
  return parts.join(" ");
}

// Companies match only when they are equal after normalizing: never "close".
export function companiesMatch(a: string, b: string): boolean {
  const na = normalizeCompany(a);
  return na !== "" && na === normalizeCompany(b);
}

const TITLE_SPELLINGS: Record<string, string> = {
  sr: "senior", snr: "senior", jr: "junior", eng: "engineer", engr: "engineer", mgr: "manager",
  internship: "intern", i: "1", ii: "2", iii: "3", iv: "4", v: "5",
};
const TITLE_FILLER = new Set(["a", "an", "the"]);
// Words that make a different job when they differ: they must agree exactly.
const LEVEL_WORDS = new Set([
  "intern", "junior", "associate", "senior", "staff", "principal", "lead", "manager", "director",
  "head", "1", "2", "3", "4", "5",
]);

// Bracketed parts like "(Remote)" or "[Contract]" are dropped.
export function normalizeTitle(title: string): string[] {
  return words(title.replace(/\([^)]*\)|\[[^\]]*\]/g, " "))
    .map((w) => TITLE_SPELLINGS[w] ?? w)
    .filter((w) => !TITLE_FILLER.has(w));
}

// 0 to 1: the share of distinct words the two titles have in common, or 0
// when their level words differ (Software Engineer vs Software Engineer II).
export function titleCloseness(a: string, b: string): number {
  const wa = new Set(normalizeTitle(a));
  const wb = new Set(normalizeTitle(b));
  if (wa.size === 0 || wb.size === 0) return 0;
  const levels = (set: Set<string>) => [...set].filter((w) => LEVEL_WORDS.has(w)).sort().join(" ");
  if (levels(wa) !== levels(wb)) return 0;
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared / new Set([...wa, ...wb]).size;
}

// "Close" starts here: with three words, one different word is not close.
export const CLOSE_TITLE_MIN = 0.8;

// extraUrls: the job's other addresses (an apply form elsewhere), compared
// the same way as its link.
export type MatchCandidate = { id: string; company: string; roleTitle: string; jobUrl: string | null; extraUrls?: readonly string[] };
export type JobMatch = { kind: "link" | "similar"; id: string };

// Pass candidates newest first: among several jobs with the same link, the
// newest wins. A similar match needs the same company and a close title, and
// is skipped when two jobs are equally close (we cannot tell which one).
export function findJobMatch(
  candidates: readonly MatchCandidate[],
  page: { url: string; company?: string | null; roleTitle?: string | null },
): JobMatch | null {
  const key = cleanJobUrl(page.url);
  if (key) {
    const same = candidates.find(
      (c) => (c.jobUrl !== null && cleanJobUrl(c.jobUrl) === key) || (c.extraUrls ?? []).some((u) => cleanJobUrl(u) === key),
    );
    if (same) return { kind: "link", id: same.id };
  }

  const company = page.company?.trim();
  const roleTitle = page.roleTitle?.trim();
  if (!company || !roleTitle) return null;

  let best: { id: string; score: number } | null = null;
  let tied = false;
  for (const c of candidates) {
    if (!companiesMatch(c.company, company)) continue;
    const score = titleCloseness(c.roleTitle, roleTitle);
    if (score < CLOSE_TITLE_MIN) continue;
    if (!best || score > best.score) {
      best = { id: c.id, score };
      tied = false;
    } else if (score === best.score) {
      tied = true;
    }
  }
  return best && !tied ? { kind: "similar", id: best.id } : null;
}

// "Is this one of your saved jobs?" (Chrome extension, on a page whose link
// is not recognized): the saved jobs that could be this one. Each needs the
// same company (after normalizing) AND a similar title; a title alone never
// suggests a job, and a page whose company or title could not be read
// suggests nothing. Closest title first, then newest created.
export const SUGGEST_TITLE_MIN = 0.5;
export function savedJobSuggestions<T extends { company: string; roleTitle: string; createdAt: string }>(
  jobs: readonly T[],
  page: { company?: string | null; roleTitle?: string | null },
): T[] {
  const company = page.company?.trim();
  const roleTitle = page.roleTitle?.trim();
  if (!company || !roleTitle) return [];
  return jobs
    .filter((job) => companiesMatch(job.company, company))
    .map((job) => ({ job, score: titleCloseness(job.roleTitle, roleTitle) }))
    .filter(({ score }) => score >= SUGGEST_TITLE_MIN)
    .sort((a, b) => b.score - a.score || (a.job.createdAt < b.job.createdAt ? 1 : a.job.createdAt > b.job.createdAt ? -1 : 0))
    .map(({ job }) => job);
}
