// DELETE /account. The real Supabase admin API is never called from here:
// test/setup.ts blanks SUPABASE_SERVICE_ROLE_KEY. The end-to-end test makes a
// throwaway auth user in the DEV project (straight into auth.users, then a
// normal password sign-in), gives it a row in every user-owned table, deletes
// it through the route with an admin client that removes the auth.users row
// (what Supabase's admin call does), and checks that nothing is left.
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app";
import { supabaseAuthAdmin, type AuthAdmin } from "../src/auth/admin";
import { sql } from "../src/db/client";
import { loggerOptions } from "../src/logger";
import { bearer, signInTestUser } from "./helpers";

const THROWAWAY_PREFIX = "dogear-throwaway-";
let tokenB: string;

// Every table that holds user data, with how to find the throwaway user's rows.
const USER_TABLES: Record<string, (id: string) => Promise<number>> = {
  profiles: async (id) => (await sql`select count(*)::int n from profiles where id = ${id}`)[0]!.n,
  applications: async (id) => (await sql`select count(*)::int n from applications where user_id = ${id}`)[0]!.n,
  status_events: async (id) => (await sql`select count(*)::int n from status_events e join applications a on a.id = e.application_id where a.user_id = ${id}`)[0]!.n,
  interviews: async (id) => (await sql`select count(*)::int n from interviews i join applications a on a.id = i.application_id where a.user_id = ${id}`)[0]!.n,
  outreach_people: async (id) => (await sql`select count(*)::int n from outreach_people where user_id = ${id}`)[0]!.n,
  outreach_links: async (id) => (await sql`select count(*)::int n from outreach_links l join outreach_people p on p.id = l.person_id where p.user_id = ${id}`)[0]!.n,
  outreach_touches: async (id) => (await sql`select count(*)::int n from outreach_touches t join outreach_people p on p.id = t.person_id where p.user_id = ${id}`)[0]!.n,
  authorization_periods: async (id) => (await sql`select count(*)::int n from authorization_periods where user_id = ${id}`)[0]!.n,
  employment_records: async (id) => (await sql`select count(*)::int n from employment_records r join authorization_periods p on p.id = r.authorization_period_id where p.user_id = ${id}`)[0]!.n,
  authorization_setup: async (id) => (await sql`select count(*)::int n from authorization_setup where user_id = ${id}`)[0]!.n,
  calendar_categories: async (id) => (await sql`select count(*)::int n from calendar_categories where user_id = ${id}`)[0]!.n,
  calendar_events: async (id) => (await sql`select count(*)::int n from calendar_events where user_id = ${id}`)[0]!.n,
  people_lookups: async (id) => (await sql`select count(*)::int n from people_lookups where user_id = ${id}`)[0]!.n,
};

