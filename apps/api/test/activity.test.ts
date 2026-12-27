// GET /activity: timestamps for Home's Activity chart, the caller's only.
// It returns job creation times, each job's earliest status event, its
// applied events, and interview times up to now; nothing else about a job.
// Cleanup deletes only the jobs this file created.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { applications } from "../src/db/schema";
import { bearer, signInTwoUsers } from "./helpers";

const app = buildApp();
let users: Awaited<ReturnType<typeof signInTwoUsers>>;
const created: string[] = [];

// Unique, backdated instants, so this file's rows can be told apart from
// anything else in the test accounts.
const A_SAVED = "2021-04-04T15:00:00.000Z";
const A_APPLIED_1 = "2021-04-06T15:00:00.000Z";
const A_APPLIED_2 = "2021-04-08T15:00:00.000Z";
const A_INTERVIEW_PAST = "2021-04-10T15:00:00.000Z";
const B_SAVED = "2020-03-03T15:00:00.000Z";

async function createJob(token: string, body: object) {
  const res = await app.inject({ method: "POST", url: "/applications", headers: bearer(token), payload: { company: "Activity Check Co", roleTitle: "Analyst", ...body } });
  expect(res.statusCode).toBe(201);
  created.push(res.json().id);
  return res.json();
}
const getActivity = (token?: string, url = "/activity") => app.inject({ method: "GET", url, headers: token ? bearer(token) : {} });

beforeAll(async () => {
  users = await signInTwoUsers(app);
  const a = await createJob(users.tokenA, { status: "saved", occurredAt: A_SAVED });
  for (const occurredAt of [A_APPLIED_1, A_APPLIED_2]) {
    await app.inject({ method: "PATCH", url: `/applications/${a.id}/status`, headers: bearer(users.tokenA), payload: { status: "applied", occurredAt } });
    await app.inject({ method: "PATCH", url: `/applications/${a.id}/status`, headers: bearer(users.tokenA), payload: { status: "saved", occurredAt } });
  }
  await app.inject({ method: "POST", url: `/applications/${a.id}/interviews`, headers: bearer(users.tokenA), payload: { scheduledAt: A_INTERVIEW_PAST } });
  const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
  await app.inject({ method: "POST", url: `/applications/${a.id}/interviews`, headers: bearer(users.tokenA), payload: { scheduledAt: future } });
  await createJob(users.tokenB, { status: "saved", occurredAt: B_SAVED });
});
afterAll(async () => {
  if (created.length) await db.delete(applications).where(inArray(applications.id, created));
  await app.close();
  await sql.end();
});

describe("GET /activity", () => {
  it("needs a valid token", async () => {
    expect((await getActivity()).statusCode).toBe(401);
    expect((await getActivity("not-a-token")).statusCode).toBe(401);
  });

  it("returns only timestamps, in a strict shape", async () => {
    const res = await getActivity(users.tokenA);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(["interviews", "jobs"]);
    for (const job of body.jobs) {
      expect(Object.keys(job).sort()).toEqual(["appliedAt", "createdAt", "firstEventAt"]);
      expect(typeof job.createdAt).toBe("string");
      expect(Array.isArray(job.appliedAt)).toBe(true);
    }
    for (const at of body.interviews) expect(typeof at).toBe("string");
    // Nothing about the job itself.
    expect(res.body).not.toContain("Activity Check Co");
    expect(res.body).not.toMatch(/"id"|company|roleTitle|notes|userId/);
  });

  it("the earliest event, every applied event, and only interviews up to now", async () => {
    const body = (await getActivity(users.tokenA)).json();
    const mine = body.jobs.find((j: { firstEventAt: string }) => j.firstEventAt === A_SAVED);
    expect(mine).toBeTruthy();
    expect([...mine.appliedAt].sort()).toEqual([A_APPLIED_1, A_APPLIED_2]);
    expect(body.interviews).toContain(A_INTERVIEW_PAST);
    expect(body.interviews.every((at: string) => Date.parse(at) <= Date.now())).toBe(true);
  });

  it("never returns another user's rows, either way", async () => {
    const a = (await getActivity(users.tokenA)).json();
    const b = (await getActivity(users.tokenB)).json();
    expect(a.jobs.some((j: { firstEventAt: string }) => j.firstEventAt === B_SAVED)).toBe(false);
    expect(b.jobs.some((j: { firstEventAt: string }) => j.firstEventAt === B_SAVED)).toBe(true);
    expect(b.jobs.some((j: { firstEventAt: string }) => j.firstEventAt === A_SAVED)).toBe(false);
    expect(b.interviews).not.toContain(A_INTERVIEW_PAST);
  });

  it("refuses any query key (the user comes only from the token)", async () => {
    const res = await getActivity(users.tokenA, `/activity?userId=${users.userB}`);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_input");
  });
});
