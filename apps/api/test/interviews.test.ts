import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import { interviewLatestAllowed, MAX_INTERVIEWS_PER_APPLICATION } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql, type Db } from "../src/db/client";
import { applications, interviews } from "../src/db/schema";
import { createApplication } from "../src/services/applications";
import { bearer, deleteApplicationsOf, signInTwoUsers } from "./helpers";

const app = buildApp();
let tokenA: string;
let tokenB: string;
let userA: string;
let userB: string;

beforeAll(async () => {
  ({ tokenA, tokenB, userA, userB } = await signInTwoUsers(app));
});
beforeEach(() => deleteApplicationsOf([userA, userB]));
afterAll(async () => {
  await deleteApplicationsOf([userA, userB]);
  await app.close();
  await sql.end();
});

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  app.inject({ method, url, headers: bearer(token), ...(payload && { payload }) });

async function createApp(token: string, payload: object = {}): Promise<string> {
  const res = await req("POST", "/applications", token, {
    company: "Acme",
    roleTitle: "SWE",
    status: "interview",
    ...payload,
  });
  expect(res.statusCode).toBe(201);
  return res.json().id;
}

async function addInterview(token: string, appId: string, payload: object = {}) {
  return req("POST", `/applications/${appId}/interviews`, token, { scheduledAt: inDays(3), ...payload });
}

const interviewCount = async (appId: string) =>
  (await db.select({ n: count() }).from(interviews).where(eq(interviews.applicationId, appId)))[0]!.n;
const storedInterview = async (id: string) =>
  (await db.select().from(interviews).where(eq(interviews.id, id)))[0];

describe("POST /applications/:id/interviews", () => {
  it("creates an interview with defaults and returns it", async () => {
    const appId = await createApp(tokenA);
    const scheduledAt = "2027-01-08T19:00:00.000Z";
    const res = await addInterview(tokenA, appId, { scheduledAt, linkOrLocation: "  https://zoom.example/j/1  " });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      scheduledAt,
      type: "other",
      durationMinutes: null,
      linkOrLocation: "https://zoom.example/j/1",
      notes: null,
    });
    expect(res.json()).not.toHaveProperty("applicationId");
  });

  it("accepts a past interview (recording one that happened)", async () => {
    const appId = await createApp(tokenA);
    expect((await addInterview(tokenA, appId, { scheduledAt: inDays(-10) })).statusCode).toBe(201);
  });

  it("accepts up to 2 years ahead and rejects past that", async () => {
    const appId = await createApp(tokenA);
    const limit = interviewLatestAllowed().getTime();
    const justInside = new Date(limit - 60_000).toISOString();
    const justOutside = new Date(limit + 60_000).toISOString();

    expect((await addInterview(tokenA, appId, { scheduledAt: justInside })).statusCode).toBe(201);
    const res = await addInterview(tokenA, appId, { scheduledAt: justOutside });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([
      { path: "scheduledAt", message: "Must be within 2 years from now." },
    ]);
  });

  it.each([
    ["duration below 5", { durationMinutes: 4 }, "durationMinutes"],
    ["duration above 600", { durationMinutes: 601 }, "durationMinutes"],
    ["fractional duration", { durationMinutes: 30.5 }, "durationMinutes"],
    ["unknown type", { type: "coffee_chat" }, "type"],
    ["no time zone offset", { scheduledAt: "2027-01-08T14:00:00" }, "scheduledAt"],
    ["link or location too long", { linkOrLocation: "x".repeat(2049) }, "linkOrLocation"],
  ])("rejects %s", async (_label, payload, path) => {
    const appId = await createApp(tokenA);
    const res = await addInterview(tokenA, appId, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields[0].path).toBe(path);
    expect(await interviewCount(appId)).toBe(0);
  });

  it("accepts durations 5, 600, and null", async () => {
    const appId = await createApp(tokenA);
    for (const durationMinutes of [5, 600, null]) {
      expect((await addInterview(tokenA, appId, { durationMinutes })).statusCode).toBe(201);
    }
  });

  it.each([["userId"], ["applicationId"], ["id"]])("rejects an unknown field: %s", async (field) => {
    const appId = await createApp(tokenA);
    const res = await addInterview(tokenA, appId, { [field]: userB });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([{ path: field, message: "Not an allowed field." }]);
  });

  it("is a 404 for another user's application, and creates nothing", async () => {
    const appId = await createApp(tokenA);
    const res = await addInterview(tokenB, appId);
    expect(res.statusCode).toBe(404);
    expect(await interviewCount(appId)).toBe(0);
  });

  it("is a 404 for an unknown or malformed application id", async () => {
    expect((await addInterview(tokenA, "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b")).statusCode).toBe(404);
    expect((await addInterview(tokenA, "not-a-uuid")).statusCode).toBe(404);
  });

  it(`caps an application at ${MAX_INTERVIEWS_PER_APPLICATION} interviews`, async () => {
    const appId = await createApp(tokenA);
    await db.insert(interviews).values(
      Array.from({ length: MAX_INTERVIEWS_PER_APPLICATION }, (_, i) => ({
        applicationId: appId,
        scheduledAt: new Date(Date.now() + (i + 1) * 3_600_000),
      })),
    );
    const res = await addInterview(tokenA, appId);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("too_many_interviews");
    expect(await interviewCount(appId)).toBe(MAX_INTERVIEWS_PER_APPLICATION);
  });
});

