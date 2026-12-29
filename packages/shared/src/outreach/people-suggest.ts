import { z } from "zod";

// "Suggest people" (Find people, Exa people search). Two pure parts, both
// unit-tested: the search queries, built from stored data only (company,
// title, the user's School), and the filtering and ranking that turns a
// provider's raw results into the safe response shape. Nothing raw (work
// history, education, any other provider field) ever leaves this module.

// Lookups per user per rolling period: the API's defaults, overridden there by
// PEOPLE_LOOKUP_LIMIT and PEOPLE_LOOKUP_PERIOD_DAYS (30 reads as "monthly").
export const DEFAULT_PEOPLE_LOOKUP_LIMIT = 10;
export const DEFAULT_PEOPLE_LOOKUP_PERIOD_DAYS = 1;
export type LookupSettings = { limit: number; periodDays: number };
export const SUGGEST_MAX = { recruiters: 5, hiringTeam: 3, school: 3 } as const;
// Below this many recruiting/HR people, the result says the team is small.
export const SMALL_TEAM_BELOW = 5;
const NAME_MAX = 120;
const TITLE_MAX = 200;
const RECRUITS_FOR_MAX = 40;

// --- Response shape -------------------------------------------------------------

export const suggestedPersonSchema = z.strictObject({
  name: z.string().min(1).max(NAME_MAX),
  title: z.string().max(TITLE_MAX),
  // The company as the person's own current work entry names it (the entry
  // that matched the job's company), not the name saved on the job.
  company: z.string().min(1).max(TITLE_MAX).optional(),
  location: z.string().max(200).optional(),
  url: z.url({ protocol: /^https?$/ }).max(2048),
  linkLabel: z.string().min(1).max(253),
  recruitsFor: z.string().min(1).max(RECRUITS_FOR_MAX).optional(),
  connection: z.string().min(1).max(160).optional(),
});
export type SuggestedPerson = z.infer<typeof suggestedPersonSchema>;

export const peopleSuggestionsSchema = z.strictObject({
  recruiters: z.array(suggestedPersonSchema).max(SUGGEST_MAX.recruiters),
  hiringTeam: z.array(suggestedPersonSchema).max(SUGGEST_MAX.hiringTeam),
  school: z.array(suggestedPersonSchema).max(SUGGEST_MAX.school),
  schoolName: z.string().min(1).max(100).optional(),
  hiddenCount: z.number().int().min(0),
  smallTeam: z.boolean(),
  // The lookup limit in force, its period in days, and what is left of it.
  limit: z.number().int().min(1),
  periodDays: z.number().int().min(1),
  remaining: z.number().int().min(0),
});
export type PeopleSuggestions = z.infer<typeof peopleSuggestionsSchema>;

// --- Wording that follows the lookup settings ------------------------------------
// 1 day reads as daily / today, 30 as monthly / this month, anything else
// with its number of days.

export function lookupHelpText({ limit, periodDays }: LookupSettings): string {
  if (periodDays === 1) return `Searches public profiles. Uses 1 of your ${limit} daily lookups.`;
  if (periodDays === 30) return `Searches public profiles. Uses 1 of your ${limit} monthly lookups.`;
  return `Searches public profiles. Uses 1 of your ${limit} lookups every ${periodDays} days.`;
}

export function lookupsLeftText(remaining: number, periodDays: number): string {
  if (periodDays === 1) return `${remaining} left today`;
  if (periodDays === 30) return `${remaining} left this month`;
  return `${remaining} left for these ${periodDays} days`;
}

export function lookupLimitMessage({ limit, periodDays }: LookupSettings): string {
  const when = periodDays === 1 ? "today" : periodDays === 30 ? "this month" : `these ${periodDays} days`;
  return `You've used your ${limit} suggestions for ${when}. Try again later.`;
}

// The request body: nothing. The server builds every query from stored data.
export const peopleSuggestionsBodySchema = z.strictObject({});

// --- Text helpers ---------------------------------------------------------------

const squash = (value: string) => value.replace(/\s+/g, " ").trim();

// Company-name endings dropped for a query and for comparing names.
const COMPANY_SUFFIXES = new Set([
  "inc", "incorporated", "llc", "ltd", "limited", "co", "company", "corp", "corporation", "plc", "gmbh", "lp", "llp", "pbc",
]);
// Spellings that mean the same thing when comparing names.
const COMPANY_SPELLINGS: Record<string, string> = { mfg: "manufacturing", intl: "international", tech: "technology", technologies: "technology" };

