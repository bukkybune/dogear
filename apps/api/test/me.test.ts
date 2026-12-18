import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SignJWT, decodeJwt, generateKeyPair } from "jose";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { db, sql } from "../src/db/client";
import { profiles } from "../src/db/schema";
import { claimsSchema } from "../src/auth/verify-token";
import { bearer, signInTestUser } from "./helpers";

const app = buildApp();
let token: string;

beforeAll(async () => {
  ({ accessToken: token } = await signInTestUser(2));
});

afterAll(async () => {
  await app.close();
  await sql.end();
});

const unauthorizedBody = { error: { code: "unauthorized", message: "Sign in to continue." } };

describe("GET /health", () => {
  it("is public", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
  });
});

describe("GET /me: rejects bad tokens with one generic 401", () => {
  it("no Authorization header", async () => {
    const res = await app.inject({ method: "GET", url: "/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(unauthorizedBody);
  });

  it("not a Bearer header", async () => {
    const res = await app.inject({ method: "GET", url: "/me", headers: { authorization: token } });
    expect(res.statusCode).toBe(401);
  });

  it("garbage token", async () => {
    const res = await app.inject({ method: "GET", url: "/me", headers: bearer("not.a.jwt") });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(unauthorizedBody);
  });

  it("real token with a tampered payload (signature no longer matches)", async () => {
    const [header, , signature] = token.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ ...decodeJwt(token), sub: "00000000-0000-4000-8000-000000000000" }),
    ).toString("base64url");
    const res = await app.inject({
      method: "GET",
      url: "/me",
      headers: bearer(`${header}.${forgedPayload}.${signature}`),
    });
    expect(res.statusCode).toBe(401);
  });

  it("well-formed token signed by someone else's key", async () => {
    const real = decodeJwt(token);
    const { privateKey } = await generateKeyPair("ES256");
    const forged = await new SignJWT({ ...real })
      .setProtectedHeader({ alg: "ES256", kid: "attacker" })
      .sign(privateKey);
    const res = await app.inject({ method: "GET", url: "/me", headers: bearer(forged) });
    expect(res.statusCode).toBe(401);
  });
});

describe("token claims", () => {
  it("require sub to be a UUID", () => {
    expect(claimsSchema.safeParse({ sub: "not-a-uuid" }).success).toBe(false);
    expect(claimsSchema.safeParse({ sub: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b" }).success).toBe(true);
  });
});

describe("GET /me with a real token", () => {
  it("returns the user from the token and ensures their profile exists", async () => {
    const res = await app.inject({ method: "GET", url: "/me", headers: bearer(token) });
    expect(res.statusCode).toBe(200);

    const body = res.json();
    const sub = decodeJwt(token).sub;
    expect(body.id).toBe(sub);
    expect(body.profile).toMatchObject({ targetRoles: [], authorizationEnabled: true });

    const rows = await db.select().from(profiles).where(eq(profiles.id, body.id));
    expect(rows).toHaveLength(1);
  });

  it("is safe to call repeatedly (profile insert is idempotent)", async () => {
    const [a, b] = await Promise.all([
      app.inject({ method: "GET", url: "/me", headers: bearer(token) }),
      app.inject({ method: "GET", url: "/me", headers: bearer(token) }),
    ]);
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
  });
});