describe("PATCH /applications/:id/interviews/:interviewId", () => {
  it("changes only the fields sent and refreshes updatedAt", async () => {
    const appId = await createApp(tokenA);
    const created = (await addInterview(tokenA, appId, { notes: "Bring portfolio" })).json();

    const first = await req("PATCH", `/applications/${appId}/interviews/${created.id}`, tokenA, { type: "technical" });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ type: "technical", notes: "Bring portfolio", scheduledAt: created.scheduledAt });

    await new Promise((r) => setTimeout(r, 20));
    const second = await req("PATCH", `/applications/${appId}/interviews/${created.id}`, tokenA, { durationMinutes: 45 });
    expect(Date.parse(second.json().updatedAt)).toBeGreaterThan(Date.parse(first.json().updatedAt));
    expect((await storedInterview(created.id))?.updatedAt.toISOString()).toBe(second.json().updatedAt);
  });

  it("clears optional fields with null, but not scheduledAt or type", async () => {
    const appId = await createApp(tokenA);
    const created = (await addInterview(tokenA, appId, { durationMinutes: 60, linkOrLocation: "Room 4", notes: "x" })).json();
    const url = `/applications/${appId}/interviews/${created.id}`;

    const cleared = await req("PATCH", url, tokenA, { durationMinutes: null, linkOrLocation: null, notes: null });
    expect(cleared.json()).toMatchObject({ durationMinutes: null, linkOrLocation: null, notes: null });

    const bad = await req("PATCH", url, tokenA, { scheduledAt: null, type: null });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.fields.map((f: { path: string }) => f.path).sort()).toEqual(["scheduledAt", "type"]);
  });

  it("rejects an empty body and unknown fields", async () => {
    const appId = await createApp(tokenA);
    const created = (await addInterview(tokenA, appId)).json();
    const url = `/applications/${appId}/interviews/${created.id}`;

    const empty = await req("PATCH", url, tokenA, {});
    expect(empty.statusCode).toBe(400);
    expect(empty.json().error.fields).toEqual([{ path: "(body)", message: "Send at least one field to change." }]);

    const unknown = await req("PATCH", url, tokenA, { applicationId: appId });
    expect(unknown.statusCode).toBe(400);
  });

  it("is a 404 for another user, who changes nothing", async () => {
    const appId = await createApp(tokenA);
    const created = (await addInterview(tokenA, appId, { notes: "mine" })).json();
    const res = await req("PATCH", `/applications/${appId}/interviews/${created.id}`, tokenB, { notes: "hijacked" });
    expect(res.statusCode).toBe(404);
    expect((await storedInterview(created.id))?.notes).toBe("mine");
  });

  it("is a 404 through a different application of the same user", async () => {
    const appOne = await createApp(tokenA);
    const appTwo = await createApp(tokenA, { company: "Other" });
    const created = (await addInterview(tokenA, appOne, { notes: "mine" })).json();
    const res = await req("PATCH", `/applications/${appTwo}/interviews/${created.id}`, tokenA, { notes: "moved" });
    expect(res.statusCode).toBe(404);
    expect((await storedInterview(created.id))?.notes).toBe("mine");
  });

  it("is a 404 for malformed ids", async () => {
    const appId = await createApp(tokenA);
    expect((await req("PATCH", `/applications/${appId}/interviews/not-a-uuid`, tokenA, { notes: "x" })).statusCode).toBe(404);
  });
});

describe("DELETE /applications/:id/interviews/:interviewId", () => {
  it("returns 204, then 404 the second time", async () => {
    const appId = await createApp(tokenA);
    const created = (await addInterview(tokenA, appId)).json();
    const url = `/applications/${appId}/interviews/${created.id}`;
    const res = await req("DELETE", url, tokenA);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect((await req("DELETE", url, tokenA)).statusCode).toBe(404);
  });

  it("is a 404 for another user, and the interview remains", async () => {
    const appId = await createApp(tokenA);
    const created = (await addInterview(tokenA, appId)).json();
    expect((await req("DELETE", `/applications/${appId}/interviews/${created.id}`, tokenB)).statusCode).toBe(404);
    expect(await storedInterview(created.id)).toBeDefined();
  });

  it("is a 404 through a different application of the same user", async () => {
    const appOne = await createApp(tokenA);
    const appTwo = await createApp(tokenA, { company: "Other" });
    const created = (await addInterview(tokenA, appOne)).json();
    expect((await req("DELETE", `/applications/${appTwo}/interviews/${created.id}`, tokenA)).statusCode).toBe(404);
    expect(await storedInterview(created.id)).toBeDefined();
  });

  it("goes away with its application (cascade)", async () => {
    const appId = await createApp(tokenA);
    const created = (await addInterview(tokenA, appId)).json();
    await req("DELETE", `/applications/${appId}`, tokenA);
    expect(await storedInterview(created.id)).toBeUndefined();
  });
});

