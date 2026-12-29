// Find people: search addresses for a job, opened in a new tab. Dogear never
// sees the results: no scraping, nothing automated on LinkedIn. Pure, so
// every link can be tested.

// Company and title are cut to this length, so the address stays reasonable.
export const PEOPLE_SEARCH_VALUE_MAX = 100;

// Quotes would break a phrase; extra spaces are tidied.
const clean = (value: string | null | undefined) => (value ?? "").replace(/["“”]/g, "").replace(/\s+/g, " ").trim();
const cut = (value: string) => value.slice(0, PEOPLE_SEARCH_VALUE_MAX).trim();

// Seniority and level words: they narrow a search to one person's title.
const LEVEL_WORDS = new Set(["senior", "sr", "junior", "jr", "lead", "principal", "staff", "associate", "intern", "i", "ii", "iii", "iv"]);

// The core of a job title: no seniority or level words or numbers, and
// nothing after a comma or a spaced dash or inside parentheses.
// "Senior Software Engineer, Platform" → "Software Engineer". When nothing is
// left, the cleaned full title.
export function simplifyJobTitle(title: string | null | undefined): string {
  const full = clean(title);
  const head = full
    .replace(/\([^)]*\)/g, " ")
    .split(/,|\s[-–—]\s/)[0]!
    .replace(/\s+/g, " ")
    .trim();
  const core = head
    .split(" ")
    .filter((word) => {
      const bare = word.toLowerCase().replace(/\.$/, "");
      return bare && !LEVEL_WORDS.has(bare) && !/^\d+$/.test(bare);
    })
    .join(" ");
  return cut(core || full);
}

// The title's main field word: the first core word ("Software" in "Software
// Engineer"), so a search also finds "Software Engineering Manager".
export const mainFieldWord = (simplified: string) => simplified.split(" ")[0] ?? "";

// Every value goes in percent-encoded (RFC 3986: also ! ' ( ) *), so
// nothing in a name can start a parameter or break a phrase.
const enc = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// --- The company's LinkedIn page ------------------------------------------------

// A LinkedIn company page address, normalized to
// https://www.linkedin.com/company/<slug>/ (any subpage, query or fragment is
// dropped), or null when it is not one: linkedin.com or a real subdomain
// only, http(s) only, a slug of letters, digits, - _ . ~ (any script).
export function linkedInCompanyPage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) return null;
  const slug = /^\/company\/([^/]+)/.exec(url.pathname)?.[1];
  if (!slug) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    return null;
  }
  if (decoded.length > 200 || !/^[\p{L}\p{N}._~-]+$/u.test(decoded)) return null;
  return `https://www.linkedin.com/company/${encodeURIComponent(decoded)}/`;
}

// --- Find people links ----------------------------------------------------------

export type FindPeopleLink = { key: string; label: string; url: string };
export type FindPeopleLinks = { linkedin: FindPeopleLink[]; google: FindPeopleLink[] };

const COMPANY_SEARCH = "https://www.linkedin.com/search/results/companies/?keywords=";
const GOOGLE_SEARCH = "https://www.google.com/search?q=";
const PROFILES = "site:linkedin.com/in";

// The links for "Find people". LinkedIn: with the company's page, its People
// tab with one keyword per choice; without it, a company search to find the
// page (never a keyword-only people search, whose results are mostly other
// companies). Google: public LinkedIn profiles that name the company; Alumni
// only when the user's school is set (Settings). Titles are simplified.
export function findPeopleLinks(
  job: { company: string; roleTitle?: string | null; linkedinCompanyUrl?: string | null },
  school?: string | null,
): FindPeopleLinks {
  const company = cut(clean(job.company));
  const title = simplifyJobTitle(job.roleTitle);
  const field = mainFieldWord(title);
  const schoolName = cut(clean(school));
  const page = linkedInCompanyPage(job.linkedinCompanyUrl);

  const people = (key: string, label: string, keyword: string) => ({ key, label, url: `${page}people/?keywords=${enc(keyword)}` });
  const linkedin: FindPeopleLink[] = page
    ? [
        people("recruiters", "Recruiters", "recruiter"),
        people("university_recruiters", "University recruiters", "university recruiter"),
        ...(title ? [people("team", "People on the team", title)] : []),
        people("hiring_managers", "Hiring managers", field ? `${field} manager` : "manager"),
      ]
    : [{ key: "company_search", label: "Find the company on LinkedIn", url: COMPANY_SEARCH + enc(company) }];

  const google = (key: string, label: string, query: string) => ({ key, label, url: GOOGLE_SEARCH + enc(query) });
  const googleLinks: FindPeopleLink[] = [
    google("google_recruiters", "Recruiters", `${PROFILES} "${company}" recruiter`),
    google("google_university_recruiters", "University recruiters", `${PROFILES} "${company}" ("university recruiter" OR "campus recruiter")`),
    ...(title ? [google("google_role", "People in this role", `${PROFILES} "${company}" "${title}"`)] : []),
    ...(schoolName ? [google("alumni", `Alumni from ${schoolName}`, `${PROFILES} "${schoolName}" "${company}"`)] : []),
  ];
  return { linkedin, google: googleLinks };
}

// A job saved from a LinkedIn job post: its page may list the hiring team.
export function isLinkedInJobPost(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const { protocol, hostname, pathname } = new URL(url);
    const host = hostname.toLowerCase();
    return (protocol === "https:" || protocol === "http:") && (host === "linkedin.com" || host.endsWith(".linkedin.com")) && pathname.startsWith("/jobs");
  } catch {
    return false;
  }
}
