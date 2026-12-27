// Find people: LinkedIn people-search addresses for a job, using LinkedIn's
// Boolean search (AND / OR, quotes for phrases, parentheses). Dogear opens
// them in a new tab and never sees the results. Pure, so it can be tested.
// Deliberately no connection-level filter or company-id parameter: we cannot
// verify them, so we do not guess.

export const PEOPLE_SEARCH_KINDS = ["recruiters", "university_recruiters", "team", "hiring_managers"] as const;
export type PeopleSearchKind = (typeof PEOPLE_SEARCH_KINDS)[number];

// Company and title are cut to this length, so the address stays reasonable.
export const PEOPLE_SEARCH_VALUE_MAX = 100;

const SEARCH_BASE = "https://www.linkedin.com/search/results/people/?keywords=";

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

// A single search word, quoted when it could read as an operator or holds
// anything but letters, digits and + # .
const term = (word: string) => (/^[\p{L}\p{N}+#.-]+$/u.test(word) && !/^(AND|OR|NOT)$/.test(word) ? word : `"${word}"`);

const UNIVERSITY = '("university recruiter" OR "campus recruiter" OR "early careers" OR "talent acquisition")';
const MANAGERS = '(manager OR director OR "head of")';

// The Boolean keywords for a choice; without a title, the company plus the
// base words only.
function searchKeywords(kind: PeopleSearchKind, job: { company: string; roleTitle?: string | null }): string {
  const company = cut(clean(job.company));
  const title = simplifyJobTitle(job.roleTitle);
  const field = mainFieldWord(title);
  const parts: string[] = company ? [`"${company}"`] : [];
  if (kind === "recruiters") {
    parts.push("recruiter");
    if (title) parts.push(field === title ? `"${title}"` : `("${title}" OR ${term(field)})`);
  } else if (kind === "university_recruiters") {
    parts.push(UNIVERSITY);
  } else if (kind === "team") {
    if (title) parts.push(`"${title}"`);
  } else {
    parts.push(MANAGERS);
    if (field) parts.push(term(field));
  }
  return parts.join(" AND ");
}

export function peopleSearchUrl(kind: PeopleSearchKind, job: { company: string; roleTitle?: string | null }): string {
  return SEARCH_BASE + encodeURIComponent(searchKeywords(kind, job));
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
