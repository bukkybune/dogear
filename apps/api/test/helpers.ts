// Test helpers: sign in as a real test user to get a real access token.
import type { FastifyInstance } from "fastify";
import { decodeJwt } from "jose";
import { inArray } from "drizzle-orm";
import { db } from "../src/db/client";
import { applications, outreachPeople } from "../src/db/schema";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (apps/api/.env.localdev or .env.test.localdev: run pnpm db:start)`);
  return value;
}

export type TestUserNumber = 2 | 3;

// Network errors only ("fetch failed": a dropped or refused connection to
// Supabase) are retried, a few times with a short pause; this has happened
// intermittently right after heavy browser checks. Answers from Supabase
// (wrong password, rate limit) are never retried, and the final error keeps
// the underlying cause so a real problem stays visible.
async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fetch(url, init);
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  const cause = (lastError as { cause?: { code?: string; message?: string } })?.cause;
  throw new Error(
    `Network error reaching Supabase after ${attempts} attempts: ${String(lastError)}` +
      (cause ? ` (cause: ${cause.code ?? ""} ${cause.message ?? ""})` : ""),
  );
}

export async function signInTestUser(n: TestUserNumber): Promise<{ accessToken: string }> {
  const base = env("SUPABASE_URL").replace(/\/$/, "");
  const res = await fetchWithRetry(`${base}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: env("SUPABASE_PUBLISHABLE_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({
      email: env(`TEST_USER_${n}_EMAIL`),
      password: env(`TEST_USER_${n}_PASSWORD`),
    }),
  });
  const data = (await res.json()) as { access_token?: string; error_code?: string };
  if (!data.access_token) {
    throw new Error(`Could not sign in test user ${n} (${res.status} ${data.error_code ?? ""})`);
  }
  return { accessToken: data.access_token };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

// Two signed-in users, A (test user 2) and B (test user 3), with profiles,
// for ownership and isolation tests.
export async function signInTwoUsers(app: FastifyInstance) {
  const [a, b] = await Promise.all([signInTestUser(2), signInTestUser(3)]);
  const users = {
    tokenA: a.accessToken,
    tokenB: b.accessToken,
    userA: decodeJwt(a.accessToken).sub as string,
    userB: decodeJwt(b.accessToken).sub as string,
  };
  // The auth hook creates each profile on its first request.
  await app.inject({ method: "GET", url: "/me", headers: bearer(users.tokenA) });
  await app.inject({ method: "GET", url: "/me", headers: bearer(users.tokenB) });
  return users;
}

// Remove every application (and, by cascade, every status event) belonging
// to the given test users.
export const deleteApplicationsOf = (userIds: string[]) =>
  db.delete(applications).where(inArray(applications.userId, userIds));

// Remove every Outreach person (and, by cascade, their links and touches)
// belonging to the given test users. Tests delete applications directly, so
// the API's "delete people left with no job" step does not run there.
export const deletePeopleOf = (userIds: string[]) =>
  db.delete(outreachPeople).where(inArray(outreachPeople.userId, userIds));
