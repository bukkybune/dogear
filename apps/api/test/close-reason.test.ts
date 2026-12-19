import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { statusEvents } from "../src/db/schema";
import { bearer, deleteApplicationsOf, signInTwoUsers } from "./helpers";

const app = buildApp();
let tokenA: string;
let userA: string;
let userB: string;

beforeAll(async () => {
  ({ tokenA, userA, userB } = await signInTwoUsers(app));
});
beforeEach(() => deleteApplicationsOf([userA, userB]));
afterAll(async () => {
  await deleteApplicationsOf([userA, userB]);
  await app.close();
  await sql.end();
});

async function createApplied(): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/applications",
    headers: bearer(tokenA),
    payload: { company: "Acme", roleTitle: "SWE", status: "applied", occurredAt: "2026-12-01T00:00:00Z" },
  });
  return res.json().id;
}

const setStatus = (id: string, payload: object) =>
  app.inject({ method: "PATCH", url: `/applications/${id}/status`, headers: bearer(tokenA), payload });
const getOne = (id: string) =>
  app.inject({ method: "GET", url: `/applications/${id}`, headers: bearer(tokenA) });

describe("closeReason on the status route", () => {
  it("is stored on the closed event and derived onto the application", async () => {
    const id = await createApplied();
    const res = await setStatus(id, { status: "closed", closeReason: "rejected" });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.currentStatus).toBe("closed");
    expect(body.closedReason).toBe("rejected");
    expect(body.timeline.at(-1)).toMatchObject({ status: "closed", closedReason: "rejected" });
    expect(body.timeline[0].closedReason).toBeNull();
  });

  it("is optional: closing without one gives closedReason null", async () => {
    const id = await createApplied();
    const res = await setStatus(id, { status: "closed" });
    expect(res.json().closedReason).toBeNull();
  });

  it("is rejected when the status is not closed, and nothing is written", async () => {
    const id = await createApplied();
    const res = await setStatus(id, { status: "screen", closeReason: "rejected" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([
      { path: "closeReason", message: "Only allowed when the status is closed." },
    ]);
    expect((await getOne(id)).json().timeline).toHaveLength(1);
  });

  it("rejects an unknown reason", async () => {
    const id = await createApplied();
    const res = await setStatus(id, { status: "closed", closeReason: "not_a_reason" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields[0].path).toBe("closeReason");
  });

  it("is not accepted when creating an application", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/applications",
      headers: bearer(tokenA),
      payload: { company: "A", roleTitle: "B", status: "closed", closeReason: "rejected" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([{ path: "closeReason", message: "Not an allowed field." }]);
  });

  it("can be added or corrected after closing (a reason counts as new information)", async () => {
    const id = await createApplied();
    await setStatus(id, { status: "closed" });
    const added = await setStatus(id, { status: "closed", closeReason: "no_response" });
    expect(added.statusCode).toBe(200);
    expect(added.json().closedReason).toBe("no_response");

    const corrected = await setStatus(id, { status: "closed", closeReason: "withdrawn" });
    expect(corrected.json().closedReason).toBe("withdrawn");
  });

  it("still returns 409 for closed → closed with neither a note nor a reason", async () => {
    const id = await createApplied();
    await setStatus(id, { status: "closed", closeReason: "rejected" });
    expect((await setStatus(id, { status: "closed" })).statusCode).toBe(409);
  });
});

describe("derived closedReason", () => {
  it("keeps the reason through a later note-only closed event", async () => {
    const id = await createApplied();
    await setStatus(id, { status: "closed", closeReason: "rejected" });
    const res = await setStatus(id, { status: "closed", note: "Got a feedback email" });
    expect(res.json().closedReason).toBe("rejected");
  });

  it("clears when the application is reopened", async () => {
    const id = await createApplied();
    await setStatus(id, { status: "closed", closeReason: "rejected" });
    const res = await setStatus(id, { status: "applied", note: "They reopened the role" });
    expect(res.json().currentStatus).toBe("applied");
    expect(res.json().closedReason).toBeNull();
  });

  it("does not bring back an old reason when closed again without one", async () => {
    const id = await createApplied();
    await setStatus(id, { status: "closed", closeReason: "rejected" });
    await setStatus(id, { status: "screen" });
    const res = await setStatus(id, { status: "closed" });
    expect(res.json().closedReason).toBeNull();
  });

  it("a close dated before an earlier-recorded entry still closes, with its reason", async () => {
    const id = await createApplied(); // applied Dec 1
    await setStatus(id, { status: "interview", occurredAt: "2026-12-10T00:00:00Z" });
    // Closed, dated Dec 5 (before the interview's date) but recorded last.
    const res = await setStatus(id, {
      status: "closed",
      closeReason: "rejected",
      occurredAt: "2026-12-05T00:00:00Z",
    });
    expect(res.json().currentStatus).toBe("closed");
    expect(res.json().closedReason).toBe("rejected");
  });

  it("closed → reopened → closed again follows recording order, not dates", async () => {
    const id = await createApplied(); // applied Dec 1
    const closed = await setStatus(id, {
      status: "closed",
      closeReason: "rejected",
      occurredAt: "2026-12-15T00:00:00Z",
    });
    expect(closed.statusCode).toBe(200);
    expect(closed.json().closedReason).toBe("rejected");

    // Reopened, dated Dec 5: earlier than the close (Dec 15), but recorded after it.
    const reopened = await setStatus(id, { status: "applied", occurredAt: "2026-12-05T00:00:00Z" });
    expect(reopened.json().currentStatus).toBe("applied");
    expect(reopened.json().closedReason).toBeNull();

    // Closed again with no reason, dated Dec 3: the old "rejected" (recorded
    // before the reopen) must not come back, even though its date is later.
    const closedAgain = await setStatus(id, { status: "closed", occurredAt: "2026-12-03T00:00:00Z" });
    expect(closedAgain.json().currentStatus).toBe("closed");
    expect(closedAgain.json().closedReason).toBeNull();

    // A reason given now applies.
    const withReason = await setStatus(id, { status: "closed", closeReason: "withdrawn" });
    expect(withReason.json().closedReason).toBe("withdrawn");
  });

  it("appears on list items and on create and edit responses", async () => {
    const id = await createApplied();
    await setStatus(id, { status: "closed", closeReason: "offer_declined" });

    const list = await app.inject({ method: "GET", url: "/applications", headers: bearer(tokenA) });
    expect(list.json().applications[0].closedReason).toBe("offer_declined");

    const edited = await app.inject({
      method: "PATCH",
      url: `/applications/${id}`,
      headers: bearer(tokenA),
      payload: { notes: "Chose another offer" },
    });
    expect(edited.json().closedReason).toBe("offer_declined");

    const created = await app.inject({
      method: "POST",
      url: "/applications",
      headers: bearer(tokenA),
      payload: { company: "New", roleTitle: "X" },
    });
    expect(created.json().closedReason).toBeNull();
  });
});

describe("database constraint", () => {
  it("refuses a close reason on a non-closed event, whoever writes it", async () => {
    const id = await createApplied();
    const error: unknown = await db
      .insert(statusEvents)
      .values({ applicationId: id, status: "applied", closeReason: "rejected" })
      .catch((e: unknown) => e);

    // Drizzle wraps the driver error; the Postgres details are on `cause`.
    const pg = (error as { cause?: { code?: string; constraint_name?: string } }).cause;
    expect(pg?.code).toBe("23514"); // check_violation
    expect(pg?.constraint_name).toBe("status_events_close_reason_only_when_closed");
  });
});