describe("GET /applications/:id includes interviews", () => {
  it("lists them earliest first, and not for another user", async () => {
    const appId = await createApp(tokenA);
    await addInterview(tokenA, appId, { scheduledAt: inDays(9), type: "onsite" });
    await addInterview(tokenA, appId, { scheduledAt: inDays(2), type: "phone_screen" });

    const body = (await req("GET", `/applications/${appId}`, tokenA)).json();
    expect(body.interviews.map((i: { type: string }) => i.type)).toEqual(["phone_screen", "onsite"]);
    expect((await req("GET", `/applications/${appId}`, tokenB)).statusCode).toBe(404);
  });
});

describe("nextInterview on GET /applications", () => {
  const listItem = async (appId: string) =>
    (await req("GET", "/applications", tokenA)).json().applications.find((a: { id: string }) => a.id === appId);

  it("is null with no interviews, or only past ones", async () => {
    const appId = await createApp(tokenA);
    expect((await listItem(appId)).nextInterview).toBeNull();
    await addInterview(tokenA, appId, { scheduledAt: inDays(-1) });
    expect((await listItem(appId)).nextInterview).toBeNull();
  });

  it("is the earliest upcoming one, ignoring past ones, in ISO format", async () => {
    const appId = await createApp(tokenA);
    await addInterview(tokenA, appId, { scheduledAt: inDays(-2), type: "phone_screen" });
    await addInterview(tokenA, appId, { scheduledAt: inDays(10), type: "onsite" });
    const soon = new Date(Date.now() + 4 * 86_400_000);
    soon.setUTCMilliseconds(0);
    await addInterview(tokenA, appId, { scheduledAt: soon.toISOString(), type: "technical" });

    expect((await listItem(appId)).nextInterview).toEqual({ scheduledAt: soon.toISOString(), type: "technical" });
  });
});

describe("POST /applications with nextInterview", () => {
  it("creates the interview with the application (Screen or Interview)", async () => {
    for (const status of ["screen", "interview"]) {
      const res = await req("POST", "/applications", tokenA, {
        company: `Co ${status}`,
        roleTitle: "SWE",
        status,
        nextInterview: { scheduledAt: inDays(5), type: "technical" },
      });
      expect(res.statusCode).toBe(201);
      const body = (await req("GET", `/applications/${res.json().id}`, tokenA)).json();
      expect(body.interviews).toHaveLength(1);
      expect(body.interviews[0].type).toBe("technical");
    }
  });

  it.each(["saved", "applied", "offer", "closed"])("is a 400 when the status is %s, and creates nothing", async (status) => {
    const res = await req("POST", "/applications", tokenA, {
      company: "Nope Co",
      roleTitle: "SWE",
      status,
      nextInterview: { scheduledAt: inDays(5) },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([
      { path: "nextInterview", message: "Only allowed when the status is screen or interview." },
    ]);
    expect(await db.select().from(applications).where(eq(applications.company, "Nope Co"))).toHaveLength(0);
  });

  it("validates the nested interview", async () => {
    const res = await req("POST", "/applications", tokenA, {
      company: "A",
      roleTitle: "B",
      status: "screen",
      nextInterview: { scheduledAt: inDays(5), durationMinutes: 601 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("leaves no application when the interview insert fails (rollback)", async () => {
    const failingDb = {
      transaction: (fn: (tx: Db) => Promise<unknown>) =>
        db.transaction((tx) =>
          fn(
            new Proxy(tx, {
              get(target, prop, receiver) {
                if (prop !== "insert") return Reflect.get(target, prop, receiver);
                return (table: unknown) => {
                  if (table === interviews) throw new Error("simulated failure");
                  return target.insert(table as typeof applications);
                };
              },
            }) as unknown as Db,
          ),
        ),
      // Test double: createApplication only uses `transaction`.
    } as unknown as Db;

    await expect(
      createApplication(failingDb, userA, {
        company: "Rollback Interviews",
        roleTitle: "SWE",
        status: "interview",
        nextInterview: { scheduledAt: inDays(5), type: "other" },
      }),
    ).rejects.toThrow("simulated failure");
    expect(await db.select().from(applications).where(eq(applications.company, "Rollback Interviews"))).toHaveLength(0);
  });
});
