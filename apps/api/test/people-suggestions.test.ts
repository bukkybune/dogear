// POST /applications/:id/people-suggestions ("Suggest people"), with the fake
// provider only: test/setup.ts blanks EXA_API_KEY, so the real Exa can never
// be called from here. Test users 2 and 3; cleanup deletes this file's jobs,
// the two users' lookup rows, and puts test user 2's School back.
import { Writable } from "node:stream";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray, sql as dsql } from "drizzle-orm";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { outreachPeople, peopleLookups, profiles } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { exaProvider, fakeProvider, ProviderError, selectPeopleProvider } from "../src/people/provider";
import { bearer, signInTwoUsers } from "./helpers";

let users: Awaited<ReturnType<typeof signInTwoUsers>>;
let schoolBefore: string | null = null;
const created: string[] = [];
const fakeApp = () => {
  process.env.PEOPLE_PROVIDER = "fake";
  try {
    return buildApp();
  } finally {
    delete process.env.PEOPLE_PROVIDER;
  }
};
const app = fakeApp();

async function job(company: string, roleTitle = "Software Engineer II, Azure Networking", token = users.tokenA) {
  const res = await app.inject({ method: "POST", url: "/applications", headers: bearer(token), payload: { company, roleTitle } });
  expect(res.statusCode).toBe(201);
  created.push(res.json().id);
  return res.json().id as string;
}
const suggest = (id: string, token = users.tokenA, payload?: object, target = app) =>
  target.inject({ method: "POST", url: `/applications/${id}/people-suggestions`, headers: bearer(token), ...(payload !== undefined && { payload }) });
const clearLookups = () => db.delete(peopleLookups).where(inArray(peopleLookups.userId, [users.userA, users.userB]));
const setSchool = (school: string | null) => db.update(profiles).set({ school }).where(eq(profiles.id, users.userA));

beforeAll(async () => {
  users = await signInTwoUsers(app);
  schoolBefore = (await db.select({ school: profiles.school }).from(profiles).where(eq(profiles.id, users.userA)))[0]?.school ?? null;
});
beforeEach(async () => {
  await clearLookups();
  await setSchool(null);
});
afterEach(() => {
  delete process.env.EXA_MONTHLY_LOOKUP_CAP;
});
afterAll(async () => {
  for (const id of created) await app.inject({ method: "DELETE", url: `/applications/${id}`, headers: bearer(users.tokenA) });
  await clearLookups();
  await setSchool(schoolBefore);
  await app.close();
  await sql.end();
});

