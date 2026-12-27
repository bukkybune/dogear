// Find people: a LinkedIn people-search address for a job. Dogear opens it in
// a new tab and never sees the results. Pure, so it can be tested.

export const PEOPLE_SEARCH_KINDS = ["recruiters", "team", "hiring_managers"] as const;
export type PeopleSearchKind = (typeof PEOPLE_SEARCH_KINDS)[number];

// Company and title are cut to this length, so the address stays reasonable.
export const PEOPLE_SEARCH_VALUE_MAX = 100;

const SEARCH_BASE = "https://www.linkedin.com/search/results/people/?keywords=";

// Quotes would break the phrase search; extra spaces are tidied.
const tidy = (value: string | null | undefined) =>
  (value ?? "").replace(/["“”]/g, "").replace(/\s+/g, " ").trim().slice(0, PEOPLE_SEARCH_VALUE_MAX).trim();

// "Acme" recruiter · "Acme" Backend Engineer · "Acme" hiring manager
export function peopleSearchUrl(kind: PeopleSearchKind, job: { company: string; roleTitle?: string | null }): string {
  const company = tidy(job.company);
  const phrase = company ? `"${company}"` : "";
  const rest = kind === "recruiters" ? "recruiter" : kind === "hiring_managers" ? "hiring manager" : tidy(job.roleTitle);
  const keywords = [phrase, rest].filter(Boolean).join(" ");
  return SEARCH_BASE + encodeURIComponent(keywords);
}
