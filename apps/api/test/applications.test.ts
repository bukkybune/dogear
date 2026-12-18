import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decodeJwt } from "jose";
import { eq, inArray } from "drizzle-orm";
import { FUTURE_TOLERANCE_MS, JOB_URL_MAX, LIST_LIMIT_MAX } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql, type Db } from "../src/db/client";
import { applications, statusEvents } from "../src/db/schema";
import { createApplication } from "../src/services/applications";
import { bearer, signInTestUser } from "./helpers";

const app = buildApp();
let tokenA: string; // test user 2
let tokenB: string; // test user 3
let userA: string;
let userB: string;

beforeAll(async () => {
  [{ accessToken: tokenA }, { accessToken: tokenB }] = await Promise.all([
    signInTestUser(2),
    signInTestUser(3),
  ]);
  userA = decodeJwt(tokenA).sub as string;
  userB = decodeJwt(tokenB).sub as string;
  // Ensure both profiles exist (the auth hook creates them on first request).
  await app.inject({ method: "GET", url: "/me", headers: bearer(tokenA) });
  await app.inject({ method: "GET", url: "/me", headers: bearer(tokenB) });
});

// Each test starts with no applications for the two test users. Deleting an
// application cascades to its status events.
const clean = () => db.delete(applications).where(inArray(applications.userId, [userA, userB]));
beforeEach(clean);
afterAll(async () => {
  await clean();
  await app.close();
  await sql.end();
});

const post = (token: string, payload: unknown) =>
  app.inject({ method: "POST", url: "/applications", headers: bearer(token), payload: payload as object });
const list = (token: string, query = "") =>
  app.inject({ method: "GET", url: `/applications${query}`, headers: bearer(token) });
const eventsFor = (applicationId: string) =>
  db.select().from(statusEvents).where(eq(statusEvents.applicationId, applicationId));

describe("POST /applications", () => {
  it("requires a signed-in user", async () => {
    const res = await app.inject({ method: "POST", url: "/applications", payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it("creates an application and its first status event together", async () => {
    const res = await post(tokenA, { company: "  Acme  ", roleTitle: "Backend engineer" });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toMatchObject({ company: "Acme", roleTitle: "Backend engineer", currentStatus: "saved" });
    expect(body).not.toHaveProperty("userId");

    const [row] = await db.select().from(applications).where(eq(applications.id, body.id));
    expect(row?.userId).toBe(userA); // owner comes from the token

    const events = await eventsFor(body.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ status: "saved", via: "manual" });
  });

  it("accepts a starting status and a backfilled time", async () => {
    const occurredAt = "2026-12-01T15:30:00.000Z";
    const res = await post(tokenA, { company: "Acme", roleTitle: "SWE", status: "applied", occurredAt });
    expect(res.statusCode).toBe(201);
    expect(res.json().currentStatus).toBe("applied");
    const [event] = await eventsFor(res.json().id);
    expect(event?.status).toBe("applied");
    expect(event?.occurredAt.toISOString()).toBe(occurredAt);
  });

  it("allows occurredAt a little ahead (clock drift) but not in the future", async () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    expect((await post(tokenA, { company: "A", roleTitle: "B", occurredAt: soon })).statusCode).toBe(201);

    const later = new Date(Date.now() + FUTURE_TOLERANCE_MS + 60_000).toISOString();
    const res = await post(tokenA, { company: "A", roleTitle: "B", occurredAt: later });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([{ path: "occurredAt", message: "Cannot be in the future." }]);
  });

  it.each([
    ["javascript: link", "javascript:alert(1)"],
    ["ftp link", "ftp://files.example.com/job"],
    ["not a link", "acme careers page"],
    ["too long", `https://example.com/${"a".repeat(JOB_URL_MAX)}`],
  ])("rejects jobUrl: %s", async (_label, jobUrl) => {
    const res = await post(tokenA, { company: "A", roleTitle: "B", jobUrl });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields[0].path).toBe("jobUrl");
  });

  it("rejects a userId in the body and creates nothing", async () => {
    const res = await post(tokenA, { company: "Sneaky", roleTitle: "B", userId: userB });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([{ path: "userId", message: "Not an allowed field." }]);
    const rows = await db.select().from(applications).where(eq(applications.company, "Sneaky"));
    expect(rows).toHaveLength(0);
  });

  it("rejects missing or blank required fields", async () => {
    const res = await post(tokenA, { company: "   " });
    expect(res.statusCode).toBe(400);
    const paths = res.json().error.fields.map((f: { path: string }) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["company", "roleTitle"]));
  });

  it("leaves no partial data when the status event insert fails", async () => {
    // Wrap the real db so that, inside the transaction, inserting into
    // status_events throws. The application insert has already run by then.
    const failingDb = {
      transaction: (fn: (tx: Db) => Promise<unknown>) =>
        db.transaction((tx) =>
          fn(
            new Proxy(tx, {
              get(target, prop, receiver) {
                if (prop !== "insert") return Reflect.get(target, prop, receiver);
                return (table: unknown) => {
                  if (table === statusEvents) throw new Error("simulated failure");
                  return target.insert(table as typeof applications);
                };
              },
            }) as unknown as Db,
          ),
        ),
      // Only `transaction` is used by createApplication. The cast is a test
      // double, not production code.
    } as unknown as Db;

    await expect(
      createApplication(failingDb, userA, { company: "Rollback Co", roleTitle: "B", status: "saved" }),
    ).rejects.toThrow("simulated failure");

    const rows = await db.select().from(applications).where(eq(applications.company, "Rollback Co"));
    expect(rows).toHaveLength(0);
  });
});

describe("GET /applications", () => {
  it("returns only the signed-in user's applications", async () => {
    await post(tokenA, { company: "A's job", roleTitle: "X" });
    await post(tokenB, { company: "B's job", roleTitle: "Y" });

    const a = (await list(tokenA)).json();
    const b = (await list(tokenB)).json();
    expect(a.applications.map((x: { company: string }) => x.company)).toEqual(["A's job"]);
    expect(b.applications.map((x: { company: string }) => x.company)).toEqual(["B's job"]);
  });

  it("orders by latest activity and includes lastActivityAt", async () => {
    await post(tokenA, { company: "Old", roleTitle: "X", occurredAt: "2026-11-01T00:00:00Z" });
    await post(tokenA, { company: "Recent", roleTitle: "X", occurredAt: "2026-12-10T00:00:00Z" });
    await post(tokenA, { company: "Middle", roleTitle: "X", occurredAt: "2026-11-20T00:00:00Z" });

    const { applications: items } = (await list(tokenA)).json();
    expect(items.map((x: { company: string }) => x.company)).toEqual(["Recent", "Middle", "Old"]);
    expect(items[0].lastActivityAt).toBe("2026-12-10T00:00:00.000Z");
  });

  it("caps results and says when there are more", async () => {
    for (const company of ["One", "Two", "Three"]) await post(tokenA, { company, roleTitle: "X" });

    const res = (await list(tokenA, "?limit=2")).json();
    expect(res.applications).toHaveLength(2);
    expect(res.hasMore).toBe(true);
    expect((await list(tokenA, "?limit=3")).json().hasMore).toBe(false);
  });

  it("rejects a limit above the cap", async () => {
    const res = await list(tokenA, `?limit=${LIST_LIMIT_MAX + 1}`);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields[0].path).toBe("limit");
  });
});
