// Outreach, slice 3b: linking someone already added to a second job.
// Test users 2 and 3 on the dev project only. Names are made up.
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import { MAX_PEOPLE_PER_APPLICATION } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { outreachLinks, outreachPeople } from "../src/db/schema";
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
async function createJob(token: string, company: string, roleTitle = "Backend Engineer"): Promise<string> {
  const res = await req("POST", "/applications", token, { company, roleTitle, status: "applied" });
  expect(res.statusCode).toBe(201);
  return res.json().id;
}
async function addPerson(token: string, jobId: string, name: string, role?: string): Promise<string> {
  const res = await req("POST", `/applications/${jobId}/people`, token, { name, ...(role && { role }) });
  expect(res.statusCode).toBe(201);
  return res.json().id;
}
const link = (token: string, jobId: string, personId: string) => req("POST", `/applications/${jobId}/people`, token, { personId });
const links = async (personId: string) => (await db.select({ n: count() }).from(outreachLinks).where(eq(outreachLinks.personId, personId)))[0]!.n;
const UNKNOWN = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("GET /people", () => {
  it("lists the caller's people with their companies, those at the given company first, then by name", async () => {
    const acme = await createJob(tokenA, "Acme, Inc.");
    const globex = await createJob(tokenA, "Globex");
    const zoe = await addPerson(tokenA, globex, "Zoe Park", "Recruiter");
    const dana = await addPerson(tokenA, acme, "Dana Whitfield", "Technical recruiter");
    const ben = await addPerson(tokenA, globex, "Ben Ito");
    await addPerson(tokenB, await createJob(tokenB, "Acme"), "Someone Else");

    const res = await req("GET", `/people?company=${encodeURIComponent("acme")}`, tokenA);
    expect(res.statusCode).toBe(200);
    expect(res.json().people).toEqual([
      { id: dana, name: "Dana Whitfield", role: "Technical recruiter", companies: ["Acme, Inc."], atCompany: true },
      { id: ben, name: "Ben Ito", role: null, companies: ["Globex"], atCompany: false },
      { id: zoe, name: "Zoe Park", role: "Recruiter", companies: ["Globex"], atCompany: false },
    ]);
    // Without a company: everyone of the caller's, by name.
    expect((await req("GET", "/people", tokenA)).json().people.map((p: { name: string }) => p.name)).toEqual(["Ben Ito", "Dana Whitfield", "Zoe Park"]);
  });

  it("never shows another user's people; refuses unknown query keys", async () => {
    await addPerson(tokenA, await createJob(tokenA, "Acme"), "Dana Whitfield");
    expect((await req("GET", "/people", tokenB)).json().people).toEqual([]);
    expect((await req("GET", "/people?userId=x", tokenA)).statusCode).toBe(400);
  });
});

