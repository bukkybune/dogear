// Outreach, slice 2: touches and follow-ups. Test users 2 and 3 on the dev
// project only. Names and notes are made up. Dec 18, 2026 is a Friday (dates
// stay in the past: a touch cannot be in the future).
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import { MAX_TOUCHES_PER_PERSON } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql, type Db } from "../src/db/client";
import { outreachLinks, outreachPeople, outreachTouches } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { createTouch } from "../src/services/outreach";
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

async function createJob(token: string, company = "Acme", roleTitle = "Backend Engineer"): Promise<string> {
  const res = await req("POST", "/applications", token, { company, roleTitle, status: "applied" });
  expect(res.statusCode).toBe(201);
  return res.json().id;
}
async function addPerson(token: string, jobId: string, name = "Dana Whitfield"): Promise<string> {
  const res = await req("POST", `/applications/${jobId}/people`, token, { name });
  expect(res.statusCode).toBe(201);
  return res.json().id;
}
const logTouch = (token: string, personId: string, payload: object = {}) =>
  req("POST", `/people/${personId}/touches`, token, { kind: "message", occurredOn: "2026-12-18", ...payload });
const touchCount = async (personId: string) =>
  (await db.select({ n: count() }).from(outreachTouches).where(eq(outreachTouches.personId, personId)))[0]!.n;
const UNKNOWN = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("POST /people/:id/touches", () => {
  it("a message on a Friday: Messaged, follow-up suggested for the next Thursday, history newest last", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    const first = await logTouch(tokenA, person, { kind: "connection_request", occurredOn: "2026-12-16" });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ status: "messaged", followUpOn: "2026-12-22", followUpSuggested: true });

    const res = await logTouch(tokenA, person, { note: "Sent after they accepted." });
    expect(res.json()).toMatchObject({ status: "messaged", followUpOn: "2026-12-24", followUpSuggested: true });
    expect(res.json().touches.map((t: { kind: string; occurredOn: string }) => `${t.occurredOn} ${t.kind}`)).toEqual([
      "2026-12-16 connection_request",
      "2026-12-18 message",
    ]);
    expect(res.json().touches[1]).toMatchObject({ replied: false, note: "Sent after they accepted." });
  });

  it("a reply: Replied, follow-up cleared", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    await logTouch(tokenA, person);
    const res = await logTouch(tokenA, person, { occurredOn: "2026-12-21", replied: true });
    expect(res.json()).toMatchObject({ status: "replied", followUpOn: null, followUpSuggested: false });
    // Replied never moves back on its own.
    expect((await logTouch(tokenA, person, { occurredOn: "2026-12-22" })).json()).toMatchObject({ status: "replied", followUpOn: null });
  });

  it("keeps a follow-up date set by hand; replaces only a suggested one", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    const set = await req("PATCH", `/people/${person}`, tokenA, { followUpOn: "2027-01-15" });
    expect(set.json()).toMatchObject({ followUpOn: "2027-01-15", followUpSuggested: false });
    expect((await logTouch(tokenA, person)).json()).toMatchObject({ status: "messaged", followUpOn: "2027-01-15", followUpSuggested: false });
  });

  it("a follow-up date chosen in the dialog counts as set by hand; null leaves none", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    expect((await logTouch(tokenA, person, { followUpOn: "2027-01-08" })).json()).toMatchObject({ followUpOn: "2027-01-08", followUpSuggested: false });
    expect((await logTouch(tokenA, person, { followUpOn: null })).json()).toMatchObject({ followUpOn: null, followUpSuggested: false });
  });

  it("refuses a date in the future, an unknown kind, a status and other extra fields", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const future = await logTouch(tokenA, person, { occurredOn: later });
    expect(future.statusCode).toBe(400);
    expect(future.json().error.fields[0].path).toBe("occurredOn");
    expect((await logTouch(tokenA, person, { kind: "dm" })).statusCode).toBe(400);
    expect((await logTouch(tokenA, person, { status: "replied" })).statusCode).toBe(400);
    expect((await logTouch(tokenA, person, { userId: userB })).statusCode).toBe(400);
    expect(await touchCount(person)).toBe(0);
  });

  it("is a 404 for another user's person, an unknown id or a malformed id", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    expect((await logTouch(tokenB, person)).statusCode).toBe(404);
    expect((await logTouch(tokenA, UNKNOWN)).statusCode).toBe(404);
    expect((await logTouch(tokenA, "not-a-uuid")).statusCode).toBe(404);
    expect(await touchCount(person)).toBe(0);
  });

  it(`caps a person at ${MAX_TOUCHES_PER_PERSON} touches, and two sent at once cannot pass it`, async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    await db
      .insert(outreachTouches)
      .values(Array.from({ length: MAX_TOUCHES_PER_PERSON - 1 }, () => ({ personId: person, kind: "message" as const, occurredOn: "2026-12-01" })));
    const results = await Promise.all([logTouch(tokenA, person), logTouch(tokenA, person, { kind: "email" })]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json().error.code).toBe("too_many_touches");
    expect(await touchCount(person)).toBe(MAX_TOUCHES_PER_PERSON);
  });

  it("is one transaction: if updating the person fails, the touch is not kept either", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    // A database handle whose transaction refuses every UPDATE (after the insert ran).
    const failing = {
      transaction: (fn: (tx: unknown) => Promise<unknown>) =>
        db.transaction((tx) =>
          fn(
            new Proxy(tx, {
              get: (target, key) => {
                if (key === "update") return () => { throw new Error("simulated failure"); };
                const value = Reflect.get(target, key);
                return typeof value === "function" ? value.bind(target) : value;
              },
            }),
          ),
        ),
    } as unknown as Db;
    await expect(createTouch(failing, userA, person, { kind: "message", occurredOn: "2026-12-18", replied: false })).rejects.toThrow("simulated failure");
    expect(await touchCount(person)).toBe(0);
    const row = (await db.select().from(outreachPeople).where(eq(outreachPeople.id, person)))[0]!;
    expect(row).toMatchObject({ status: "to_contact", followUpOn: null });
  });
});

