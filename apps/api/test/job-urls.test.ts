// Fix round 1: extra addresses for a job (an apply form on another address or
// site), so the extension recognizes it next time; and GET /applications'
// status filter for the extension's "Is this one of your saved jobs?" list.
// Cleanup deletes only the jobs this file created.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { sql } from "../src/db/client";
import { bearer, signInTwoUsers } from "./helpers";

const app = buildApp();
let users: Awaited<ReturnType<typeof signInTwoUsers>>;
const created: { id: string; token: string }[] = [];

async function createJob(token: string, body: object = {}) {
  const res = await app.inject({ method: "POST", url: "/applications", headers: bearer(token), payload: { company: "Urls Check Co", roleTitle: "Analyst", ...body } });
  expect(res.statusCode).toBe(201);
  created.push({ id: res.json().id, token });
  return res.json().id as string;
}
const addUrl = (token: string, id: string, payload: unknown) =>
  app.inject({ method: "POST", url: `/applications/${id}/urls`, headers: bearer(token), payload: payload as object });
const match = (token: string, url: string) =>
  app.inject({ method: "POST", url: "/applications/match", headers: bearer(token), payload: { url } });

beforeAll(async () => {
  users = await signInTwoUsers(app);
});
afterAll(async () => {
  for (const { id, token } of created) await app.inject({ method: "DELETE", url: `/applications/${id}`, headers: bearer(token) });
  await app.close();
  await sql.end();
});

describe("POST /applications/:id/urls", () => {
  it("needs a valid token", async () => {
    const id = await createJob(users.tokenA);
    expect((await app.inject({ method: "POST", url: `/applications/${id}/urls`, payload: { url: "https://a.com" } })).statusCode).toBe(401);
  });

  it("adds a tidied address and returns the job's extra addresses; the page is then recognized", async () => {
    const id = await createJob(users.tokenA, { jobUrl: "https://www.linkedin.com/jobs/view/987654/" });
    const page = "https://urlscheck.wd1.myworkdayjobs.com/en-US/careers/job/Analyst_R7/apply?utm_source=linkedin#top";
    const before = (await match(users.tokenA, page)).json();
    expect(before.match).toBeNull();

    const res = await addUrl(users.tokenA, id, { url: page });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ urls: ["https://urlscheck.wd1.myworkdayjobs.com/en-US/careers/job/Analyst_R7/apply"] });

    const after = (await match(users.tokenA, page)).json();
    expect(after.match.kind).toBe("link");
    expect(after.match.application.id).toBe(id);
  });

  it("does not add the same page twice (compared by canonical key), or the job's own link", async () => {
    const id = await createJob(users.tokenA, { jobUrl: "https://acme-urls.com/jobs/1" });
    await addUrl(users.tokenA, id, { url: "https://acme-urls.com/apply/1?step=2" });
    const again = await addUrl(users.tokenA, id, { url: "https://www.acme-urls.com/apply/1/?step=2&utm_campaign=x#f" });
    expect(again.json().urls).toHaveLength(1);
    const own = await addUrl(users.tokenA, id, { url: "https://acme-urls.com/jobs/1/" });
    expect(own.json().urls).toHaveLength(1);
  });

  it("caps at 10 extra addresses: the 11th is 409 too_many_urls", async () => {
    const id = await createJob(users.tokenA);
    for (let i = 0; i < 10; i++) expect((await addUrl(users.tokenA, id, { url: `https://cap-urls.com/apply/${i}` })).statusCode).toBe(200);
    const res = await addUrl(users.tokenA, id, { url: "https://cap-urls.com/apply/10" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("too_many_urls");
  });

  it("refuses non-http(s) addresses, unknown fields and a userId (strict)", async () => {
    const id = await createJob(users.tokenA);
    for (const payload of [{ url: "javascript:alert(1)" }, { url: "ftp://x.com/a" }, { url: "https://x.com", userId: users.userB }, {}]) {
      const res = await addUrl(users.tokenA, id, payload);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
  });

  it("another user's job, an unknown id or a malformed id is 404", async () => {
    const id = await createJob(users.tokenA);
    expect((await addUrl(users.tokenB, id, { url: "https://x.com/a" })).statusCode).toBe(404);
    expect((await addUrl(users.tokenA, "00000000-0000-4000-8000-000000000000", { url: "https://x.com/a" })).statusCode).toBe(404);
    expect((await addUrl(users.tokenA, "nope", { url: "https://x.com/a" })).statusCode).toBe(404);
    // Another user's page match never finds the first user's job.
    await addUrl(users.tokenA, id, { url: "https://only-a-urls.com/apply" });
    expect((await match(users.tokenB, "https://only-a-urls.com/apply")).json().match).toBeNull();
  });

  it("the extra addresses are not part of the Application shape", async () => {
    const id = await createJob(users.tokenA);
    await addUrl(users.tokenA, id, { url: "https://shape-urls.com/apply" });
    const res = await app.inject({ method: "GET", url: `/applications/${id}`, headers: bearer(users.tokenA) });
    expect(Object.keys(res.json())).not.toContain("extraUrls");
  });
});

describe("GET /applications?status=", () => {
  it("lists only the caller's jobs at that status", async () => {
    const saved = await createJob(users.tokenA, { status: "saved" });
    const applied = await createJob(users.tokenA, { status: "applied" });
    const res = await app.inject({ method: "GET", url: "/applications?status=saved&limit=500", headers: bearer(users.tokenA) });
    expect(res.statusCode).toBe(200);
    const ids = res.json().applications.map((a: { id: string }) => a.id);
    expect(ids).toContain(saved);
    expect(ids).not.toContain(applied);
    expect(res.json().applications.every((a: { currentStatus: string }) => a.currentStatus === "saved")).toBe(true);
  });

  it("an unknown status is 400", async () => {
    const res = await app.inject({ method: "GET", url: "/applications?status=nope", headers: bearer(users.tokenA) });
    expect(res.statusCode).toBe(400);
  });
});