describe("POST /applications/:id/people with { personId }", () => {
  it("links someone already added to this job too: no new person", async () => {
    const first = await createJob(tokenA, "Acme", "Backend Engineer");
    const second = await createJob(tokenA, "Acme", "Platform Engineer");
    const dana = await addPerson(tokenA, first, "Dana Whitfield");
    const res = await link(tokenA, second, dana);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ id: dana, name: "Dana Whitfield", jobCount: 2 });
    expect((await db.select({ n: count() }).from(outreachPeople).where(eq(outreachPeople.userId, userA)))[0]!.n).toBe(1);
    expect((await req("GET", `/applications/${second}`, tokenA)).json().people.map((p: { id: string }) => p.id)).toEqual([dana]);
  });

  it("refuses a duplicate link with a plain message", async () => {
    const jobId = await createJob(tokenA, "Acme");
    const dana = await addPerson(tokenA, jobId, "Dana Whitfield");
    const res = await link(tokenA, jobId, dana);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({ code: "already_on_job", message: "Dana Whitfield is already on this job." });
    expect(await links(dana)).toBe(1);
  });

  it("another user's person, an unknown person or another user's job is a 404; nothing is linked", async () => {
    const jobA = await createJob(tokenA, "Acme");
    const theirs = await addPerson(tokenB, await createJob(tokenB, "Acme"), "Someone Else");
    expect((await link(tokenA, jobA, theirs)).statusCode).toBe(404);
    expect((await link(tokenA, jobA, UNKNOWN)).statusCode).toBe(404);
    const mine = await addPerson(tokenA, jobA, "Dana Whitfield");
    const jobB = await createJob(tokenB, "Globex");
    expect((await link(tokenB, jobB, mine)).statusCode).toBe(404);
    expect((await link(tokenA, jobB, mine)).statusCode).toBe(404);
    expect(await links(theirs)).toBe(1);
    expect(await links(mine)).toBe(1);
  });

  it("refuses a body that mixes a personId with new-person fields", async () => {
    const jobId = await createJob(tokenA, "Acme");
    const dana = await addPerson(tokenA, jobId, "Dana Whitfield");
    expect((await req("POST", `/applications/${await createJob(tokenA, "Acme")}/people`, tokenA, { personId: dana, name: "X" })).statusCode).toBe(400);
  });

  it(`a job holds at most ${MAX_PEOPLE_PER_APPLICATION} people, linked ones included; two links sent at once cannot pass it`, async () => {
    const full = await createJob(tokenA, "Acme");
    const people = await db
      .insert(outreachPeople)
      .values(Array.from({ length: MAX_PEOPLE_PER_APPLICATION - 1 }, (_, i) => ({ userId: userA, name: `P${i}` })))
      .returning({ id: outreachPeople.id });
    await db.insert(outreachLinks).values(people.map((p) => ({ applicationId: full, personId: p.id })));
    const other = await createJob(tokenA, "Acme");
    const x = await addPerson(tokenA, other, "X");
    const y = await addPerson(tokenA, other, "Y");
    const results = await Promise.all([link(tokenA, full, x), link(tokenA, full, y)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json().error.code).toBe("too_many_people");
    expect((await db.select({ n: count() }).from(outreachLinks).where(eq(outreachLinks.applicationId, full)))[0]!.n).toBe(MAX_PEOPLE_PER_APPLICATION);
  });
});

describe("removing after linking", () => {
  it("removed from one job, a linked person stays on the other; removed from the last, they are deleted", async () => {
    const first = await createJob(tokenA, "Acme");
    const second = await createJob(tokenA, "Acme");
    const dana = await addPerson(tokenA, first, "Dana Whitfield");
    await link(tokenA, second, dana);
    expect((await req("DELETE", `/applications/${first}/people/${dana}`, tokenA)).statusCode).toBe(204);
    expect((await req("GET", `/applications/${second}`, tokenA)).json().people[0]).toMatchObject({ id: dana, jobCount: 1 });
    expect((await req("DELETE", `/applications/${second}/people/${dana}`, tokenA)).statusCode).toBe(204);
    expect((await db.select().from(outreachPeople).where(eq(outreachPeople.id, dana))).length).toBe(0);
  });

  it("deleting one job keeps a person linked to another", async () => {
    const first = await createJob(tokenA, "Acme");
    const second = await createJob(tokenA, "Acme");
    const dana = await addPerson(tokenA, first, "Dana Whitfield");
    await link(tokenA, second, dana);
    expect((await req("DELETE", `/applications/${first}`, tokenA)).statusCode).toBe(204);
    expect(await links(dana)).toBe(1);
  });
});

describe("logs", () => {
  it("never contain people's names from the list or a link", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(chunk.toString()), done()) });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const first = await createJob(tokenA, "Acme");
    const dana = await addPerson(tokenA, first, "Quillon Uniquename");
    await logged.inject({ method: "GET", url: "/people?company=Acme", headers: bearer(tokenA) });
    await logged.inject({ method: "POST", url: `/applications/${first}/people`, headers: bearer(tokenA), payload: { personId: dana } });
    await logged.close();
    expect(lines.join("")).toContain("/people");
    expect(lines.join("")).not.toContain("Quillon");
  });
});