describe("editing and removing a touch never changes the status", () => {
  it("PATCH changes only the touch; DELETE removes it; the status and follow-up stay", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    const logged = (await logTouch(tokenA, person)).json();
    const touchId = logged.touches[0].id;

    const edited = await req("PATCH", `/people/${person}/touches/${touchId}`, tokenA, { replied: true, note: "They answered later", occurredOn: "2026-12-17" });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ status: "messaged", followUpOn: "2026-12-24", followUpSuggested: true });
    expect(edited.json().touches[0]).toMatchObject({ replied: true, note: "They answered later", occurredOn: "2026-12-17" });
    expect((await req("PATCH", `/people/${person}/touches/${touchId}`, tokenA, { status: "replied" })).statusCode).toBe(400);
    expect((await req("PATCH", `/people/${person}/touches/${touchId}`, tokenA, {})).statusCode).toBe(400);

    expect((await req("DELETE", `/people/${person}/touches/${touchId}`, tokenA)).statusCode).toBe(204);
    const after = (await req("GET", `/applications/${(await db.select().from(outreachLinks).where(eq(outreachLinks.personId, person)))[0]!.applicationId}`, tokenA)).json();
    expect(after.people[0]).toMatchObject({ status: "messaged", followUpOn: "2026-12-24", touches: [] });
    expect((await req("DELETE", `/people/${person}/touches/${touchId}`, tokenA)).statusCode).toBe(404);
  });

  it("is a 404 for another user, another person's touch, and malformed ids", async () => {
    const job = await createJob(tokenA);
    const dana = await addPerson(tokenA, job);
    const sam = await addPerson(tokenA, job, "Sam Ortiz");
    const touchId = (await logTouch(tokenA, dana)).json().touches[0].id;
    expect((await req("PATCH", `/people/${dana}/touches/${touchId}`, tokenB, { note: "x" })).statusCode).toBe(404);
    expect((await req("DELETE", `/people/${dana}/touches/${touchId}`, tokenB)).statusCode).toBe(404);
    expect((await req("PATCH", `/people/${sam}/touches/${touchId}`, tokenA, { note: "x" })).statusCode).toBe(404);
    expect((await req("DELETE", `/people/${sam}/touches/${touchId}`, tokenA)).statusCode).toBe(404);
    expect((await req("DELETE", `/people/${dana}/touches/not-a-uuid`, tokenA)).statusCode).toBe(404);
    expect(await touchCount(dana)).toBe(1);
  });
});

