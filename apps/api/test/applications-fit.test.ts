// Work authorization fit and closing date on a job (migration 0010): the
// user's own answers, never a fact about the company. Cleanup deletes only
// the jobs this file created, never the rest of the test users' data.
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { applications } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { bearer, signInTwoUsers } from "./helpers";

const app = buildApp();
let users: Awaited<ReturnType<typeof signInTwoUsers>>;
const created: string[] = [];

beforeAll(async () => {
  users = await signInTwoUsers(app);
});
afterAll(async () => {
  if (created.length) await db.delete(applications).where(inArray(applications.id, created));
  await app.close();
  await sql.end();
});

async function createJob(token: string, extra: object = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/applications",
    headers: bearer(token),
    payload: { company: "Fit Check Co", roleTitle: "Data Analyst", ...extra },
  });
  expect(res.statusCode).toBe(201);
  created.push(res.json().id);
  return res.json();
}
const patch = (token: string, id: string, payload: object) =>
  app.inject({ method: "PATCH", url: `/applications/${id}`, headers: bearer(token), payload });

describe("work authorization fit and closing date", () => {
  it("a new job starts with unknown answers, no note and no closing date", async () => {
    const job = await createJob(users.tokenA);
    expect(job).toMatchObject({ optFit: "unknown", sponsorship: "unknown", workAuthNote: null, closesOn: null });
  });

  it("can be set on create", async () => {
    const job = await createJob(users.tokenA, { optFit: "yes", sponsorship: "no", workAuthNote: " From the posting ", closesOn: "2026-12-31" });
    expect(job).toMatchObject({ optFit: "yes", sponsorship: "no", workAuthNote: "From the posting", closesOn: "2026-12-31" });
  });

  it("PATCH changes each field on its own and leaves the others", async () => {
    const job = await createJob(users.tokenA);
    expect((await patch(users.tokenA, job.id, { optFit: "yes" })).json()).toMatchObject({ optFit: "yes", sponsorship: "unknown" });
    expect((await patch(users.tokenA, job.id, { sponsorship: "no" })).json()).toMatchObject({ optFit: "yes", sponsorship: "no" });
    expect((await patch(users.tokenA, job.id, { workAuthNote: "Recruiter said OPT is fine" })).json()).toMatchObject({
      workAuthNote: "Recruiter said OPT is fine",
      optFit: "yes",
    });
    const res = await patch(users.tokenA, job.id, { closesOn: "2027-01-03" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ closesOn: "2027-01-03", company: "Fit Check Co", optFit: "yes", sponsorship: "no" });
  });

  it("null clears the note and the closing date; a blank note is none", async () => {
    const job = await createJob(users.tokenA, { workAuthNote: "Note", closesOn: "2026-12-31" });
    expect((await patch(users.tokenA, job.id, { workAuthNote: null, closesOn: null })).json()).toMatchObject({ workAuthNote: null, closesOn: null });
    await patch(users.tokenA, job.id, { workAuthNote: "Again" });
    expect((await patch(users.tokenA, job.id, { workAuthNote: "   " })).json().workAuthNote).toBeNull();
  });

  it("refuses a null or unknown answer, a long note and a timestamp closing date", async () => {
    const job = await createJob(users.tokenA);
    for (const body of [{ optFit: null }, { sponsorship: "maybe" }, { workAuthNote: "x".repeat(501) }, { closesOn: "2026-12-31T00:00:00Z" }]) {
      const res = await patch(users.tokenA, job.id, body);
      expect(res.statusCode, JSON.stringify(body).slice(0, 40)).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
    expect((await patch(users.tokenA, job.id, { workAuthNote: "x".repeat(500) })).statusCode).toBe(200);
  });

  it("the list and the detail return the fields", async () => {
    const job = await createJob(users.tokenA, { optFit: "no", sponsorship: "yes", closesOn: "2027-02-01" });
    const detail = (await app.inject({ method: "GET", url: `/applications/${job.id}`, headers: bearer(users.tokenA) })).json();
    expect(detail).toMatchObject({ optFit: "no", sponsorship: "yes", closesOn: "2027-02-01", workAuthNote: null });
    const list = (await app.inject({ method: "GET", url: "/applications?limit=500", headers: bearer(users.tokenA) })).json();
    expect(list.applications.find((a: { id: string }) => a.id === job.id)).toMatchObject({ optFit: "no", sponsorship: "yes", closesOn: "2027-02-01" });
  });

  it("another user's job is the same 404, and it is left unchanged", async () => {
    const job = await createJob(users.tokenA, { optFit: "yes" });
    const res = await patch(users.tokenB, job.id, { optFit: "no", workAuthNote: "not mine" });
    expect(res.statusCode).toBe(404);
    const after = (await app.inject({ method: "GET", url: `/applications/${job.id}`, headers: bearer(users.tokenA) })).json();
    expect(after).toMatchObject({ optFit: "yes", workAuthNote: null });
  });

  it("never logs the note", async () => {
    const job = await createJob(users.tokenA);
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(chunk.toString()), done()) });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    await logged.inject({ method: "PATCH", url: `/applications/${job.id}`, headers: bearer(users.tokenA), payload: { workAuthNote: "Quetzalcoatl sponsorship" } });
    await logged.inject({ method: "PATCH", url: `/applications/${job.id}`, headers: bearer(users.tokenA), payload: { workAuthNote: "Quetzalcoatl".repeat(60) } });
    await logged.close();
    expect(lines.join("")).toContain("/applications/");
    expect(lines.join("")).not.toContain("Quetzalcoatl");
  });
});