// The company as saved, without its legal ending: "Acme, Inc." → "Acme".
export function companyForQuery(company: string): string {
  const words = squash(company).replace(/[,]+/g, " ").split(" ").filter(Boolean);
  while (words.length > 1 && COMPANY_SUFFIXES.has(words[words.length - 1]!.toLowerCase().replace(/\./g, ""))) words.pop();
  return words.join(" ").replace(/[,.\s]+$/, "");
}

// Words for comparing company (or school) names: lower case, no accents or
// punctuation, "&" as "and", no legal endings, common short forms spelled out.
export function nameWords(name: string): string[] {
  const words = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\./g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => COMPANY_SPELLINGS[w] ?? w);
  if (words[0] === "the") words.shift();
  while (words.length > 1 && COMPANY_SUFFIXES.has(words[words.length - 1]!)) words.pop();
  return words;
}

// Tolerant name match: equal after normalizing, or one is the other plus
// extra words at the end ("Unverferth Mfg" ~ "Unverferth Manufacturing Co.,
// Inc."; "Microsoft" ~ "Microsoft Corporation"; "Unverferth Mfg US" ~
// "Unverferth Manufacturing").
export function sameOrganization(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = nameWords(a);
  const y = nameWords(b);
  if (x.length === 0 || y.length === 0) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w, i) => long[i] === w);
}

// --- Queries --------------------------------------------------------------------

export type SuggestJobType = "internship" | "new_grad" | "experienced";

// Level words and job-type words left out of the role family.
const LEVEL_WORDS = new Set(["senior", "sr", "junior", "jr", "i", "ii", "iii", "iv", "lead", "staff", "intern", "internship", "interns", "co-op", "coop"]);
const JOB_TYPE_PHRASES = [/\bnew grad(uate)?s?\b/gi, /\bentry[- ]level\b/gi, /\bearly careers?\b/gi, /\bgraduates?\b/gi];
const ENGINEERING = /\b(engineer(ing)?|developer|programmer|software|sre|devops|firmware|data scientists?|machine learning)\b/i;

export function jobTypeOf(title: string): SuggestJobType {
  if (/\b(intern|internship|interns|co-?op)\b/i.test(title)) return "internship";
  if (/\b(new grad(uate)?|entry[- ]level|graduate|early careers?|associate)\b/i.test(title)) return "new_grad";
  return "experienced";
}

const lowerWord = (w: string) => (/[A-Z].*[A-Z]|[0-9]/.test(w.slice(1)) || /^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase());

function plural(phrase: string): string {
  const words = phrase.split(" ");
  const last = words.pop() ?? "";
  if (!last) return phrase;
  const lower = last.toLowerCase();
  const p = /s$/.test(lower)
    ? last
    : /(x|ch|sh)$/.test(lower)
      ? `${last}es`
      : /[^aeiou]y$/.test(lower)
        ? `${last.slice(0, -1)}ies`
        : `${last}s`;
  return [...words, p].join(" ");
}

function stripRoleWords(text: string): string {
  let t = text;
  for (const re of JOB_TYPE_PHRASES) t = t.replace(re, " ");
  return squash(
    t
      .split(" ")
      .filter((w) => {
        const bare = w.toLowerCase().replace(/[.,]$/g, "");
        return bare && !LEVEL_WORDS.has(bare) && !/^\d+$/.test(bare);
      })
      .join(" "),
  );
}

// The role family (no level words or numerals, lower case except acronyms)
// and the team: only what follows a comma or a spaced dash in the title.
// "Software Engineer II, Azure Networking" → "software engineer", "Azure Networking".
export function roleParts(title: string): { family: string; team: string | null } {
  const noParens = squash(title.replace(/\([^)]*\)/g, " "));
  const [head = "", ...rest] = noParens.split(/\s*,\s*|\s+[-–—]\s+/);
  const family = stripRoleWords(head).split(" ").filter(Boolean).map(lowerWord).join(" ");
  const team = stripRoleWords(rest.join(", ")).replace(/^[,\s]+|[,\s]+$/g, "");
  return { family, team: team || null };
}

export type SuggestQueries = {
  recruiters: string;
  hiringTeam: string;
  school: string | null;
  jobType: SuggestJobType;
};