describe("a person's follow-up date", () => {
  it("can be set by hand (no longer suggested) and cleared", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    await logTouch(tokenA, person);
    expect((await req("PATCH", `/people/${person}`, tokenA, { followUpOn: "2027-01-05" })).json()).toMatchObject({ followUpOn: "2027-01-05", followUpSuggested: false });
    expect((await req("PATCH", `/people/${person}`, tokenA, { followUpOn: null })).json()).toMatchObject({ followUpOn: null, followUpSuggested: false });
  });

  it("closing out (No reply) clears it", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    await logTouch(tokenA, person);
    expect((await req("PATCH", `/people/${person}`, tokenA, { status: "no_reply" })).json()).toMatchObject({ status: "no_reply", followUpOn: null });
  });
});

describe("GET /calendar: personFollowUps", () => {
  const calendar = async (token: string) => (await req("GET", "/calendar?from=2026-12-01&to=2027-01-31", token)).json();

  it("one per person, naming the most recently linked job; only the caller's; in range", async () => {
    const older = await createJob(tokenA, "Acme", "Backend Engineer");
    const newer = await createJob(tokenA, "Acme", "Platform Engineer");
    const dana = await addPerson(tokenA, older);
    await db.insert(outreachLinks).values({ applicationId: newer, personId: dana });
    await logTouch(tokenA, dana); // follow-up 2026-12-24
    const sam = await addPerson(tokenA, older, "Sam Ortiz");
    await req("PATCH", `/people/${sam}`, tokenA, { followUpOn: "2027-03-01" }); // outside the range
    await addPerson(tokenB, await createJob(tokenB)).then((id) => logTouch(tokenB, id));

    const { personFollowUps } = await calendar(tokenA);
    expect(personFollowUps).toEqual([
      { personId: dana, name: "Dana Whitfield", status: "messaged", followUpOn: "2026-12-24", applicationId: newer, company: "Acme", roleTitle: "Platform Engineer" },
    ]);
    expect((await calendar(tokenB)).personFollowUps).toHaveLength(1);
  });

  it("ties on the link time go to the higher job id", async () => {
    const a = await createJob(tokenA, "Acme", "One");
    const b = await createJob(tokenA, "Acme", "Two");
    const person = await addPerson(tokenA, a);
    const at = new Date("2026-12-20T10:00:00Z");
    await db.update(outreachLinks).set({ createdAt: at }).where(eq(outreachLinks.personId, person));
    await db.insert(outreachLinks).values({ applicationId: b, personId: person, createdAt: at });
    await logTouch(tokenA, person);
    const { personFollowUps } = await calendar(tokenA);
    expect(personFollowUps).toHaveLength(1);
    expect(personFollowUps[0].applicationId).toBe([a, b].sort().at(-1));
  });

  it("Mark done (clearing the date) takes it off the calendar", async () => {
    const person = await addPerson(tokenA, await createJob(tokenA));
    await logTouch(tokenA, person);
    expect((await calendar(tokenA)).personFollowUps).toHaveLength(1);
    await req("PATCH", `/people/${person}`, tokenA, { followUpOn: null });
    expect((await calendar(tokenA)).personFollowUps).toHaveLength(0);
  });
});

describe("logs", () => {
  it("never contain a touch's note", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(chunk.toString()), done()) });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const person = await addPerson(tokenA, await createJob(tokenA));
    await logged.inject({ method: "POST", url: `/people/${person}/touches`, headers: bearer(tokenA), payload: { kind: "call", occurredOn: "2026-12-18", note: "Quokka unique note" } });
    await logged.inject({ method: "POST", url: `/people/${person}/touches`, headers: bearer(tokenA), payload: { kind: "call", occurredOn: "2999-01-01", note: "Quokka unique note" } });
    await logged.close();
    expect(lines.join("")).toContain("/touches");
    expect(lines.join("")).not.toContain("Quokka");
  });
});
