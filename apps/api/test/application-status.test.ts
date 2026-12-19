import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { FUTURE_TOLERANCE_MS } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql, type Db } from "../src/db/client";
import { applications, statusEvents } from "../src/db/schema";
import { changeStatus } from "../src/services/applications";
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

// Create an application for user A, applied at `occurredAt`; returns its id.
async function createApplied(occurredAt = "2026-12-01T00:00:00Z"): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/applications",
    headers: bearer(tokenA),
    payload: { company: "Acme", roleTitle: "SWE", status: "applied", occurredAt },
  });
  return res.json().id;
}

const getOne = (token: string, id: string) =>
  app.inject({ method: "GET", url: `/applications/${id}`, headers: bearer(token) });
const setStatus = (token: string, id: string, payload: object) =>
  app.inject({ method: "PATCH", url: `/applications/${id}/status`, headers: bearer(token), payload });
const eventCount = async (id: string) =>
  (await db.select().from(statusEvents).where(eq(statusEvents.applicationId, id))).length;
const storedStatus = async (id: string) =>
  (await db.select().from(applications).where(eq(applications.id, id)))[0]?.currentStatus;

describe("GET /applications/:id", () => {
  it("returns the application with its timeline, oldest first", async () => {
    const id = await createApplied("2026-12-01T00:00:00Z");
    await setStatus(tokenA, id, { status: "screen", occurredAt: "2026-12-05T00:00:00Z", note: "Call with recruiter" });

    const res = await getOne(tokenA, id);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.currentStatus).toBe("screen");
    expect(body.timeline.map((e: { status: string }) => e.status)).toEqual(["applied", "screen"]);
    expect(body.timeline[1]).toMatchObject({ note: "Call with recruiter", via: "manual" });
  });

  it("is a 404 for another user's application, the same as a missing one", async () => {
    const id = await createApplied();
    const theirs = await getOne(tokenB, id);
    const missing = await getOne(tokenB, "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b");
    expect(theirs.statusCode).toBe(404);
    expect(theirs.json()).toEqual(missing.json());
  });

  it("is a 404 for a malformed id", async () => {
    expect((await getOne(tokenA, "not-a-uuid")).statusCode).toBe(404);
  });
});

describe("PATCH /applications/:id/status", () => {
  it("adds an event and moves the current status", async () => {
    const id = await createApplied();
    const res = await setStatus(tokenA, id, { status: "interview" });
    expect(res.statusCode).toBe(200);
    expect(res.json().currentStatus).toBe("interview");
    expect(res.json().timeline).toHaveLength(2);
    expect(await storedStatus(id)).toBe("interview");
  });

  it("a move with a past date still becomes the current status (latest recorded wins)", async () => {
    const id = await createApplied("2026-12-01T00:00:00Z");
    await setStatus(tokenA, id, { status: "interview", occurredAt: "2026-12-10T00:00:00Z" });
    // Move to Screen dated Dec 5, before the interview: it is the latest
    // choice, so it is current; the timeline still orders by date.
    const res = await setStatus(tokenA, id, { status: "screen", occurredAt: "2026-12-05T00:00:00Z" });

    expect(res.statusCode).toBe(200);
    expect(res.json().currentStatus).toBe("screen");
    expect(res.json().timeline.map((e: { status: string }) => e.status)).toEqual([
      "applied",
      "screen",
      "interview",
    ]);
  });

  it("a move dated the same instant as the previous entry becomes current", async () => {
    const same = "2026-12-01T00:00:00Z";
    const id = await createApplied(same);
    const res = await setStatus(tokenA, id, { status: "screen", occurredAt: same });
    expect(res.json().currentStatus).toBe("screen");
  });

  it("rejects moving to the same status without a note (409, nothing written)", async () => {
    const id = await createApplied();
    const res = await setStatus(tokenA, id, { status: "applied" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("already_in_status");
    expect(await eventCount(id)).toBe(1);
  });

  it("allows the same status with a note, recorded as an event", async () => {
    const id = await createApplied();
    const res = await setStatus(tokenA, id, { status: "applied", note: "Followed up by email" });
    expect(res.statusCode).toBe(200);
    expect(res.json().timeline.at(-1)).toMatchObject({ status: "applied", note: "Followed up by email" });
  });

  it("treats a blank note as no note", async () => {
    const id = await createApplied();
    expect((await setStatus(tokenA, id, { status: "applied", note: "   " })).statusCode).toBe(409);
  });

  it("rejects an occurredAt in the future", async () => {
    const id = await createApplied();
    const later = new Date(Date.now() + FUTURE_TOLERANCE_MS + 60_000).toISOString();
    expect((await setStatus(tokenA, id, { status: "screen", occurredAt: later })).statusCode).toBe(400);
  });

  it("is a 404 for another user's application and writes nothing", async () => {
    const id = await createApplied();
    const res = await setStatus(tokenB, id, { status: "offer" });
    expect(res.statusCode).toBe(404);
    expect(await eventCount(id)).toBe(1);
    expect(await storedStatus(id)).toBe("applied");
  });

  it("stays consistent when two changes race", async () => {
    const id = await createApplied();
    const [r1, r2] = await Promise.all([
      setStatus(tokenA, id, { status: "screen" }),
      setStatus(tokenA, id, { status: "interview" }),
    ]);
    expect([r1.statusCode, r2.statusCode]).toEqual([200, 200]);

    // Whichever finished last, the stored status matches the most recently
    // recorded entry.
    const body = (await getOne(tokenA, id)).json();
    expect(body.timeline).toHaveLength(3);
    const latestRecorded = [...body.timeline].sort(
      (a: { createdAt: string }, b: { createdAt: string }) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )[0];
    expect(body.currentStatus).toBe(latestRecorded.status);
  });

  it("leaves no partial data when updating current_status fails", async () => {
    const id = await createApplied();
    // Inside the transaction, the event insert succeeds and then the update
    // of applications throws.
    const failingDb = {
      transaction: (fn: (tx: Db) => Promise<unknown>) =>
        db.transaction((tx) =>
          fn(
            new Proxy(tx, {
              get(target, prop, receiver) {
                if (prop !== "update") return Reflect.get(target, prop, receiver);
                return () => {
                  throw new Error("simulated failure");
                };
              },
            }) as unknown as Db,
          ),
        ),
      // Test double: changeStatus only calls `transaction` before failing.
    } as unknown as Db;

    await expect(changeStatus(failingDb, userA, id, { status: "offer" })).rejects.toThrow(
      "simulated failure",
    );
    expect(await eventCount(id)).toBe(1); // the inserted event was rolled back
    expect(await storedStatus(id)).toBe("applied");
  });
});