// The searches for one lookup: a recruiter query, a hiring-team query, and a
// school query only when the user has a School saved.
export function buildSuggestQueries(job: { company: string; roleTitle: string }, school?: string | null): SuggestQueries {
  const company = companyForQuery(job.company);
  const { family: rawFamily, team } = roleParts(job.roleTitle);
  const family = rawFamily || "people";
  const families = plural(family);
  const jobType = jobTypeOf(job.roleTitle);
  const engineering = ENGINEERING.test(family);
  const withTeam = team ? `, ${team},` : "";

  const recruiters =
    jobType === "internship"
      ? `university recruiter for ${family} internships at ${company}`
      : jobType === "new_grad"
        ? `early careers recruiter, new grad ${families}, at ${company}`
        : `${engineering ? "technical recruiter" : "recruiter"} hiring ${families}${withTeam} at ${company}`;
  const hiringTeam = engineering
    ? `engineering manager, ${team ?? families}, at ${company}`
    : `hiring manager ${families}${withTeam} at ${company}`;
  const schoolName = squash(school ?? "");
  return { recruiters, hiringTeam, school: schoolName ? `${schoolName} alumni working at ${company}` : null, jobType };
}

// --- Ranking and filtering ------------------------------------------------------

export type SuggestSource = "recruiters" | "hiringTeam" | "school";
export type RawSearchResult = { source: SuggestSource; result: unknown };

const RECRUITING = /recruit|talent|sourc(er|ing)|staffing|\bhr\b|human resources|people operations|people ops|early careers?|campus|university/i;
const MANAGING = /\b(manager|director|head|lead)\b/i;
const EARLY_TALENT = /early (talent|careers?)|campus|university|intern|new grad|emerging talent/i;

type Work = { title: string; company: string; current: boolean };
type Parsed = {
  name: string;
  url: string;
  key: string;
  linkLabel: string;
  location?: string;
  headline: string;
  work: Work[];
  education: string[];
  sources: Set<SuggestSource>;
};

const str = (v: unknown): string => (typeof v === "string" ? squash(v) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const clip = (v: string, max: number) => (v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v);

function safeUrl(raw: string): { url: string; key: string; linkLabel: string } | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const linkedInProfile = (host === "linkedin.com" || host.endsWith(".linkedin.com")) && u.pathname.startsWith("/in/");
  return { url: u.toString(), key: `${host}${u.pathname.replace(/\/+$/, "").toLowerCase()}`, linkLabel: linkedInProfile ? "LinkedIn" : host };
}

