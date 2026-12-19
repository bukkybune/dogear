import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { FUTURE_TOLERANCE_MS } from "@dogear/shared";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { applications, statusEvents } from "../src/db/schema";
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

type Event = { id: string; status: string; occurredAt: string; note: string | null };

const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  app.inject({ method, url, headers: bearer(token), ...(payload && { payload }) });

// An application applied on Dec 1, then moved through `steps`. Returns its id
// and its events, oldest first.
async function setup(steps: Array<{ status: string; occurredAt: string; note?: string }> = []) {
  const created = await req("POST", "/applications", tokenA, {
    company: "Acme",
    roleTitle: "SWE",
    status: "applied",
    occurredAt: "2026-12-01T12:00:00.000Z",
  });
  const id: string = created.json().id;
  for (const step of steps) await req("PATCH", `/applications/${id}/status`, tokenA, step);
  const events: Event[] = (await req("GET", `/applications/${id}`, tokenA)).json().timeline;
  return { id, events };
}

const editEvent = (token: string, id: string, eventId: string, payload: object) =>
  req("PATCH", `/applications/${id}/events/${eventId}`, token, payload);
const removeEvent = (token: string, id: string, eventId: string) =>
  req("DELETE", `/applications/${id}/events/${eventId}`, token);
const stored = async (id: string) => (await db.select().from(applications).where(eq(applications.id, id)))[0]!;
const storedEvent = async (eventId: string) =>
  (await db.select().from(statusEvents).where(eq(statusEvents.id, eventId)))[0];

describe("PATCH /applications/:id/events/:eventId", () => {
  it("edits the note, clears it with null, and returns the updated timeline", async () => {
    const { id, events } = await setup();
    const res = await editEvent(tokenA, id, events[0]!.id, { note: "  Via the careers page  " });
    expect(res.statusCode).toBe(200);
    expect(res.json().timeline[0]).toMatchObject({ id: events[0]!.id, note: "Via the careers page" });

    const cleared = await editEvent(tokenA, id, events[0]!.id, { note: null });
    expect(cleared.json().timeline[0].note).toBeNull();
  });

  it("edits the date and refreshes the application's updatedAt", async () => {
    const { id, events } = await setup();
    const before = (await stored(id)).updatedAt;
    await new Promise((r) => setTimeout(r, 20));

    const res = await editEvent(tokenA, id, events[0]!.id, { occurredAt: "2026-11-20T12:00:00.000Z" });
    expect(res.json().timeline[0].occurredAt).toBe("2026-11-20T12:00:00.000Z");
    expect((await stored(id)).updatedAt.getTime()).toBeGreaterThan(before.getTime());
  });

  it("rejects a date in the future but allows the 5-minute tolerance", async () => {
    const { id, events } = await setup();
    const tooLate = new Date(Date.now() + FUTURE_TOLERANCE_MS + 60_000).toISOString();
    const res = await editEvent(tokenA, id, events[0]!.id, { occurredAt: tooLate });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([{ path: "occurredAt", message: "Cannot be in the future." }]);

    const slightlyAhead = new Date(Date.now() + 60_000).toISOString();
    expect((await editEvent(tokenA, id, events[0]!.id, { occurredAt: slightlyAhead })).statusCode).toBe(200);
  });

  it.each([["status"], ["closeReason"], ["via"], ["applicationId"]])(
    "does not allow changing %s (strict body)",
    async (field) => {
      const { id, events } = await setup();
      const res = await editEvent(tokenA, id, events[0]!.id, { [field]: "screen" });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.fields).toEqual([{ path: field, message: "Not an allowed field." }]);
      expect((await storedEvent(events[0]!.id))?.status).toBe("applied");
    },
  );

  it("rejects an empty body", async () => {
    const { id, events } = await setup();
    const res = await editEvent(tokenA, id, events[0]!.id, {});
    expect(res.statusCode).toBe(400);
  });

  it("is a 404 for another user, who changes nothing", async () => {
    const { id, events } = await setup();
    const res = await editEvent(tokenB, id, events[0]!.id, { note: "hijacked" });
    expect(res.statusCode).toBe(404);
    expect((await storedEvent(events[0]!.id))?.note).toBeNull();
  });

  it("is a 404 through a different application of the same user", async () => {
    const one = await setup();
    const two = await setup();
    const res = await editEvent(tokenA, two.id, one.events[0]!.id, { note: "wrong place" });
    expect(res.statusCode).toBe(404);
    expect((await storedEvent(one.events[0]!.id))?.note).toBeNull();
  });

  it("is a 404 for malformed ids", async () => {
    const { id } = await setup();
    expect((await editEvent(tokenA, id, "not-a-uuid", { note: "x" })).statusCode).toBe(404);
  });
});

