import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { applications, statusEvents } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { bearer, deleteApplicationsOf, signInTwoUsers } from "./helpers";

// The Chrome extension's routes: POST /applications/match, plus the `via`
// field on create and status changes. Test users 2 (A) and 3 (B).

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

const create = async (token: string, payload: Record<string, unknown>) => {
  const res = await app.inject({ method: "POST", url: "/applications", headers: bearer(token), payload });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string };
};
const match = (token: string | null, payload: unknown) =>
  app.inject({
    method: "POST",
    url: "/applications/match",
    headers: token ? bearer(token) : {},
    payload: payload as object,
  });

const GH = "https://boards.greenhouse.io/acme/jobs/123";

describe("POST /applications/match", () => {
  it("rejects a missing, malformed or tampered token", async () => {
    expect((await match(null, { url: GH })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "POST", url: "/applications/match", headers: bearer("not-a-token"), payload: { url: GH } }))
        .statusCode,
    ).toBe(401);
    const tampered = tokenA.slice(0, -4) + (tokenA.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect((await match(tampered, { url: GH })).statusCode).toBe(401);
  });

  it("finds the caller's job by its cleaned link", async () => {
    const saved = await create(tokenA, { company: "Acme", roleTitle: "Backend engineer", jobUrl: `${GH}/` });
    const res = await match(tokenA, { url: `${GH}?gh_src=x&utm_source=linkedin#app` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      match: { kind: "link", application: { id: saved.id, company: "Acme", currentStatus: "saved" } },
    });
    expect(res.json().match.application).not.toHaveProperty("userId");
  });

  it("returns null when nothing matches", async () => {
    await create(tokenA, { company: "Acme", roleTitle: "Backend engineer", jobUrl: GH });
    const res = await match(tokenA, { url: "https://boards.greenhouse.io/acme/jobs/999", company: "Other", roleTitle: "Designer" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ match: null });
  });

  it("suggests a close job saved by hand, with its saved link", async () => {
    const saved = await create(tokenA, {
      company: "Acme",
      roleTitle: "Senior Software Engineer",
      jobUrl: "https://acme.com/careers/77",
    });
    const res = await match(tokenA, { url: GH, company: "Acme, Inc.", roleTitle: "Sr. Software Engineer (Remote)" });
    expect(res.json()).toMatchObject({
      match: { kind: "similar", application: { id: saved.id, jobUrl: "https://acme.com/careers/77" } },
    });
  });

  it("never returns another user's job, by link or by a close title", async () => {
    await create(tokenB, { company: "Acme", roleTitle: "Senior Software Engineer", jobUrl: GH });
    expect((await match(tokenA, { url: GH })).json()).toEqual({ match: null });
    expect(
      (await match(tokenA, { url: "https://x.com/1", company: "Acme", roleTitle: "Senior Software Engineer" })).json(),
    ).toEqual({ match: null });
    // And B still sees it.
    expect((await match(tokenB, { url: GH })).json().match.kind).toBe("link");
  });

  it("with the same link saved twice, returns the newest", async () => {
    await create(tokenA, { company: "Acme", roleTitle: "First", jobUrl: GH });
    const newer = await create(tokenA, { company: "Acme", roleTitle: "Second", jobUrl: `${GH}?utm_source=x` });
    expect((await match(tokenA, { url: GH })).json().match.application.id).toBe(newer.id);
  });

  it.each([
    ["a user id", { url: GH, userId: "00000000-0000-0000-0000-000000000000" }],
    ["no url", { company: "Acme" }],
    ["a javascript: link", { url: "javascript:alert(1)" }],
    ["a long company", { url: GH, company: "a".repeat(201) }],
  ])("rejects %s with 400", async (_label, payload) => {
    const res = await match(tokenA, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_input");
  });

  it("logs no link, company or title", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    const res = await logged.inject({
      method: "POST",
      url: "/applications/match",
      headers: bearer(tokenA),
      payload: { url: "https://secret-host.example/jobs/42", company: "Secretco", roleTitle: "Hidden title" },
    });
    await logged.close();
    expect(res.statusCode).toBe(200);
    const text = lines.join("");
    expect(text).toContain('"route":"/applications/match"');
    expect(text).not.toMatch(/secret-host|Secretco|Hidden title/);
  });
});

describe("via", () => {
  const eventsOf = (id: string) => db.select().from(statusEvents).where(eq(statusEvents.applicationId, id));

  it("records extension on the first event when the extension creates a job", async () => {
    const saved = await create(tokenA, { company: "Acme", roleTitle: "SWE", jobUrl: GH, via: "extension" });
    expect((await eventsOf(saved.id)).map((e) => e.via)).toEqual(["extension"]);
    const [row] = await db.select().from(applications).where(eq(applications.id, saved.id));
    expect(row?.userId).toBe(userA);
    expect(row?.source).toBeNull();
  });

  it("records extension on a status change from the extension, manual by default", async () => {
    const saved = await create(tokenA, { company: "Acme", roleTitle: "SWE" });
    const move = (payload: object) =>
      app.inject({ method: "PATCH", url: `/applications/${saved.id}/status`, headers: bearer(tokenA), payload });
    expect((await move({ status: "applied", via: "extension" })).statusCode).toBe(200);
    expect((await move({ status: "screen" })).statusCode).toBe(200);
    const vias = (await eventsOf(saved.id)).sort((a, b) => +a.createdAt - +b.createdAt).map((e) => e.via);
    expect(vias).toEqual(["manual", "extension", "manual"]);
  });

  it("refuses email from a client", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/applications",
      headers: bearer(tokenA),
      payload: { company: "Acme", roleTitle: "SWE", via: "email" },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("the extension's other calls stay owner-only", () => {
  it("another user cannot change a job's status or attach a link to it", async () => {
    const theirs = await create(tokenB, { company: "Acme", roleTitle: "SWE" });
    const status = await app.inject({
      method: "PATCH",
      url: `/applications/${theirs.id}/status`,
      headers: bearer(tokenA),
      payload: { status: "applied", via: "extension" },
    });
    expect(status.statusCode).toBe(404);
    const link = await app.inject({
      method: "PATCH",
      url: `/applications/${theirs.id}`,
      headers: bearer(tokenA),
      payload: { jobUrl: GH },
    });
    expect(link.statusCode).toBe(404);

    const [row] = await db.select().from(applications).where(eq(applications.id, theirs.id));
    expect(row).toMatchObject({ currentStatus: "saved", jobUrl: null, userId: userB });
    expect(await eventsOfCount(theirs.id)).toBe(1);
  });
});

const eventsOfCount = async (id: string) =>
  (await db.select().from(statusEvents).where(eq(statusEvents.applicationId, id))).length;
