// Fix round 1 (Find people): a job's company LinkedIn page (create, edit,
// clear; normalized; refused otherwise) and "School" on the profile (PATCH
// /me school). Test users 2 and 3; cleanup deletes only this file's jobs and
// puts test user 2's school back.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { profiles } from "../src/db/schema";
import { bearer, signInTwoUsers } from "./helpers";

const app = buildApp();
let users: Awaited<ReturnType<typeof signInTwoUsers>>;
let schoolBefore: string | null = null;
const created: { id: string; token: string }[] = [];

async function createJob(token: string, body: object = {}) {
  const res = await app.inject({ method: "POST", url: "/applications", headers: bearer(token), payload: { company: "Find People Co", roleTitle: "Analyst", ...body } });
  if (res.statusCode === 201) created.push({ id: res.json().id, token });
  return res;
}

beforeAll(async () => {
  users = await signInTwoUsers(app);
  schoolBefore = (await app.inject({ method: "GET", url: "/me", headers: bearer(users.tokenA) })).json().profile.school ?? null;
});
afterAll(async () => {
  for (const { id, token } of created) await app.inject({ method: "DELETE", url: `/applications/${id}`, headers: bearer(token) });
  await db.update(profiles).set({ school: schoolBefore }).where(eq(profiles.id, users.userA));
  await app.close();
  await sql.end();
});

describe("linkedinCompanyUrl on a job", () => {
  it("is null by default and part of the Application shape", async () => {
    const res = await createJob(users.tokenA);
    expect(res.statusCode).toBe(201);
    expect(res.json().linkedinCompanyUrl).toBeNull();
  });

  it("is stored normalized on create, changed and cleared on edit", async () => {
    const res = await createJob(users.tokenA, { linkedinCompanyUrl: "https://linkedin.com/company/find-people-co/jobs/?x=1" });
    expect(res.statusCode).toBe(201);
    expect(res.json().linkedinCompanyUrl).toBe("https://www.linkedin.com/company/find-people-co/");
    const id = res.json().id;
    const edit = await app.inject({ method: "PATCH", url: `/applications/${id}`, headers: bearer(users.tokenA), payload: { linkedinCompanyUrl: "https://uk.linkedin.com/company/other-co" } });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().linkedinCompanyUrl).toBe("https://www.linkedin.com/company/other-co/");
    const cleared = await app.inject({ method: "PATCH", url: `/applications/${id}`, headers: bearer(users.tokenA), payload: { linkedinCompanyUrl: null } });
    expect(cleared.json().linkedinCompanyUrl).toBeNull();
    const read = await app.inject({ method: "GET", url: `/applications/${id}`, headers: bearer(users.tokenA) });
    expect(read.json().linkedinCompanyUrl).toBeNull();
  });

  it("refuses anything but a linkedin.com/company/... address (400 on the field)", async () => {
    for (const bad of ["https://www.linkedin.com/in/someone/", "https://evil.com/company/acme", "javascript:alert(1)"]) {
      const res = await createJob(users.tokenA, { linkedinCompanyUrl: bad });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.fields[0].path).toBe("linkedinCompanyUrl");
    }
  });

  it("another user cannot change it (404)", async () => {
    const id = (await createJob(users.tokenA)).json().id;
    const res = await app.inject({ method: "PATCH", url: `/applications/${id}`, headers: bearer(users.tokenB), payload: { linkedinCompanyUrl: "https://www.linkedin.com/company/x/" } });
    expect(res.statusCode).toBe(404);
  });
});

describe("PATCH /me school", () => {
  const patch = (payload: object) => app.inject({ method: "PATCH", url: "/me", headers: bearer(users.tokenA), payload });

  it("saves a trimmed school, returns it in GET /me; null clears it", async () => {
    const res = await patch({ school: "  State University  " });
    expect(res.statusCode).toBe(200);
    expect(res.json().profile.school).toBe("State University");
    expect((await app.inject({ method: "GET", url: "/me", headers: bearer(users.tokenA) })).json().profile.school).toBe("State University");
    expect((await patch({ school: null })).json().profile.school).toBeNull();
  });

  it("refuses more than 100 characters and extra fields", async () => {
    expect((await patch({ school: "S".repeat(101) })).statusCode).toBe(400);
    expect((await patch({ school: "State", userId: users.userB })).statusCode).toBe(400);
  });

  it("only the caller's profile changes", async () => {
    const other = (await app.inject({ method: "GET", url: "/me", headers: bearer(users.tokenB) })).json().profile.school ?? null;
    await patch({ school: "Only A" });
    expect((await app.inject({ method: "GET", url: "/me", headers: bearer(users.tokenB) })).json().profile.school ?? null).toBe(other);
  });
});
