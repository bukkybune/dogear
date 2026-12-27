// Outreach, slice 1: people linked to jobs. Test users 2 and 3 on the dev
// project only. Names and links are made up.
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, count, eq, inArray } from "drizzle-orm";
import { MAX_PEOPLE_PER_APPLICATION, MAX_PEOPLE_PER_USER } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { outreachLinks, outreachPeople, outreachTouches } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { bearer, deleteApplicationsOf, deletePeopleOf, signInTwoUsers } from "./helpers";

const app = buildApp();
let tokenA: string;
let tokenB: string;
let userA: string;
let userB: string;

const cleanUp = async () => {
  await deleteApplicationsOf([userA, userB]);
  await deletePeopleOf([userA, userB]);
};
beforeAll(async () => {
  ({ tokenA, tokenB, userA, userB } = await signInTwoUsers(app));
});
beforeEach(cleanUp);
afterAll(async () => {
  await cleanUp();
  await app.close();
  await sql.end();
});

const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  app.inject({ method, url, headers: bearer(token), ...(payload && { payload }) });

async function createJob(token: string, company = "Acme"): Promise<string> {
  const res = await req("POST", "/applications", token, { company, roleTitle: "Backend Engineer", status: "applied" });
  expect(res.statusCode).toBe(201);
  return res.json().id;
}
const addPerson = (token: string, jobId: string, payload: object = {}) =>
  req("POST", `/applications/${jobId}/people`, token, { name: "Dana Whitfield", ...payload });

const personRow = async (id: string) => (await db.select().from(outreachPeople).where(eq(outreachPeople.id, id)))[0];
const linkCount = async (personId: string) =>
  (await db.select({ n: count() }).from(outreachLinks).where(eq(outreachLinks.personId, personId)))[0]!.n;