// One raw result → the few facts used here. Anything unexpected is ignored.
function parse(raw: unknown, source: SuggestSource): Parsed | null {
  const r = obj(raw);
  const link = safeUrl(str(r.url));
  if (!link) return null;
  const entity = obj(arr(r.entities)[0]);
  const props = obj(entity.properties);
  const name = str(props.name) || str(r.title);
  if (!name) return null;
  const work = arr(props.workHistory).map((w) => {
    const e = obj(w);
    const dates = obj(e.dates);
    return { title: str(e.title), company: str(obj(e.company).name) || str(e.company), current: !str(dates.to) };
  });
  const education = arr(props.educationHistory)
    .map((ed) => {
      const e = obj(ed);
      return str(obj(e.school).name) || str(obj(e.institution).name) || str(e.school) || str(e.institution) || str(e.name);
    })
    .filter(Boolean);
  // The first highlight starts with the profile's name and headline.
  let headline = str(arr(r.highlights)[0]).replace(/^#+\s*/, "");
  if (headline.toLowerCase().startsWith(name.toLowerCase())) headline = headline.slice(name.length).trim();
  const location = str(props.location);
  if (location && headline.includes(location)) headline = headline.slice(0, headline.indexOf(location)).trim();
  return { name, ...link, ...(location && { location }), headline: headline.slice(0, 300), work, education, sources: new Set([source]) };
}

// "Recruiter, Cloud & AI" / "Technical Recruiter for Azure" / "Recruiting (GTM)":
// the words after the recruiting word, only when they are clearly that.
function recruitsFor(title: string, headline: string): string | undefined {
  const pick = (m: RegExpExecArray | null) => {
    const v = squash((m?.[1] ?? "").replace(/[|•·].*$/, "")).replace(/[.,;:\s]+$/, "");
    return v && v.length <= RECRUITS_FOR_MAX && /[a-z]/i.test(v) ? v : undefined;
  };
  const word = "(?:recruiter|recruiting|sourcer|talent acquisition(?: partner)?)";
  return (
    pick(new RegExp(`${word}\\s*(?:,|–|—| - )\\s*([^,(|•]+)$`, "i").exec(title)) ??
    pick(new RegExp(`${word}\\s+for\\s+([^,(|•]+)$`, "i").exec(title)) ??
    pick(new RegExp(`${word}\\s*\\(([^)]+)\\)`, "i").exec(title)) ??
    pick(new RegExp(`${word}\\s+for\\s+([^,(|•@]+)`, "i").exec(headline))
  );
}

// The company named in a headline ("Talent @ Chalk", "Recruiter at Globex").
function headlineCompany(headline: string): string | null {
  const m = /(?:@|\bat\s)\s*([^|•·,()]+)/i.exec(headline);
  return m ? squash(m[1]!).split(/\s{2,}/)[0]! : null;
}

export type RankContext = { company: string; roleTitle: string; jobType: SuggestJobType; school?: string | null };
export type RankedSuggestions = Omit<PeopleSuggestions, "limit" | "periodDays" | "remaining">;

export function rankPeopleSuggestions(raw: readonly RawSearchResult[], ctx: RankContext): RankedSuggestions {
  // Dedupe by profile address; remember every search that found someone.
  const byKey = new Map<string, Parsed>();
  for (const { source, result } of raw) {
    const p = parse(result, source);
    if (!p) continue;
    const seen = byKey.get(p.key);
    if (seen) seen.sources.add(source);
    else byKey.set(p.key, p);
  }

  const { family, team } = roleParts(ctx.roleTitle);
  const familyWords = family.toLowerCase().split(" ").filter((w) => w.length > 2);
  const teamText = (team ?? "").toLowerCase();
  const school = squash(ctx.school ?? "");
  let hiddenCount = 0;
  type Candidate = { p: Parsed; title: string; company: string; demoted: boolean; score: number };
  const recruiters: Candidate[] = [];
  const hiring: Candidate[] = [];
  const schoolPeople: (Candidate & { connection: string })[] = [];

  for (const p of byKey.values()) {
    const current = p.work.find((w) => w.current && sameOrganization(w.company, ctx.company));
    if (!current) {
      hiddenCount++;
      continue;
    }
    const title = current.title;
    const company = current.company;
    const named = headlineCompany(p.headline);
    const demoted = named !== null && !sameOrganization(named, ctx.company);
    const text = `${title} ${p.headline}`.toLowerCase();
    if (RECRUITING.test(title)) {
      let score = 0;
      if (ctx.jobType === "experienced") {
        if (/technical|engineering|tech\b/i.test(title)) score += 2;
        if (familyWords.some((w) => text.includes(w))) score += 1;
      } else if (EARLY_TALENT.test(title) || EARLY_TALENT.test(p.headline)) score += 3;
      if (/recruit|sourc/i.test(title)) score += 1;
      recruiters.push({ p, title, company, demoted, score });
    } else if (MANAGING.test(title)) {
      let score = 0;
      if (teamText && text.includes(teamText)) score += 2;
      if (familyWords.some((w) => text.includes(w))) score += 1;
      hiring.push({ p, title, company, demoted, score });
    } else if (school) {
      const studied = p.education.some((e) => sameOrganization(e, school));
      const worked = !studied && p.work.some((w) => sameOrganization(w.company, school));
      if (studied || worked) schoolPeople.push({ p, title, company, demoted, score: 0, connection: `${studied ? "Studied" : "Worked"} at ${school}` });
    }
  }

  const order = (a: Candidate, b: Candidate) => Number(a.demoted) - Number(b.demoted) || b.score - a.score;
  const person = (c: Candidate, extra: Partial<SuggestedPerson> = {}): SuggestedPerson => ({
    name: clip(c.p.name, NAME_MAX),
    title: clip(c.title, TITLE_MAX),
    ...(c.company && { company: clip(c.company, TITLE_MAX) }),
    ...(c.p.location && { location: clip(c.p.location, 200) }),
    url: c.p.url,
    linkLabel: c.p.linkLabel,
    ...extra,
  });

  return {
    recruiters: recruiters
      .sort(order)
      .slice(0, SUGGEST_MAX.recruiters)
      .map((c) => {
        const tag = recruitsFor(c.title, c.p.headline);
        return person(c, tag ? { recruitsFor: tag } : {});
      }),
    hiringTeam: hiring.sort(order).slice(0, SUGGEST_MAX.hiringTeam).map((c) => person(c)),
    school: school ? schoolPeople.sort(order).slice(0, SUGGEST_MAX.school).map((c) => person(c, { connection: c.connection })) : [],
    ...(school && { schoolName: school }),
    hiddenCount,
    smallTeam: recruiters.length < SMALL_TEAM_BELOW,
  };
}