describe("POST /applications/:id/people-suggestions", () => {
  it("needs a valid token", async () => {
    const id = await job("Contoso Suggest");
    expect((await app.inject({ method: "POST", url: `/applications/${id}/people-suggestions` })).statusCode).toBe(401);
  });

  it("returns three groups in the schema's shape only, and the lookups left today", async () => {
    const id = await job("Contoso Suggest");
    const res = await suggest(id);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(["hiddenCount", "hiringTeam", "limit", "periodDays", "recruiters", "remaining", "school", "smallTeam"]);
    expect(body).toMatchObject({ limit: 10, periodDays: 1, remaining: 9 });
    expect(body.recruiters.length).toBeGreaterThan(0);
    expect(body.hiringTeam.length).toBeGreaterThan(0);
    expect(body.school).toEqual([]);
    expect(body.hiddenCount).toBeGreaterThan(0);
    const allowed = ["company", "connection", "linkLabel", "location", "name", "recruitsFor", "title", "url"];
    // Each person carries the company as their own profile names it.
    expect(body.recruiters.every((p: { company?: string }) => p.company === "Contoso Suggest")).toBe(true);
    for (const p of [...body.recruiters, ...body.hiringTeam]) expect(Object.keys(p).every((k) => allowed.includes(k))).toBe(true);
    expect(res.body).not.toMatch(/workHistory|educationHistory|highlights|entities|publishedDate|costDollars/);
    // The second lookup counts once more.
    expect((await suggest(id)).json().remaining).toBe(8);
  });

  it("an empty JSON body is fine; any key in the body is 400", async () => {
    const id = await job("Contoso Suggest");
    expect((await suggest(id, users.tokenA, {})).statusCode).toBe(200);
    for (const payload of [{ company: "Other" }, { userId: users.userB }, { query: "x" }]) {
      const res = await suggest(id, users.tokenA, payload);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
  });

  it("another user's application, an unknown id or a malformed id is 404, and no lookup is counted", async () => {
    const id = await job("Contoso Suggest");
    expect((await suggest(id, users.tokenB)).statusCode).toBe(404);
    expect((await suggest("00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
    expect((await suggest("nope")).statusCode).toBe(404);
    const rows = await db.select().from(peopleLookups).where(inArray(peopleLookups.userId, [users.userA, users.userB]));
    expect(rows).toHaveLength(0);
  });

  it("with no provider (no key): 503 suggestions_unavailable, nothing counted", async () => {
    const off = buildApp({}, { peopleProvider: null });
    const id = await job("Contoso Suggest");
    const res = await suggest(id, users.tokenA, undefined, off);
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("suggestions_unavailable");
    expect(await db.select().from(peopleLookups).where(eq(peopleLookups.userId, users.userA))).toHaveLength(0);
    await off.close();
  });

  it("the 11th lookup in 24 hours is 429 lookup_limit; older lookups do not count", async () => {
    const id = await job("Contoso Suggest");
    await db.insert(peopleLookups).values(Array.from({ length: 9 }, () => ({ userId: users.userA })));
    await db.insert(peopleLookups).values({ userId: users.userA, createdAt: dsql`now() - interval '25 hours'` as unknown as Date });
    expect((await suggest(id)).json().remaining).toBe(0);
    const res = await suggest(id);
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatchObject({ code: "lookup_limit", message: "You've used your 10 suggestions for today. Try again later." });
    // Another user is not affected.
    const other = await job("Contoso Suggest", "Analyst", users.tokenB);
    expect((await suggest(other, users.tokenB)).statusCode).toBe(200);
  });

  it("the limit follows PEOPLE_LOOKUP_LIMIT and PEOPLE_LOOKUP_PERIOD_DAYS (30: monthly), also in GET /me", async () => {
    process.env.PEOPLE_LOOKUP_LIMIT = "3";
    process.env.PEOPLE_LOOKUP_PERIOD_DAYS = "30";
    try {
      const id = await job("Contoso Suggest");
      // A lookup 20 days ago still counts in a 30-day period.
      await db.insert(peopleLookups).values({ userId: users.userA, createdAt: dsql`now() - interval '20 days'` as unknown as Date });
      expect((await suggest(id)).json()).toMatchObject({ limit: 3, periodDays: 30, remaining: 1 });
      expect((await suggest(id)).json().remaining).toBe(0);
      const res = await suggest(id);
      expect(res.statusCode).toBe(429);
      expect(res.json().error).toMatchObject({ code: "lookup_limit", message: "You've used your 3 suggestions for this month. Try again later." });
      const me = (await app.inject({ method: "GET", url: "/me", headers: bearer(users.tokenA) })).json();
      expect(me.peopleLookups).toEqual({ limit: 3, periodDays: 30 });
    } finally {
      delete process.env.PEOPLE_LOOKUP_LIMIT;
      delete process.env.PEOPLE_LOOKUP_PERIOD_DAYS;
    }
    expect((await app.inject({ method: "GET", url: "/me", headers: bearer(users.tokenA) })).json().peopleLookups).toEqual({ limit: 10, periodDays: 1 });
  });

  it("at most 5 a minute per user (on top of the lookup limit): the 6th is 429 rate_limited", async () => {
    const saved = process.env.RATE_LIMIT_MULTIPLIER;
    process.env.RATE_LIMIT_MULTIPLIER = "1";
    process.env.PEOPLE_PROVIDER = "fake";
    const limited = buildApp();
    await limited.ready();
    process.env.RATE_LIMIT_MULTIPLIER = saved;
    delete process.env.PEOPLE_PROVIDER;
    const id = await job("Nobody Here");
    for (let i = 0; i < 5; i++) expect((await suggest(id, users.tokenA, undefined, limited)).statusCode).toBe(200);
    const res = await suggest(id, users.tokenA, undefined, limited);
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("rate_limited");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    await limited.close();
  });

  it("the monthly safety cap (EXA_MONTHLY_LOOKUP_CAP, all users) gives 503", async () => {
    const id = await job("Contoso Suggest");
    process.env.EXA_MONTHLY_LOOKUP_CAP = "1";
    await db.insert(peopleLookups).values({ userId: users.userB });
    const res = await suggest(id);
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("suggestions_unavailable");
  });

  it("a provider timeout or failure is 502, with no provider text", async () => {
    for (const company of ["Slow Search", "Failing Search"]) {
      const res = await suggest(await job(company));
      expect(res.statusCode).toBe(502);
      expect(res.json()).toEqual({ error: { code: "suggestions_unavailable", message: "Suggestions aren't available right now." } });
    }
  });

  it("nobody found: empty groups, smallTeam true", async () => {
    const body = (await suggest(await job("Nobody Here"))).json();
    expect(body).toMatchObject({ recruiters: [], hiringTeam: [], school: [], hiddenCount: 0, smallTeam: true });
  });

  it("the school search runs only when a School is saved, and its group needs a real connection", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(chunk.toString()), done()) });
    process.env.PEOPLE_PROVIDER = "fake";
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    delete process.env.PEOPLE_PROVIDER;
    const id = await job("Contoso Suggest");
    const without = (await suggest(id, users.tokenA, undefined, logged)).json();
    expect(without.school).toEqual([]);
    expect(without).not.toHaveProperty("schoolName");
    await setSchool("Fisk University");
    const withSchool = (await suggest(id, users.tokenA, undefined, logged)).json();
    expect(withSchool.schoolName).toBe("Fisk University");
    expect(withSchool.school.map((p: { connection: string }) => p.connection).sort()).toEqual(["Studied at Fisk University", "Worked at Fisk University"]);
    await logged.close();
    const searches = lines.map((l) => JSON.parse(l)).filter((l) => l.peopleSuggestions).map((l) => l.peopleSuggestions.searches);
    expect(searches).toEqual([2, 3]);
  });

  it("stores and logs nothing about the people found: logs carry counts, status, duration and cost only", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(chunk.toString()), done()) });
    process.env.PEOPLE_PROVIDER = "fake";
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    delete process.env.PEOPLE_PROVIDER;
    await setSchool("Fisk University");
    const peopleBefore = await db.select({ id: outreachPeople.id }).from(outreachPeople).where(eq(outreachPeople.userId, users.userA));
    const id = await job("Contoso Suggest");
    const body = (await suggest(id, users.tokenA, undefined, logged)).json();
    await suggest(await job("Slow Search"), users.tokenA, undefined, logged);
    await logged.close();
    const log = lines.join("");
    const names = [...body.recruiters, ...body.hiringTeam, ...body.school];
    expect(names.length).toBeGreaterThan(0);
    for (const p of names) {
      expect(log).not.toContain(p.name);
      expect(log).not.toContain(p.title);
      expect(log).not.toContain(p.url);
    }
    expect(log).not.toMatch(/Contoso Suggest|Fisk|Azure|recruiter hiring|alumni/i);
    const entries = lines.map((l) => JSON.parse(l)).filter((l) => l.peopleSuggestions).map((l) => l.peopleSuggestions);
    expect(Object.keys(entries[0]).sort()).toEqual(["costDollars", "durationMs", "hidden", "results", "searches", "shown", "status"]);
    expect(entries[1]).toMatchObject({ status: "failed", reason: "timeout", searches: 3 });
    // The lookup table holds who and when only; Outreach did not change.
    const columns = await sql`select column_name from information_schema.columns where table_name = 'people_lookups' order by column_name`;
    expect(columns.map((c) => c.column_name)).toEqual(["created_at", "id", "user_id"]);
    const peopleAfter = await db.select({ id: outreachPeople.id }).from(outreachPeople).where(eq(outreachPeople.userId, users.userA));
    expect(peopleAfter).toHaveLength(peopleBefore.length);
  });
});

