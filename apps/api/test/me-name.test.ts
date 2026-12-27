// "Your name" (PATCH /me name): Outreach templates sign off with it. Test user 2 only.
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { profiles } from "../src/db/schema";
import { loggerOptions } from "../src/logger";
import { bearer, signInTestUser } from "./helpers";

const app = buildApp();
let token: string;
let userId: string;
let before: { name: string | null; authorizationEnabled: boolean };

beforeAll(async () => {
  ({ accessToken: token } = await signInTestUser(2));
  const me = (await app.inject({ method: "GET", url: "/me", headers: bearer(token) })).json();
  userId = me.id;
  before = { name: me.profile.name, authorizationEnabled: me.profile.authorizationEnabled };
});
afterAll(async () => {
  // Put test user 2 back as it was.
  await db.update(profiles).set(before).where(eq(profiles.id, userId));
  await app.close();
  await sql.end();
});

const patch = (payload: object) => app.inject({ method: "PATCH", url: "/me", headers: bearer(token), payload });

describe("PATCH /me name", () => {
  it("saves a trimmed name and returns it; the Authorization switch is untouched", async () => {
    const res = await patch({ name: "  Sam Rivera " });
    expect(res.statusCode).toBe(200);
    expect(res.json().profile).toMatchObject({ name: "Sam Rivera", authorizationEnabled: before.authorizationEnabled });
    expect((await app.inject({ method: "GET", url: "/me", headers: bearer(token) })).json().profile.name).toBe("Sam Rivera");
  });

  it("null clears it; the switch alone still works and leaves the name", async () => {
    await patch({ name: "Sam" });
    expect((await patch({ authorizationEnabled: before.authorizationEnabled })).json().profile.name).toBe("Sam");
    expect((await patch({ name: null })).json().profile.name).toBeNull();
  });

  it("refuses a blank or too long name, an empty body and extra fields", async () => {
    expect((await patch({ name: "   " })).statusCode).toBe(400);
    expect((await patch({ name: "x".repeat(81) })).statusCode).toBe(400);
    expect((await patch({})).statusCode).toBe(400);
    expect((await patch({ name: "B", userId: "someone-else" })).statusCode).toBe(400);
  });

  it("never logs the name", async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(chunk.toString()), done()) });
    const logged = buildApp({ logger: { ...loggerOptions, stream } });
    await logged.inject({ method: "PATCH", url: "/me", headers: bearer(token), payload: { name: "Zanzibar Uniquename" } });
    await logged.inject({ method: "PATCH", url: "/me", headers: bearer(token), payload: { name: "Zanzibar Uniquename".repeat(10) } });
    await logged.close();
    expect(lines.join("")).toContain("/me");
    expect(lines.join("")).not.toContain("Zanzibar");
  });
});
