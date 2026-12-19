import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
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

async function createForA(extra: object = {}) {
  const res = await app.inject({
    method: "POST",
    url: "/applications",
    headers: bearer(tokenA),
    payload: { company: "Acmee", roleTitle: "SWE", status: "applied", ...extra },
  });
  return res.json() as { id: string; updatedAt: string };
}

const patch = (token: string, id: string, payload: unknown) =>
  app.inject({
    method: "PATCH",
    url: `/applications/${id}`,
    headers: bearer(token),
    payload: payload as object,
  });
const del = (token: string, id: string) =>
  app.inject({ method: "DELETE", url: `/applications/${id}`, headers: bearer(token) });
const stored = async (id: string) =>
  (await db.select().from(applications).where(eq(applications.id, id)))[0];
const eventsOf = (id: string) =>
  db.select().from(statusEvents).where(eq(statusEvents.applicationId, id));

describe("PATCH /applications/:id", () => {
  it("changes only the fields sent and refreshes updatedAt", async () => {
    const created = await createForA({ notes: "Keep me" });
    const res = await patch(tokenA, created.id, { company: "Acme" });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ company: "Acme", roleTitle: "SWE", notes: "Keep me" });
    expect(Date.parse(body.updatedAt)).toBeGreaterThan(Date.parse(created.updatedAt));
  });

  it("clears optional fields with null", async () => {
    const created = await createForA({
      jobUrl: "https://jobs.example.com/1",
      source: "referral",
      nextFollowUpOn: "2027-01-05",
      notes: "Ask about the team",
    });
    const res = await patch(tokenA, created.id, {
      jobUrl: null,
      source: null,
      nextFollowUpOn: null,
      notes: null,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ jobUrl: null, source: null, nextFollowUpOn: null, notes: null });
  });

  it("sets a follow-up date as a plain calendar day", async () => {
    const created = await createForA();
    const res = await patch(tokenA, created.id, { nextFollowUpOn: "2027-01-05" });
    expect(res.json().nextFollowUpOn).toBe("2027-01-05");
  });

  it("does not allow clearing company or role title", async () => {
    const created = await createForA();
    const res = await patch(tokenA, created.id, { company: null, roleTitle: "  " });
    expect(res.statusCode).toBe(400);
    const paths = res.json().error.fields.map((f: { path: string }) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["company", "roleTitle"]));
  });

  it("rejects an empty body", async () => {
    const created = await createForA();
    const res = await patch(tokenA, created.id, {});
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields).toEqual([
      { path: "(body)", message: "Send at least one field to change." },
    ]);
  });

  it.each(["currentStatus", "status"])(
    "cannot change status through %s, and writes nothing",
    async (field) => {
      const created = await createForA();
      const res = await patch(tokenA, created.id, { company: "Changed", [field]: "offer" });

      expect(res.statusCode).toBe(400);
      expect(res.json().error.fields).toEqual([
        { path: field, message: "Change status with PATCH /applications/:id/status." },
      ]);
      const row = await stored(created.id);
      expect(row?.currentStatus).toBe("applied");
      expect(row?.company).toBe("Acmee"); // the valid field was not applied either
      expect(await eventsOf(created.id)).toHaveLength(1);
    },
  );

  it("rejects userId", async () => {
    const created = await createForA();
    const res = await patch(tokenA, created.id, { userId: userB });
    expect(res.statusCode).toBe(400);
    expect((await stored(created.id))?.userId).toBe(userA);
  });

  it("validates fields the same way as create", async () => {
    const created = await createForA();
    const res = await patch(tokenA, created.id, { jobUrl: "javascript:alert(1)" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields[0].path).toBe("jobUrl");
  });

  it("is a 404 for another user's application, which stays unchanged", async () => {
    const created = await createForA();
    const res = await patch(tokenB, created.id, { company: "Hijacked" });
    expect(res.statusCode).toBe(404);
    expect((await stored(created.id))?.company).toBe("Acmee");
  });

  it("is a 404 for a malformed id", async () => {
    expect((await patch(tokenA, "not-a-uuid", { company: "X" })).statusCode).toBe(404);
  });
});

describe("DELETE /applications/:id", () => {
  it("returns 204 and removes the application and its timeline (cascade)", async () => {
    const created = await createForA();
    await app.inject({
      method: "PATCH",
      url: `/applications/${created.id}/status`,
      headers: bearer(tokenA),
      payload: { status: "screen" },
    });
    expect(await eventsOf(created.id)).toHaveLength(2);

    const res = await del(tokenA, created.id);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(await stored(created.id)).toBeUndefined();
    expect(await eventsOf(created.id)).toHaveLength(0);
  });

  it("returns 404 the second time", async () => {
    const created = await createForA();
    expect((await del(tokenA, created.id)).statusCode).toBe(204);
    expect((await del(tokenA, created.id)).statusCode).toBe(404);
  });

  it("is a 404 for another user's application, which still exists", async () => {
    const created = await createForA();
    const res = await del(tokenB, created.id);
    expect(res.statusCode).toBe(404);
    expect(await stored(created.id)).toBeDefined();
    expect(await eventsOf(created.id)).toHaveLength(1);
  });

  it("is a 404 for a malformed id", async () => {
    expect((await del(tokenA, "not-a-uuid")).statusCode).toBe(404);
  });
});
