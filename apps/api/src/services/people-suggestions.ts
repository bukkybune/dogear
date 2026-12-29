import { and, count, eq, gte, sql } from "drizzle-orm";
import {
  buildSuggestQueries,
  lookupLimitMessage,
  peopleSuggestionsSchema,
  rankPeopleSuggestions,
  type PeopleSuggestions,
  type RawSearchResult,
  type SuggestSource,
} from "@dogear/shared";
import type { Db } from "../db/client";
import { applications, peopleLookups, profiles } from "../db/schema";
import { ApiError, notFound } from "../errors";
import { ProviderError, type PeopleProvider } from "../people/provider";
import { peopleLookupSettings } from "../settings";

// "Suggest people": the lookup limit (PEOPLE_LOOKUP_LIMIT every
// PEOPLE_LOOKUP_PERIOD_DAYS, rolling) counts lookups, not searches. One lookup runs 2 searches (recruiters, hiring team), or
// 3 when the user has a School saved. Queries are built from stored data
// only. Nothing about the people found is stored or logged.

const unavailable = (status: 502 | 503) => new ApiError(status, "suggestions_unavailable", "Suggestions aren't available right now.");

// Counts, status and cost only: never a name, title, link or query.
export type LookupStats = { searches: number; results: number; shown: number; hidden: number; costDollars: number | null };

export async function suggestPeople(
  db: Db,
  userId: string,
  applicationId: string,
  provider: PeopleProvider | null,
  monthlyCap: number,
): Promise<{ body: PeopleSuggestions; stats: LookupStats }> {
  const [job] = await db
    .select({ company: applications.company, roleTitle: applications.roleTitle })
    .from(applications)
    .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)));
  if (!job) throw notFound("Application not found.");
  if (!provider) throw unavailable(503);

  // Count and record the lookup with the profile row locked, so two lookups
  // sent at once cannot both pass the limit. The monthly cap counts every
  // user's lookups: the API connects as the table owner (RLS has no policies
  // and is not forced), so no row-level security is worked around here.
  const { limit, periodDays } = peopleLookupSettings();
  const { school, remaining } = await db.transaction(async (tx) => {
    const [profile] = await tx.select({ school: profiles.school }).from(profiles).where(eq(profiles.id, userId)).for("update");
    const [inPeriod] = await tx
      .select({ n: count() })
      .from(peopleLookups)
      .where(and(eq(peopleLookups.userId, userId), gte(peopleLookups.createdAt, sql`now() - make_interval(days => ${periodDays})`)));
    const used = inPeriod?.n ?? 0;
    if (used >= limit) throw new ApiError(429, "lookup_limit", lookupLimitMessage({ limit, periodDays }));
    const [month] = await tx.select({ n: count() }).from(peopleLookups).where(gte(peopleLookups.createdAt, sql`date_trunc('month', now())`));
    if ((month?.n ?? 0) >= monthlyCap) throw unavailable(503);
    await tx.insert(peopleLookups).values({ userId });
    return { school: profile?.school ?? null, remaining: limit - used - 1 };
  });

  const queries = buildSuggestQueries(job, school);
  const searches: [SuggestSource, string][] = [
    ["recruiters", queries.recruiters],
    ["hiringTeam", queries.hiringTeam],
    ...(queries.school ? [["school", queries.school] as [SuggestSource, string]] : []),
  ];
  let found;
  try {
    found = await Promise.all(searches.map(async ([source, query]) => ({ source, ...(await provider.search(query)) })));
  } catch (error) {
    if (error instanceof ProviderError) throw new ProviderFailure(error.reason, searches.length);
    throw error;
  }

  const raw: RawSearchResult[] = found.flatMap(({ source, results }) => results.map((result) => ({ source, result })));
  const ranked = rankPeopleSuggestions(raw, { company: job.company, roleTitle: job.roleTitle, jobType: queries.jobType, school });
  // The schema keeps only the allowed fields; anything else would be a bug.
  const body = peopleSuggestionsSchema.parse({ ...ranked, limit, periodDays, remaining });
  const costs = found.map((f) => f.costDollars).filter((c): c is number => c !== null);
  return {
    body,
    stats: {
      searches: searches.length,
      results: raw.length,
      shown: body.recruiters.length + body.hiringTeam.length + body.school.length,
      hidden: body.hiddenCount,
      costDollars: costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) * 10000) / 10000 : null,
    },
  };
}

// A provider failure, mapped by the route to 502 (after logging its reason).
export class ProviderFailure extends ApiError {
  constructor(
    readonly reason: ProviderError["reason"],
    readonly searches: number,
  ) {
    super(502, "suggestions_unavailable", "Suggestions aren't available right now.");
  }
}
