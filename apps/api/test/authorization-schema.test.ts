// Migration 0004: the database itself enforces the authorization tables'
// rules, whatever writes to it. Every write here runs inside a transaction
// that is rolled back, as test user 2, so nothing is ever saved.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TransactionSql } from "postgres";
import { buildApp } from "../src/app";
import { sql } from "../src/db/client";
import { signInTwoUsers } from "./helpers";

let userA: string;
beforeAll(async () => {
  const app = buildApp();
  ({ userA } = await signInTwoUsers(app)); // creates the profile if needed
  await app.close();
});
afterAll(async () => {
  await sql.end();
});

class Rollback extends Error {}
async function rolledBack(fn: (tx: TransactionSql) => Promise<void>) {
  await sql
    .begin(async (tx) => {
      await fn(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

// Run one statement in a savepoint and return how it failed (or "ok").
async function attempt(tx: TransactionSql, run: (sp: TransactionSql) => Promise<unknown>) {
  try {
    await tx.savepoint(run);
    return "ok";
  } catch (error) {
    const e = error as { code?: string; constraint_name?: string };
    return `${e.code} ${e.constraint_name ?? ""}`.trim();
  }
}

const insertPeriod = (tx: TransactionSql, overrides: Record<string, unknown> = {}) =>
  tx`insert into authorization_periods ${tx({
    user_id: userA,
    type: "opt",
    start_date: "2026-10-01",
    end_date: "2027-09-30",
    ...overrides,
  })} returning id`.then((rows) => rows[0]!.id as string);

const job = (periodId: string, overrides: Record<string, unknown> = {}) => ({
  authorization_period_id: periodId,
  employer: "Globex",
  start_date: "2026-11-17",
  hours_per_week: 40,
  paid: true,
  related_to_field: true,
  ...overrides,
});

describe("row level security", () => {
  it("is enabled, not forced, with no policies, on every public table", async () => {
    const tables = await sql<{ name: string; rls: boolean; forced: boolean }[]>`
      select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname`;
    expect(tables.map((t) => t.name)).toEqual(
      expect.arrayContaining(["authorization_periods", "employment_records"]),
    );
    for (const t of tables) expect({ table: t.name, rls: t.rls, forced: t.forced }).toEqual({ table: t.name, rls: true, forced: false });

    const policies = await sql`select tablename from pg_policies where schemaname = 'public'`;
    expect(policies).toHaveLength(0);
  });

  it("the Supabase Data API returns no rows with the publishable key", async () => {
    const base = process.env.SUPABASE_URL!.replace(/\/$/, "");
    for (const table of ["authorization_periods", "employment_records"]) {
      const res = await fetch(`${base}/rest/v1/${table}?select=*`, {
        headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY! },
      });
      const body: unknown = await res.json().catch(() => null);
      // Either refused outright, or allowed and empty: never a row.
      expect(res.ok ? body : []).toEqual([]);
    }
  });
});

describe("authorization_periods constraints", () => {
  it("accepts a valid period, and an open end date", async () => {
    await rolledBack(async (tx) => {
      expect(await attempt(tx, (sp) => insertPeriod(sp))).toBe("ok");
      expect(await attempt(tx, (sp) => insertPeriod(sp, { end_date: null }))).toBe("ok");
      expect(await attempt(tx, (sp) => insertPeriod(sp, { end_date: "2026-10-01" }))).toBe("ok"); // one day
    });
  });

  it("rejects an end before the start, a long note, an unknown type, and an unknown user", async () => {
    await rolledBack(async (tx) => {
      expect(await attempt(tx, (sp) => insertPeriod(sp, { end_date: "2026-09-30" }))).toBe(
        "23514 authorization_periods_dates_ordered",
      );
      expect(await attempt(tx, (sp) => insertPeriod(sp, { note: "x".repeat(2001) }))).toBe(
        "23514 authorization_periods_note_length",
      );
      expect(await attempt(tx, (sp) => insertPeriod(sp, { note: "x".repeat(2000) }))).toBe("ok");
      expect(await attempt(tx, (sp) => insertPeriod(sp, { type: "h1b" }))).toBe("22P02"); // not in the enum
      expect(await attempt(tx, (sp) => insertPeriod(sp, { user_id: crypto.randomUUID() }))).toBe(
        "23503 authorization_periods_user_id_profiles_id_fk",
      );
    });
  });
});

describe("employment_records constraints", () => {
  it("rejects bad dates, hours, employer and title lengths, and a missing period", async () => {
    await rolledBack(async (tx) => {
      const periodId = await insertPeriod(tx);
      const insertJob = (overrides: Record<string, unknown>) => (sp: TransactionSql) =>
        sp`insert into employment_records ${sp(job(periodId, overrides))}`;

      expect(await attempt(tx, insertJob({}))).toBe("ok");
      expect(await attempt(tx, insertJob({ end_date: null }))).toBe("ok"); // still works here
      expect(await attempt(tx, insertJob({ end_date: "2026-11-16" }))).toBe("23514 employment_records_dates_ordered");
      expect(await attempt(tx, insertJob({ hours_per_week: 0 }))).toBe("23514 employment_records_hours_range");
      expect(await attempt(tx, insertJob({ hours_per_week: 169 }))).toBe("23514 employment_records_hours_range");
      expect(await attempt(tx, insertJob({ hours_per_week: 1 }))).toBe("ok");
      expect(await attempt(tx, insertJob({ hours_per_week: 168 }))).toBe("ok");
      expect(await attempt(tx, insertJob({ employer: "" }))).toBe("23514 employment_records_employer_length");
      expect(await attempt(tx, insertJob({ employer: "x".repeat(201) }))).toBe("23514 employment_records_employer_length");
      expect(await attempt(tx, insertJob({ job_title: "x".repeat(201) }))).toBe("23514 employment_records_job_title_length");
      expect(await attempt(tx, insertJob({ paid: null }))).toBe("23502"); // paid is required
      expect(await attempt(tx, insertJob({ related_to_field: null }))).toBe("23502");
      expect(
        await attempt(tx, (sp) => sp`insert into employment_records ${sp(job(crypto.randomUUID()))}`),
      ).toBe("23503 employment_records_period_fk");
    });
  });

  it("deleting a period deletes its jobs", async () => {
    await rolledBack(async (tx) => {
      const periodId = await insertPeriod(tx);
      await tx`insert into employment_records ${tx([job(periodId), job(periodId, { employer: "Initech" })])}`;
      await tx`delete from authorization_periods where id = ${periodId}`;
      const rows = await tx<{ count: number }[]>`select count(*)::int as count from employment_records where authorization_period_id = ${periodId}`;
      expect(rows[0]!.count).toBe(0);
    });
  });
});

describe("authorization_setup constraints", () => {
  it("is either answered or skipped, one row per user, and only for a real profile", async () => {
    await rolledBack(async (tx) => {
      const insert = (values: Record<string, unknown>) => (sp: TransactionSql) =>
        sp`insert into authorization_setup ${sp({ user_id: userA, ...values })}`;
      expect(await attempt(tx, insert({}))).toBe("23514 authorization_setup_answered_or_skipped");
      expect(await attempt(tx, insert({ situation: "graduated_not_applied", program_end_date: "2026-12-18" }))).toBe("ok");
      expect(await attempt(tx, insert({ situation: "not_sure" }))).toBe("23505 authorization_setup_pkey");
      expect(await attempt(tx, insert({ situation: "h1b" }))).toBe("22P02");
      expect(
        await attempt(tx, (sp) => sp`insert into authorization_setup ${sp({ user_id: crypto.randomUUID(), situation: "not_sure" })}`),
      ).toBe("23503 authorization_setup_user_id_profiles_id_fk");
    });
  });
});

describe("prior_unemployment_days constraints (migration 0006)", () => {
  it("only on STEM periods, from 0 to 90", async () => {
    await rolledBack(async (tx) => {
      expect(await attempt(tx, (sp) => insertPeriod(sp, { type: "stem_opt", prior_unemployment_days: 43 }))).toBe("ok");
      expect(await attempt(tx, (sp) => insertPeriod(sp, { type: "stem_opt", prior_unemployment_days: 0 }))).toBe("ok");
      expect(await attempt(tx, (sp) => insertPeriod(sp, { type: "stem_opt", prior_unemployment_days: 90 }))).toBe("ok");
      expect(await attempt(tx, (sp) => insertPeriod(sp, { type: "stem_opt", prior_unemployment_days: 91 }))).toBe(
        "23514 authorization_periods_prior_days_range",
      );
      expect(await attempt(tx, (sp) => insertPeriod(sp, { type: "stem_opt", prior_unemployment_days: -1 }))).toBe(
        "23514 authorization_periods_prior_days_range",
      );
      expect(await attempt(tx, (sp) => insertPeriod(sp, { type: "opt", prior_unemployment_days: 10 }))).toBe(
        "23514 authorization_periods_prior_days_only_stem",
      );
    });
  });
});

describe("rolled back for real", () => {
  it("left no authorization rows for test user 2 behind", async () => {
    const rows = await sql<{ count: number }[]>`select count(*)::int as count from authorization_periods where user_id = ${userA}`;
    expect(rows[0]!.count).toBe(0);
  });
});
