// GET /analytics/summary: counts only, the caller's only. Each test reads
// the counts before and after its own changes, so other rows in the test
// accounts do not matter. Cleanup deletes only the jobs this file created
// (through the API, so people left with no job go too).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { sql } from "../src/db/client";
import { bearer, signInTwoUsers } from "./helpers";

const app = buildApp();
let users: Awaited<ReturnType<typeof signInTwoUsers>>;
const created: { id: string; token: string }[] = [];

type Summary = {
  byStatus: Record<string, number>;
  everApplied: number;
  reachedScreenOrLater: number;
  reachedInterviewOrLater: number;
  people: number;
  touches: number;
  appliedWithPerson: number;
  optFit: { yes: number; no: number; unknown: number };
  sponsorship: { yes: number; no: number; unknown: number };
};

const summary = async (token: string): Promise<Summary> => {
  const res = await app.inject({ method: "GET", url: "/analytics/summary", headers: bearer(token) });
  expect(res.statusCode).toBe(200);
  return res.json();
};
async function createJob(token: string, body: object) {
  const res = await app.inject({ method: "POST", url: "/applications", headers: bearer(token), payload: { company: "Analytics Check Co", roleTitle: "Analyst", ...body } });
  expect(res.statusCode).toBe(201);
  created.push({ id: res.json().id, token });
  return res.json().id as string;
}
const move = (token: string, id: string, status: string) =>
  app.inject({ method: "PATCH", url: `/applications/${id}/status`, headers: bearer(token), payload: { status } });
const delta = (after: Summary, before: Summary) => ({
  byStatus: Object.fromEntries(Object.keys(after.byStatus).map((k) => [k, after.byStatus[k]! - before.byStatus[k]!])),
  everApplied: after.everApplied - before.everApplied,
  reachedScreenOrLater: after.reachedScreenOrLater - before.reachedScreenOrLater,
  reachedInterviewOrLater: after.reachedInterviewOrLater - before.reachedInterviewOrLater,
  people: after.people - before.people,
  touches: after.touches - before.touches,
  appliedWithPerson: after.appliedWithPerson - before.appliedWithPerson,
  optFit: { yes: after.optFit.yes - before.optFit.yes, no: after.optFit.no - before.optFit.no, unknown: after.optFit.unknown - before.optFit.unknown },
  sponsorship: { yes: after.sponsorship.yes - before.sponsorship.yes, no: after.sponsorship.no - before.sponsorship.no, unknown: after.sponsorship.unknown - before.sponsorship.unknown },
});

beforeAll(async () => {
  users = await signInTwoUsers(app);
});
afterAll(async () => {
  for (const { id, token } of created) await app.inject({ method: "DELETE", url: `/applications/${id}`, headers: bearer(token) });
  await app.close();
  await sql.end();
});

describe("GET /analytics/summary", () => {
  it("needs a valid token", async () => {
    expect((await app.inject({ method: "GET", url: "/analytics/summary" })).statusCode).toBe(401);
  });

  it("refuses any query key, a userId included", async () => {
    const res = await app.inject({ method: "GET", url: `/analytics/summary?userId=${users.userB}`, headers: bearer(users.tokenA) });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_input");
  });

  it("returns counts only, in a strict shape", async () => {
    const res = await app.inject({ method: "GET", url: "/analytics/summary", headers: bearer(users.tokenA) });
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(["appliedWithPerson", "byStatus", "everApplied", "optFit", "people", "reachedInterviewOrLater", "reachedScreenOrLater", "sponsorship", "touches"]);
    expect(Object.keys(body.byStatus).sort()).toEqual(["applied", "closed", "interview", "offer", "saved", "screen"]);
    expect(Object.keys(body.optFit).sort()).toEqual(["no", "unknown", "yes"]);
    expect(Object.keys(body.sponsorship).sort()).toEqual(["no", "unknown", "yes"]);
    const numbers = [...Object.values(body.byStatus), body.everApplied, body.reachedScreenOrLater, body.reachedInterviewOrLater, body.people, body.touches, body.appliedWithPerson, ...Object.values(body.optFit), ...Object.values(body.sponsorship)];
    expect(numbers.every((n) => Number.isInteger(n) && (n as number) >= 0)).toBe(true);
    expect(res.body).not.toMatch(/"id"|company|roleTitle|Analytics Check Co/);
  });

  it("counts by the definitions, from history (applied then closed still counts), and only the caller's", async () => {
    const beforeA = await summary(users.tokenA);
    const beforeB = await summary(users.tokenB);

    const j1 = await createJob(users.tokenA, { status: "saved", optFit: "yes" }); // saved
    const j2 = await createJob(users.tokenA, { status: "applied", optFit: "no" }); // applied → screen → closed
    await move(users.tokenA, j2, "screen");
    await move(users.tokenA, j2, "closed");
    const j3 = await createJob(users.tokenA, { status: "applied", sponsorship: "yes" }); // applied, with a person and a touch
    const person = (await app.inject({ method: "POST", url: `/applications/${j3}/people`, headers: bearer(users.tokenA), payload: { name: "Analytics Person" } })).json();
    await app.inject({ method: "POST", url: `/people/${person.id}/touches`, headers: bearer(users.tokenA), payload: { kind: "connection_request", occurredOn: "2026-12-01" } });
    await createJob(users.tokenA, { status: "offer" }); // offer with no applied event: still ever applied and reached
    const j5 = await createJob(users.tokenA, { status: "saved" }); // saved → applied → closed, never screened
    await move(users.tokenA, j5, "applied");
    await move(users.tokenA, j5, "closed");
    const j7 = await createJob(users.tokenA, { status: "applied" }); // applied → interview → closed: still reached an interview
    await move(users.tokenA, j7, "interview");
    await move(users.tokenA, j7, "closed");
    const j6 = await createJob(users.tokenA, { status: "saved" }); // saved with a person: not an applied job
    await app.inject({ method: "POST", url: `/applications/${j6}/people`, headers: bearer(users.tokenA), payload: { name: "Saved Person" } });
    expect(j1).toBeTruthy();

    expect(delta(await summary(users.tokenA), beforeA)).toEqual({
      byStatus: { saved: 2, applied: 1, screen: 0, interview: 0, offer: 1, closed: 3 },
      everApplied: 5,
      reachedScreenOrLater: 3,
      reachedInterviewOrLater: 2,
      people: 2,
      touches: 1,
      appliedWithPerson: 1,
      optFit: { yes: 1, no: 1, unknown: 5 },
      sponsorship: { yes: 1, no: 0, unknown: 6 },
    });
    // The second user's counts did not move.
    expect(await summary(users.tokenB)).toEqual(beforeB);
  });
});
