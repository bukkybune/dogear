// "Suggest people": the people-search provider behind a small interface, so
// tests and Chrome checks never call the real one.
//
// - Exa (https://exa.ai): used when EXA_API_KEY is set. The key stays on the
//   server: it is read here, sent only to Exa, and never logged or returned.
// - The fake: made-up people, chosen only by PEOPLE_PROVIDER=fake, and never
//   when NODE_ENV is production.
// - Neither: no provider; the route answers 503 suggestions_unavailable.

export type PeopleSearchResult = { results: unknown[]; costDollars: number | null };

export interface PeopleProvider {
  readonly name: "exa" | "fake";
  search(query: string): Promise<PeopleSearchResult>;
}

// A failed or slow search. Carries only a reason: never the provider's own
// error text, which could repeat the query or other data.
export class ProviderError extends Error {
  constructor(readonly reason: "timeout" | "http" | "network" | "invalid") {
    super(`people search failed: ${reason}`);
    this.name = "ProviderError";
  }
}

export const PEOPLE_SEARCH_TIMEOUT_MS = 8000;
const EXA_SEARCH_URL = "https://api.exa.ai/search";

export function exaProvider(
  apiKey: string,
  { fetchImpl = fetch, timeoutMs = PEOPLE_SEARCH_TIMEOUT_MS }: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): PeopleProvider {
  return {
    name: "exa",
    async search(query) {
      let response: Response;
      try {
        response = await fetchImpl(EXA_SEARCH_URL, {
          method: "POST",
          headers: { "x-api-key": apiKey, "content-type": "application/json" },
          body: JSON.stringify({ query, category: "people", type: "auto", numResults: 5, contents: { highlights: true } }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const name = (error as { name?: string })?.name;
        throw new ProviderError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
      }
      if (!response.ok) throw new ProviderError("http");
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new ProviderError("invalid");
      }
      const data = body as { results?: unknown; costDollars?: { total?: unknown } };
      if (!Array.isArray(data.results)) throw new ProviderError("invalid");
      const cost = data.costDollars?.total;
      return { results: data.results, costDollars: typeof cost === "number" ? cost : null };
    },
  };
}

// --- The fake --------------------------------------------------------------------
// Made-up people shaped like Exa's results. The company in the query picks a
// case: "Failing Search" fails, "Slow Search" times out, "Nobody Here" finds
// no one, "Tiny Team" has a small team; anything else gets a full company.

const FIRST = ["Jordan", "Avery", "Riley", "Morgan", "Quinn", "Rowan", "Emerson", "Sasha", "Devon", "Harper", "Kai", "Reese"];
const LAST = ["Ellis", "Okafor", "Lindqvist", "Marsh", "Tanaka", "Abara", "Novak", "Castillo", "Whitlock", "Ferreira", "Haddad", "Brennan"];

type FakePerson = { title: string; company: string; current?: boolean; education?: string[]; workedAt?: string; headline?: string; url?: string | null };

function fakeResult(i: number, p: FakePerson) {
  const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`;
  const slug = name.toLowerCase().replace(/\W+/g, "-");
  const work = [
    { title: p.title, location: "Seattle, Washington", dates: { from: "2023-03", to: p.current === false ? "2025-06" : null }, company: { id: "c1", name: p.company } },
    ...(p.workedAt ? [{ title: "Student Assistant", location: "Nashville, Tennessee", dates: { from: "2018-09", to: "2021-05" }, company: { id: "c2", name: p.workedAt } }] : []),
  ];
  return {
    id: `fake-${slug}`,
    title: name,
    ...(p.url !== null && { url: p.url ?? `https://www.linkedin.com/in/${slug}-fake` }),
    publishedDate: "2026-01-01T00:00:00.000Z",
    highlights: [`# ${name} ${p.headline ?? `${p.title} at ${p.company}`} Seattle, Washington, United States 500 connections`],
    entities: [
      {
        id: `e-${slug}`,
        type: "person",
        version: 1,
        properties: {
          name,
          location: "Seattle, Washington, United States",
          workHistory: work,
          educationHistory: (p.education ?? []).map((school) => ({ school: { name: school }, degree: "Bachelor's", dates: { from: "2017", to: "2021" } })),
        },
      },
    ],
  };
}

const companyIn = (query: string) => {
  const i = query.lastIndexOf(" at ");
  return i >= 0 ? query.slice(i + 4).trim() : "Company";
};
const isHiringTeamQuery = (query: string) => /^(engineering|hiring) manager\b/i.test(query);

export function fakeProvider(): PeopleProvider {
  return {
    name: "fake",
    async search(query) {
      const company = companyIn(query);
      if (/^failing search/i.test(company)) throw new ProviderError("http");
      if (/^slow search/i.test(company)) throw new ProviderError("timeout");
      if (/^nobody here/i.test(company)) return { results: [], costDollars: 0.007 };
      const school = /^(.+?) alumni working at /i.exec(query)?.[1];
      let people: FakePerson[];
      if (school) {
        people = [
          { title: "Software Engineer", company, education: [school] },
          { title: "Data Analyst", company, workedAt: school },
          { title: "Product Designer", company, headline: `Proud ${school} alum, designer at ${company}` },
        ];
      } else if (/^tiny team/i.test(company)) {
        people = [
          { title: "Human Resources Generalist", company },
          { title: "Application Developer", company },
          { title: "IT Manager", company },
        ];
      } else if (isHiringTeamQuery(query)) {
        people = [
          { title: "Engineering Manager", company, headline: `Engineering Manager, Platform at ${company}` },
          { title: "Director of Engineering", company },
          { title: "Senior Engineering Manager", company, current: false },
          { title: "Software Engineer", company },
        ];
      } else {
        people = [
          { title: "Technical Recruiter, Cloud & AI", company },
          { title: "University Recruiter", company },
          { title: "Senior Recruiter", company, headline: `Senior Recruiter at ${company}` },
          { title: "Talent Acquisition Partner", company, url: "https://careers.example.com/team/talent-partner" },
          { title: "Early Careers Recruiter", company },
          { title: "Recruiting Coordinator", company, url: null },
          { title: "Recruiter", company, current: false },
        ];
      }
      const offset = school ? 20 : isHiringTeamQuery(query) ? 10 : 0;
      return { results: people.map((p, i) => fakeResult(offset + i, p)), costDollars: 0.007 };
    },
  };
}

// --- Choosing ----------------------------------------------------------------------

export function selectPeopleProvider(source: NodeJS.ProcessEnv = process.env): PeopleProvider | null {
  if (source.PEOPLE_PROVIDER === "fake" && source.NODE_ENV !== "production") return fakeProvider();
  const key = source.EXA_API_KEY?.trim();
  return key ? exaProvider(key) : null;
}

// The global monthly safety cap (all users), from EXA_MONTHLY_LOOKUP_CAP.
export const MONTHLY_LOOKUP_CAP_DEFAULT = 1000;
export function monthlyLookupCap(source: NodeJS.ProcessEnv = process.env): number {
  const value = Number(source.EXA_MONTHLY_LOOKUP_CAP);
  return Number.isInteger(value) && value > 0 ? value : MONTHLY_LOOKUP_CAP_DEFAULT;
}