describe("recomputing the current status", () => {
  it("editing an older entry's date never changes the current status", async () => {
    const { id, events } = await setup([{ status: "interview", occurredAt: "2026-12-10T12:00:00.000Z" }]);
    expect((await stored(id)).currentStatus).toBe("interview");

    // Applied now has the latest date, but Interview was recorded later.
    const applied = events.find((e) => e.status === "applied")!;
    const res = await editEvent(tokenA, id, applied.id, { occurredAt: "2026-12-15T12:00:00.000Z" });
    expect(res.json().currentStatus).toBe("interview");
    expect((await stored(id)).currentStatus).toBe("interview");
    expect(res.json().timeline.at(-1).status).toBe("applied"); // the timeline still orders by date
  });

  it("editing a date to tie with another entry does not change the status", async () => {
    const { id, events } = await setup([{ status: "screen", occurredAt: "2026-12-10T12:00:00.000Z" }]);
    // Move "applied" (recorded first) onto the same instant as "screen".
    const applied = events.find((e) => e.status === "applied")!;
    const res = await editEvent(tokenA, id, applied.id, { occurredAt: "2026-12-10T12:00:00.000Z" });
    expect(res.json().currentStatus).toBe("screen");
  });

  it("same-status date edit (what the status form sends) changes the date, not the status", async () => {
    const { id, events } = await setup([{ status: "interview", occurredAt: "2026-12-10T12:00:00.000Z" }]);
    const interview = events.find((e) => e.status === "interview")!;
    const res = await editEvent(tokenA, id, interview.id, { occurredAt: "2026-12-08T12:00:00.000Z" });

    expect(res.json().currentStatus).toBe("interview");
    expect(res.json().timeline).toHaveLength(2); // edited in place, no new event
    expect(res.json().timeline.at(-1)).toMatchObject({ id: interview.id, occurredAt: "2026-12-08T12:00:00.000Z" });
  });
});

describe("regression: backdating the current status's date", () => {
  // Reported bug: a job added today (default Saved) and moved to Applied;
  // the status form's same-status date edit moves Applied 3 days back; the
  // job flips to Saved because Saved now has the later occurred_at.
  it("keeps the status the user chose when its date is moved earlier", async () => {
    const created = await req("POST", "/applications", tokenA, { company: "Repro", roleTitle: "SWE" });
    const id: string = created.json().id;
    await req("PATCH", `/applications/${id}/status`, tokenA, { status: "applied" });
    const applied = (await req("GET", `/applications/${id}`, tokenA))
      .json()
      .timeline.find((e: Event) => e.status === "applied") as Event;

    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
    // Exactly what the status form sends for "same status, date changed".
    const res = await editEvent(tokenA, id, applied.id, { occurredAt: threeDaysAgo });

    expect(res.statusCode).toBe(200);
    expect(res.json().currentStatus).toBe("applied");
    expect((await stored(id)).currentStatus).toBe("applied");
  });

  it("a deliberate move back to Saved with a past date makes it Saved", async () => {
    const { id } = await setup([{ status: "screen", occurredAt: "2026-12-05T12:00:00.000Z" }]);
    const res = await req("PATCH", `/applications/${id}/status`, tokenA, {
      status: "saved",
      occurredAt: "2026-11-25T12:00:00.000Z", // earlier than every other entry
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().currentStatus).toBe("saved");
    expect((await stored(id)).currentStatus).toBe("saved");
    expect(res.json().timeline[0].status).toBe("saved"); // oldest by date
  });
});

describe("DELETE /applications/:id/events/:eventId", () => {
  it("deleting the latest event reverts to the previous status", async () => {
    const { id, events } = await setup([
      { status: "screen", occurredAt: "2026-12-05T12:00:00.000Z" },
      { status: "interview", occurredAt: "2026-12-10T12:00:00.000Z" },
    ]);
    const latest = events.at(-1)!;
    const before = (await stored(id)).updatedAt;
    await new Promise((r) => setTimeout(r, 20));

    const res = await removeEvent(tokenA, id, latest.id);
    expect(res.statusCode).toBe(200);
    expect(res.json().currentStatus).toBe("screen");
    expect(res.json().timeline.map((e: Event) => e.status)).toEqual(["applied", "screen"]);
    expect(await storedEvent(latest.id)).toBeUndefined();
    expect((await stored(id)).updatedAt.getTime()).toBeGreaterThan(before.getTime());
  });

  it("deleting an entry that is not the most recently recorded leaves the status alone", async () => {
    const { id, events } = await setup([
      { status: "screen", occurredAt: "2026-12-05T12:00:00.000Z" },
      { status: "interview", occurredAt: "2026-12-10T12:00:00.000Z" },
    ]);
    const screen = events.find((e) => e.status === "screen")!;
    const res = await removeEvent(tokenA, id, screen.id);
    expect(res.json().currentStatus).toBe("interview");
  });

  it("refuses to delete the last event (409) and keeps it", async () => {
    const { id, events } = await setup();
    const res = await removeEvent(tokenA, id, events[0]!.id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("last_event");
    expect(await storedEvent(events[0]!.id)).toBeDefined();
  });

  it("is a 404 for another user, and the event remains", async () => {
    const { id, events } = await setup([{ status: "screen", occurredAt: "2026-12-05T12:00:00.000Z" }]);
    expect((await removeEvent(tokenB, id, events[1]!.id)).statusCode).toBe(404);
    expect(await storedEvent(events[1]!.id)).toBeDefined();
  });

  it("is a 404 through a different application of the same user", async () => {
    const one = await setup([{ status: "screen", occurredAt: "2026-12-05T12:00:00.000Z" }]);
    const two = await setup([{ status: "screen", occurredAt: "2026-12-05T12:00:00.000Z" }]);
    expect((await removeEvent(tokenA, two.id, one.events[1]!.id)).statusCode).toBe(404);
    expect(await storedEvent(one.events[1]!.id)).toBeDefined();
  });

  it("is a 404 for an unknown event", async () => {
    const { id } = await setup();
    expect((await removeEvent(tokenA, id, "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b")).statusCode).toBe(404);
  });
});