const UNKNOWN = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("POST /applications/:id/people", () => {
  it("adds a person to the job with the defaults, and the job shows them", async () => {
    const jobId = await createJob(tokenA);
    const res = await addPerson(tokenA, jobId, {
      name: "  Dana Whitfield ",
      role: "Technical recruiter",
      profileUrl: "https://www.linkedin.com/in/dana-example",
      note: "Met at the career fair.",
    });
    expect(res.statusCode).toBe(201);
    const person = res.json();
    expect(person).toMatchObject({
      name: "Dana Whitfield",
      role: "Technical recruiter",
      profileUrl: "https://www.linkedin.com/in/dana-example",
      note: "Met at the career fair.",
      status: "to_contact",
      followUpOn: null,
      followUpSuggested: false,
      jobCount: 1,
      touches: [],
    });
    expect(person).not.toHaveProperty("userId");
    expect((await personRow(person.id))!.userId).toBe(userA);

    const job = (await req("GET", `/applications/${jobId}`, tokenA)).json();
    expect(job.people.map((p: { id: string }) => p.id)).toEqual([person.id]);
    const list = (await req("GET", "/applications", tokenA)).json();
    expect(list.applications.find((a: { id: string }) => a.id === jobId).peopleCount).toBe(1);
  });

  it("lists a job's people in the order they were added", async () => {
    const jobId = await createJob(tokenA);
    for (const name of ["Ada", "Ben", "Cy"]) expect((await addPerson(tokenA, jobId, { name })).statusCode).toBe(201);
    const job = (await req("GET", `/applications/${jobId}`, tokenA)).json();
    expect(job.people.map((p: { name: string }) => p.name)).toEqual(["Ada", "Ben", "Cy"]);
  });

  it("refuses a profile link that is not https, a blank name and extra fields like a user id or email", async () => {
    const jobId = await createJob(tokenA);
    const http = await addPerson(tokenA, jobId, { profileUrl: "http://www.linkedin.com/in/dana" });
    expect(http.statusCode).toBe(400);
    expect(http.json().error.fields[0].path).toBe("profileUrl");
    expect((await addPerson(tokenA, jobId, { name: "  " })).statusCode).toBe(400);
    expect((await addPerson(tokenA, jobId, { userId: userB })).statusCode).toBe(400);
    expect((await addPerson(tokenA, jobId, { email: "dana@example.com" })).statusCode).toBe(400);
    expect((await db.select({ n: count() }).from(outreachPeople).where(eq(outreachPeople.userId, userA)))[0]!.n).toBe(0);
  });

  it("is a 404 for another user's job, an unknown job or a malformed id", async () => {
    const jobA = await createJob(tokenA);
    expect((await addPerson(tokenB, jobA)).statusCode).toBe(404);
    expect((await addPerson(tokenA, UNKNOWN)).statusCode).toBe(404);
    expect((await addPerson(tokenA, "not-a-uuid")).statusCode).toBe(404);
    expect((await db.select({ n: count() }).from(outreachPeople).where(inArray(outreachPeople.userId, [userA, userB])))[0]!.n).toBe(0);
  });

  it(`caps a job at ${MAX_PEOPLE_PER_APPLICATION} people`, async () => {
    const jobId = await createJob(tokenA);
    const people = await db
      .insert(outreachPeople)
      .values(Array.from({ length: MAX_PEOPLE_PER_APPLICATION }, (_, i) => ({ userId: userA, name: `P${i}` })))
      .returning({ id: outreachPeople.id });
    await db.insert(outreachLinks).values(people.map((p) => ({ applicationId: jobId, personId: p.id })));
    const res = await addPerson(tokenA, jobId);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("too_many_people");
  });

  it(`caps a user at ${MAX_PEOPLE_PER_USER} people`, async () => {
    const jobId = await createJob(tokenA);
    await db.insert(outreachPeople).values(Array.from({ length: MAX_PEOPLE_PER_USER }, (_, i) => ({ userId: userA, name: `P${i}` })));
    const res = await addPerson(tokenA, jobId);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("too_many_people");
    // Another user is not affected.
    expect((await addPerson(tokenB, await createJob(tokenB))).statusCode).toBe(201);
  });

  it("two adds sent at once cannot pass the per-job cap", async () => {
    const jobId = await createJob(tokenA);
    const people = await db
      .insert(outreachPeople)
      .values(Array.from({ length: MAX_PEOPLE_PER_APPLICATION - 1 }, (_, i) => ({ userId: userA, name: `P${i}` })))
      .returning({ id: outreachPeople.id });
    await db.insert(outreachLinks).values(people.map((p) => ({ applicationId: jobId, personId: p.id })));
    const results = await Promise.all([addPerson(tokenA, jobId, { name: "X" }), addPerson(tokenA, jobId, { name: "Y" })]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect((await db.select({ n: count() }).from(outreachLinks).where(eq(outreachLinks.applicationId, jobId)))[0]!.n).toBe(
      MAX_PEOPLE_PER_APPLICATION,
    );
  });
});

describe("PATCH /people/:id", () => {
  it("changes only what is sent; null clears; the name cannot be cleared", async () => {
    const jobId = await createJob(tokenA);
    const person = (await addPerson(tokenA, jobId, { role: "Recruiter", note: "Hi" })).json();
    const res = await req("PATCH", `/people/${person.id}`, tokenA, { role: null, status: "messaged" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: "Dana Whitfield", role: null, note: "Hi", status: "messaged", jobCount: 1 });
    expect((await req("PATCH", `/people/${person.id}`, tokenA, { name: null })).statusCode).toBe(400);
    expect((await req("PATCH", `/people/${person.id}`, tokenA, {})).statusCode).toBe(400);
    expect((await req("PATCH", `/people/${person.id}`, tokenA, { profileUrl: "javascript:alert(1)" })).statusCode).toBe(400);
  });

  it("moving to Replied or No reply clears the follow-up date", async () => {
    const jobId = await createJob(tokenA);
    for (const status of ["replied", "no_reply"]) {
      const person = (await addPerson(tokenA, jobId, { name: status })).json();
      await db.update(outreachPeople).set({ followUpOn: "2027-01-07", followUpSuggested: true }).where(eq(outreachPeople.id, person.id));
      const res = await req("PATCH", `/people/${person.id}`, tokenA, { status });
      expect(res.json()).toMatchObject({ status, followUpOn: null, followUpSuggested: false });
    }
  });

  it("is a 404 for another user's person, an unknown id or a malformed id", async () => {
    const person = (await addPerson(tokenA, await createJob(tokenA))).json();
    expect((await req("PATCH", `/people/${person.id}`, tokenB, { name: "Taken" })).statusCode).toBe(404);
    expect((await personRow(person.id))!.name).toBe("Dana Whitfield");
    expect((await req("PATCH", `/people/${UNKNOWN}`, tokenA, { name: "X" })).statusCode).toBe(404);
    expect((await req("PATCH", "/people/not-a-uuid", tokenA, { name: "X" })).statusCode).toBe(404);
  });
});

describe("DELETE /applications/:id/people/:personId", () => {
  it("a person on no other job is deleted with their history", async () => {
    const jobId = await createJob(tokenA);
    const person = (await addPerson(tokenA, jobId)).json();
    await db.insert(outreachTouches).values({ personId: person.id, kind: "message", occurredOn: "2026-12-21" });
    const res = await req("DELETE", `/applications/${jobId}/people/${person.id}`, tokenA);
    expect(res.statusCode).toBe(204);
    expect(await personRow(person.id)).toBeUndefined();
    expect((await db.select({ n: count() }).from(outreachTouches).where(eq(outreachTouches.personId, person.id)))[0]!.n).toBe(0);
    expect((await req("DELETE", `/applications/${jobId}/people/${person.id}`, tokenA)).statusCode).toBe(404);
  });

  it("a person on another job stays, linked to that one", async () => {
    const jobA = await createJob(tokenA);
    const jobB = await createJob(tokenA, "Acme");
    const person = (await addPerson(tokenA, jobA)).json();
    await db.insert(outreachLinks).values({ applicationId: jobB, personId: person.id });
    expect((await req("GET", `/applications/${jobA}`, tokenA)).json().people[0].jobCount).toBe(2);

    expect((await req("DELETE", `/applications/${jobA}/people/${person.id}`, tokenA)).statusCode).toBe(204);
    expect(await personRow(person.id)).toBeDefined();
    expect(await linkCount(person.id)).toBe(1);
    expect((await req("GET", `/applications/${jobA}`, tokenA)).json().people).toEqual([]);
    expect((await req("GET", `/applications/${jobB}`, tokenA)).json().people[0]).toMatchObject({ id: person.id, jobCount: 1 });
  });

  it("is a 404 for another user, a person not on this job, and malformed ids", async () => {
    const jobA = await createJob(tokenA);
    const other = await createJob(tokenA);
    const person = (await addPerson(tokenA, jobA)).json();
    expect((await req("DELETE", `/applications/${jobA}/people/${person.id}`, tokenB)).statusCode).toBe(404);
    expect((await req("DELETE", `/applications/${other}/people/${person.id}`, tokenA)).statusCode).toBe(404);
    expect((await req("DELETE", `/applications/${jobA}/people/not-a-uuid`, tokenA)).statusCode).toBe(404);
    expect(await linkCount(person.id)).toBe(1);
  });
});

describe("deleting a job", () => {
  it("removes its links and the people on no other job, and keeps people on another job", async () => {
    const jobA = await createJob(tokenA);
    const jobB = await createJob(tokenA);
    const only = (await addPerson(tokenA, jobA, { name: "Only here" })).json();
    const shared = (await addPerson(tokenA, jobA, { name: "Shared" })).json();
    await db.insert(outreachLinks).values({ applicationId: jobB, personId: shared.id });

    expect((await req("DELETE", `/applications/${jobA}`, tokenA)).statusCode).toBe(204);
    expect(await personRow(only.id)).toBeUndefined();
    expect(await personRow(shared.id)).toBeDefined();
    expect(
      (await db.select({ n: count() }).from(outreachLinks).where(and(eq(outreachLinks.applicationId, jobA))))[0]!.n,
    ).toBe(0);
  });

  it("another user's job delete is a 404 and touches nothing", async () => {
    const jobA = await createJob(tokenA);
    const person = (await addPerson(tokenA, jobA)).json();
    expect((await req("DELETE", `/applications/${jobA}`, tokenB)).statusCode).toBe(404);
    expect(await personRow(person.id)).toBeDefined();
  });
});

describe("logs", () => {
  it("never contain a person's name, role, link or note", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(chunk.toString()), done()) });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const job = await logged.inject({ method: "POST", url: "/applications", headers: bearer(tokenA), payload: { company: "Acme", roleTitle: "SWE" } });
    const jobId = job.json().id;
    const secret = { name: "Zebulon Quartz", role: "Unique Role Words", profileUrl: "https://example.com/in/zq-unique", note: "A very unique note" };
    await logged.inject({ method: "POST", url: `/applications/${jobId}/people`, headers: bearer(tokenA), payload: secret });
    await logged.inject({ method: "POST", url: `/applications/${jobId}/people`, headers: bearer(tokenA), payload: { ...secret, profileUrl: "http://bad.example/zq" } });
    await logged.close();
    const text = lines.join("");
    expect(text).toContain("/people");
    for (const value of [...Object.values(secret), "bad.example"]) expect(text).not.toContain(value);
  });
});