async function makeThrowawayUser() {
  const id = randomUUID();
  const email = `${THROWAWAY_PREFIX}${id.slice(0, 8)}@example.com`;
  const password = `Pw-${randomUUID()}`;
  await sql`
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', ${id}, 'authenticated', 'authenticated', ${email},
      extensions.crypt(${password}, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')`;
  await sql`
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (${randomUUID()}, ${id}, ${id}, ${JSON.stringify({ sub: id, email, email_verified: true })}::jsonb, 'email', now(), now(), now())`;
  const base = process.env.SUPABASE_URL!.replace(/\/$/, "");
  const res = await fetch(`${base}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new Error(`throwaway sign-in failed (status ${res.status})`);
  return { id, email, token: body.access_token };
}

// What Supabase's admin call does to the database: removes the auth.users row.
const sqlAdmin = (): AuthAdmin & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    async deleteUser(userId) {
      calls.push(userId);
      await sql`delete from auth.users where id = ${userId}`;
    },
  };
};
const noopAdmin: AuthAdmin = { deleteUser: async () => undefined };

beforeAll(async () => {
  ({ accessToken: tokenB } = await signInTestUser(3));
});
afterAll(async () => {
  // A failed run must not leave throwaway users behind.
  await sql`delete from auth.users where email like ${`${THROWAWAY_PREFIX}%@example.com`}`;
  await sql.end();
});

describe("DELETE /account", () => {
  it("deletes the auth user and every row of theirs in every table; the old token then gets 401", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(chunk.toString()), done()) });
    process.env.PEOPLE_PROVIDER = "fake";
    const admin = sqlAdmin();
    const app = buildApp({ logger: { ...loggerOptions, stream } }, { authAdmin: admin });
    delete process.env.PEOPLE_PROVIDER;
    const user = await makeThrowawayUser();
    const h = bearer(user.token);
    const post = async (url: string, payload?: object) => {
      const res = await app.inject({ method: "POST", url, headers: h, ...(payload && { payload }) });
      expect(res.statusCode, url).toBeLessThan(300);
      return res.json();
    };

    // A row in every user-owned table.
    const job = await post("/applications", { company: "Throwaway Co", roleTitle: "Analyst", status: "applied" });
    await post(`/applications/${job.id}/interviews`, { scheduledAt: "2027-01-05T15:00:00Z" });
    const person = await post(`/applications/${job.id}/people`, { name: "Made Up Person" });
    await post(`/people/${person.id}/touches`, { kind: "message", occurredOn: "2026-12-01" });
    const period = await post("/authorization/periods", { type: "opt", startDate: "2026-01-01", endDate: "2026-12-31" });
    await post(`/authorization/periods/${period.id}/jobs`, { employer: "Globex", startDate: "2026-02-01", hoursPerWeek: 40, paid: true, relatedToField: true });
    expect((await app.inject({ method: "PUT", url: "/authorization/setup", headers: h, payload: { skipped: true } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/calendar/categories", headers: h })).statusCode).toBe(200);
    const category = await post("/calendar/categories", { name: "Throwaway", color: "blue" });
    await post("/calendar/events", { title: "Career fair", date: "2027-01-10", categoryId: category.id });
    await post(`/applications/${job.id}/people-suggestions`);

    for (const [table, count] of Object.entries(USER_TABLES)) expect(await count(user.id), `${table} before`).toBeGreaterThan(0);

    const res = await app.inject({ method: "DELETE", url: "/account", headers: h });
    expect(res.statusCode).toBe(204);
    expect(admin.calls).toEqual([user.id]);
    for (const [table, count] of Object.entries(USER_TABLES)) expect(await count(user.id), `${table} after`).toBe(0);
    expect((await sql`select count(*)::int n from auth.users where id = ${user.id}`)[0]!.n).toBe(0);
    expect((await sql`select count(*)::int n from auth.identities where user_id = ${user.id}`)[0]!.n).toBe(0);

    // The token is still unexpired, but its user is gone: signed out.
    expect((await app.inject({ method: "GET", url: "/me", headers: h })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/applications", headers: h, payload: { company: "X", roleTitle: "Y" } })).statusCode).toBe(401);

    // Logged as the event only: no id, no email.
    await app.close();
    const log = lines.join("");
    expect(log).toContain("account deleted");
    expect(log).not.toContain(user.id);
    expect(log).not.toContain(user.email);
  });

  it("needs a valid token", async () => {
    const app = buildApp({}, { authAdmin: noopAdmin });
    expect((await app.inject({ method: "DELETE", url: "/account" })).statusCode).toBe(401);
    await app.close();
  });

  it("any key in the body is 400, and nothing is deleted", async () => {
    const admin = { deleteUser: vi.fn(async () => undefined) };
    const app = buildApp({}, { authAdmin: admin });
    for (const payload of [{ confirm: true }, { userId: "someone" }, { password: "x" }]) {
      const res = await app.inject({ method: "DELETE", url: "/account", headers: bearer(tokenB), payload });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
    expect(admin.deleteUser).not.toHaveBeenCalled();
    await app.close();
  });

  it("without the service role key: 503 unavailable", async () => {
    const app = buildApp({}, { authAdmin: null });
    const res = await app.inject({ method: "DELETE", url: "/account", headers: bearer(tokenB) });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: { code: "unavailable", message: "Account deletion isn't available right now." } });
    await app.close();
  });

  it("an admin API failure is 502 with no upstream text", async () => {
    const failing: AuthAdmin = supabaseAuthAdmin("https://example.supabase.co", "k", {
      fetchImpl: (async () => new Response("detail about the user", { status: 500 })) as unknown as typeof fetch,
    });
    const app = buildApp({}, { authAdmin: failing });
    const res = await app.inject({ method: "DELETE", url: "/account", headers: bearer(tokenB) });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: { code: "unavailable", message: "Account deletion isn't available right now." } });
    await app.close();
  });

  it("at most 3 per hour per user: the 4th is 429 rate_limited with Retry-After", async () => {
    const saved = process.env.RATE_LIMIT_MULTIPLIER;
    process.env.RATE_LIMIT_MULTIPLIER = "1";
    const app = buildApp({}, { authAdmin: noopAdmin });
    await app.ready();
    process.env.RATE_LIMIT_MULTIPLIER = saved;
    for (let i = 0; i < 3; i++) expect((await app.inject({ method: "DELETE", url: "/account", headers: bearer(tokenB) })).statusCode).toBe(204);
    const res = await app.inject({ method: "DELETE", url: "/account", headers: bearer(tokenB) });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: { code: "rate_limited", message: "Too many requests. Wait a moment and try again." } });
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    await app.close();
  });
});

describe("the Supabase admin client", () => {
  it("calls the admin users endpoint with the key in the apikey header (and Authorization only for a JWT key)", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => (seen.push({ url, init }), new Response(null, { status: 200 }))) as unknown as typeof fetch;
    await supabaseAuthAdmin("https://ref.supabase.co/", "sb_secret_test", { fetchImpl }).deleteUser("u-1");
    await supabaseAuthAdmin("https://ref.supabase.co", "eyJ.test.jwt", { fetchImpl }).deleteUser("u-2");
    expect(seen[0]!.url).toBe("https://ref.supabase.co/auth/v1/admin/users/u-1");
    expect(seen[0]!.init.method).toBe("DELETE");
    expect(seen[0]!.init.headers).toEqual({ apikey: "sb_secret_test" });
    expect(seen[1]!.init.headers).toEqual({ apikey: "eyJ.test.jwt", authorization: "Bearer eyJ.test.jwt" });
  });

  it("an already deleted user (404) is fine; other errors and timeouts fail without their text", async () => {
    const respond = (status: number) => (async () => new Response("secret upstream text", { status })) as unknown as typeof fetch;
    await expect(supabaseAuthAdmin("https://r.supabase.co", "k", { fetchImpl: respond(404) }).deleteUser("u")).resolves.toBeUndefined();
    const err = await supabaseAuthAdmin("https://r.supabase.co", "k", { fetchImpl: respond(500) }).deleteUser("u").catch((e) => e);
    expect(err.reason).toBe("http");
    expect(String(err.message)).not.toContain("secret");
    const timeout = (async () => {
      const e = new Error("t");
      e.name = "TimeoutError";
      throw e;
    }) as unknown as typeof fetch;
    await expect(supabaseAuthAdmin("https://r.supabase.co", "k", { fetchImpl: timeout }).deleteUser("u")).rejects.toMatchObject({ reason: "timeout" });
  });
});
