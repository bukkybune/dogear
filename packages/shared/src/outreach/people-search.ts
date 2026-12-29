// Find people: the company's LinkedIn page, and the one fallback link shown
// when suggestions cannot help. Opened in a new tab; nothing is read from
// LinkedIn. Pure, so every link can be tested.

// The company name is cut to this length, so the address stays reasonable.
export const PEOPLE_SEARCH_VALUE_MAX = 100;

// Quotes and extra spaces are tidied.
const clean = (value: string | null | undefined) => (value ?? "").replace(/["“”]/g, "").replace(/\s+/g, " ").trim();
const cut = (value: string) => value.slice(0, PEOPLE_SEARCH_VALUE_MAX).trim();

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

// --- The fallback link ----------------------------------------------------------

export type FindPeopleFallback = { label: string; url: string };

const COMPANY_SEARCH = "https://www.linkedin.com/search/results/companies/?keywords=";

// The one link shown when suggestions are unavailable, used up for today, or
// find nobody: the company's LinkedIn People tab (keyword "recruiter") when
// its page is saved, else a LinkedIn company search to find that page.
export function findPeopleFallback(job: { company: string; linkedinCompanyUrl?: string | null }): FindPeopleFallback {
  const company = cut(clean(job.company));
  const page = linkedInCompanyPage(job.linkedinCompanyUrl);
  return page
    ? { label: `See ${company}'s people on LinkedIn`, url: `${page}people/?keywords=recruiter` }
    : { label: "Find the company on LinkedIn", url: COMPANY_SEARCH + enc(company) };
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
