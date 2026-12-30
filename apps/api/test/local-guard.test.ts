// The hard guard: tests, checks and wipes run only against the local stack.
import { describe, expect, it } from "vitest";
import { assertLocalTarget, localTargetProblem } from "../scripts/local-guard";

const LOCAL_URL = "http://127.0.0.1:54321";
const LOCAL_DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const HOSTED_URL = "https://abcdefghijklmnopqrst.supabase.co";
const HOSTED_POOLER = "postgresql://postgres.abcdefghijklmnopqrst:secret@aws-0-us-east-1.pooler.supabase.com:5432/postgres";
const HOSTED_DIRECT = "postgresql://postgres:secret@db.abcdefghijklmnopqrst.supabase.co:5432/postgres";

describe("the local guard", () => {
  it("allows the local stack, by 127.0.0.1, localhost or ::1", () => {
    expect(localTargetProblem({ SUPABASE_URL: LOCAL_URL, DATABASE_URL: LOCAL_DB })).toBeNull();
    expect(localTargetProblem({ SUPABASE_URL: "http://localhost:54321", DATABASE_URL: "postgresql://postgres:postgres@localhost:54322/postgres" })).toBeNull();
    expect(localTargetProblem({ SUPABASE_URL: "http://[::1]:54321", DATABASE_URL: "postgresql://postgres:postgres@[::1]:54322/postgres" })).toBeNull();
    expect(() => assertLocalTarget({ SUPABASE_URL: LOCAL_URL, DATABASE_URL: LOCAL_DB }, "tests")).not.toThrow();
  });

  it("refuses a hosted project, by its URL, pooler or direct database host", () => {
    expect(() => assertLocalTarget({ SUPABASE_URL: HOSTED_URL, DATABASE_URL: HOSTED_POOLER }, "the API tests")).toThrow(
      /Refusing to run the API tests.*SUPABASE_URL points at a hosted Supabase project.*DATABASE_URL points at a hosted Supabase project/,
    );
    expect(localTargetProblem({ SUPABASE_URL: HOSTED_URL, DATABASE_URL: HOSTED_DIRECT })).toMatch(/hosted/);
  });

  it("refuses mixed values: one local, one hosted, either way round", () => {
    expect(localTargetProblem({ SUPABASE_URL: LOCAL_URL, DATABASE_URL: HOSTED_POOLER })).toBe(
      "DATABASE_URL points at a hosted Supabase project (aws-0-us-east-1.pooler.supabase.com).",
    );
    expect(localTargetProblem({ SUPABASE_URL: HOSTED_URL, DATABASE_URL: LOCAL_DB })).toBe(
      "SUPABASE_URL points at a hosted Supabase project (abcdefghijklmnopqrst.supabase.co).",
    );
  });

  it("refuses any other host, even one that would resolve here, and missing or broken values", () => {
    expect(localTargetProblem({ SUPABASE_URL: "http://dogear.test:54321", DATABASE_URL: LOCAL_DB })).toMatch(/dogear\.test, not this machine/);
    expect(localTargetProblem({ SUPABASE_URL: "http://127.0.0.1.nip.io:54321", DATABASE_URL: LOCAL_DB })).toMatch(/not this machine/);
    expect(localTargetProblem({ SUPABASE_URL: LOCAL_URL, DATABASE_URL: "postgresql://postgres@10.0.0.5:5432/postgres" })).toMatch(/10\.0\.0\.5/);
    expect(localTargetProblem({ SUPABASE_URL: LOCAL_URL })).toBe("DATABASE_URL is not set.");
    expect(localTargetProblem({ SUPABASE_URL: "not a url", DATABASE_URL: LOCAL_DB })).toBe("SUPABASE_URL is not a valid URL.");
  });

  it("never repeats a password or key in its message", () => {
    const message = localTargetProblem({ SUPABASE_URL: HOSTED_URL, DATABASE_URL: HOSTED_POOLER }) ?? "";
    expect(message).not.toContain("secret");
  });
});