describe("the provider", () => {
  it("the fake is chosen only by PEOPLE_PROVIDER=fake, never in production; Exa needs a key", () => {
    expect(selectPeopleProvider({ PEOPLE_PROVIDER: "fake" })?.name).toBe("fake");
    expect(selectPeopleProvider({ PEOPLE_PROVIDER: "fake", NODE_ENV: "production" })).toBeNull();
    expect(selectPeopleProvider({ PEOPLE_PROVIDER: "fake", NODE_ENV: "production", EXA_API_KEY: "k" })?.name).toBe("exa");
    expect(selectPeopleProvider({ EXA_API_KEY: "  " })).toBeNull();
    expect(selectPeopleProvider({})).toBeNull();
  });

  it("Exa: a slow answer times out; an error status or a bad body fails without its text", async () => {
    const hang = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    await expect(exaProvider("k", { fetchImpl: hang as unknown as typeof fetch, timeoutMs: 30 }).search("q")).rejects.toMatchObject({ reason: "timeout" });
    const failing = vi.fn(async () => new Response("secret upstream detail about a person", { status: 500 }));
    const err = await exaProvider("k", { fetchImpl: failing as unknown as typeof fetch }).search("q").catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.reason).toBe("http");
    expect(String(err.message)).not.toContain("secret");
    const bad = vi.fn(async () => new Response(JSON.stringify({ nope: true }), { status: 200 }));
    await expect(exaProvider("k", { fetchImpl: bad as unknown as typeof fetch }).search("q")).rejects.toMatchObject({ reason: "invalid" });
  });

  it("Exa: sends the people category, auto, 5 results with highlights, and the key only in its header", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const ok = vi.fn(async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ results: [], costDollars: { total: 0.007 } }), { status: 200 });
    });
    const res = await exaProvider("test-key-value", { fetchImpl: ok as unknown as typeof fetch }).search("recruiter at Acme");
    expect(res).toEqual({ results: [], costDollars: 0.007 });
    expect(seen[0]!.url).toBe("https://api.exa.ai/search");
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ query: "recruiter at Acme", category: "people", type: "auto", numResults: 5, contents: { highlights: true } });
    expect(String(seen[0]!.init.body)).not.toContain("test-key-value");
    expect((seen[0]!.init.headers as Record<string, string>)["x-api-key"]).toBe("test-key-value");
  });

  it("the fake has no network access and makes up its people", async () => {
    const r = await fakeProvider().search("technical recruiter hiring software engineers at Contoso");
    expect(r.results.length).toBeGreaterThan(0);
  });
});
