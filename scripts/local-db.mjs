#!/usr/bin/env node
// The local Supabase stack for development and tests (Postgres, Auth, the
// gateway and the email catcher; see supabase/config.jsonc for what is off).
//
//   node scripts/local-db.mjs start    start, write local env files, migrate, check RLS, seed test users
//   node scripts/local-db.mjs stop     stop the containers (data is kept)
//   node scripts/local-db.mjs reset    wipe the local database, then migrate and seed again
//   node scripts/local-db.mjs status   which containers run, and the local URLs
//   node scripts/local-db.mjs memory   memory and CPU use of the local containers
//
// Never prints a key or password. Everything that writes to a database goes
// through the local guard first (apps/api/scripts/local-guard.ts).
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertLocalTarget } from "../apps/api/scripts/local-guard.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SUPABASE = join(ROOT, "node_modules", ".bin", "supabase");
const SIGNING_KEYS = join(ROOT, "supabase", "signing_keys.json");
const ENV = {
  api: join(ROOT, "apps/api/.env.localdev"),
  apiTest: join(ROOT, "apps/api/.env.test.localdev"),
  web: join(ROOT, "apps/web/.env.localdev"),
  extension: join(ROOT, "apps/extension/.env.localdev"),
};

// Docker Desktop on a Mac may not link /var/run/docker.sock or put `docker`
// on PATH; point the CLI at its own socket and binaries when that is so.
const childEnv = { ...process.env };
const desktopSocket = join(homedir(), ".docker", "run", "docker.sock");
if (!childEnv.DOCKER_HOST && !existsSync("/var/run/docker.sock") && existsSync(desktopSocket)) {
  childEnv.DOCKER_HOST = `unix://${desktopSocket}`;
}
const desktopBin = "/Applications/Docker.app/Contents/Resources/bin";
if (existsSync(desktopBin)) childEnv.PATH = `${childEnv.PATH ?? ""}:${desktopBin}`;

function run(cmd, args, { quiet = false, cwd = ROOT, env = childEnv } = {}) {
  const result = spawnSync(cmd, args, { cwd, env, stdio: quiet ? ["ignore", "pipe", "pipe"] : ["ignore", "ignore", "inherit"] });
  if (result.status !== 0) {
    const err = quiet ? redact(result.stderr?.toString() ?? "") : "";
    throw new Error(`${cmd} ${args.join(" ")} failed (exit ${result.status}).${err ? `\n${err}` : ""}`);
  }
  return result.stdout?.toString() ?? "";
}

// Long base64-looking runs are keys or tokens: never echo them.
const redact = (text) => text.replace(/[A-Za-z0-9_\-.]{32,}/g, "<redacted>");

function status() {
  const raw = run(SUPABASE, ["status", "-o", "json"], { quiet: true });
  return JSON.parse(raw.slice(raw.indexOf("{")));
}

function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function ensureSigningKey() {
  if (existsSync(SIGNING_KEYS)) return;
  // With signing_keys_path in the config, the CLI writes the file itself;
  // otherwise it prints one key, which is wrapped in a list here.
  const out = run(SUPABASE, ["gen", "signing-key", "--algorithm", "ES256"], { quiet: true }).trim();
  if (!existsSync(SIGNING_KEYS)) writeFileSync(SIGNING_KEYS, `${JSON.stringify([JSON.parse(out)], null, 2)}\n`, { mode: 0o600 });
  console.log("Created supabase/signing_keys.json (ES256, git-ignored).");
}

const header = (what) =>
  `# Local Supabase stack (pnpm db:start). Written by scripts/local-db.mjs: ${what}\n# Git-ignored. Never put a hosted value here.\n`;

function writeEnvFiles(s) {
  const supabaseUrl = s.API_URL;
  const databaseUrl = s.DB_URL;
  const publishable = s.PUBLISHABLE_KEY ?? s.ANON_KEY;
  const secret = s.SECRET_KEY ?? s.SERVICE_ROLE_KEY;
  assertLocalTarget({ SUPABASE_URL: supabaseUrl, DATABASE_URL: databaseUrl }, "the env file setup");

  // Keep what a person set by hand (EXA_API_KEY, say); refresh the stack's own values.
  const api = readEnvFile(ENV.api);
  const apiValues = {
    PORT: api.PORT ?? "3000",
    HOST: "127.0.0.1",
    SUPABASE_URL: supabaseUrl,
    SUPABASE_PUBLISHABLE_KEY: publishable,
    DATABASE_URL: databaseUrl,
    // The local stack's own secret key: Delete my account works locally.
    SUPABASE_SERVICE_ROLE_KEY: secret,
    // Suggest people uses the fake provider locally unless EXA_API_KEY is set by hand.
    PEOPLE_PROVIDER: api.PEOPLE_PROVIDER ?? "fake",
    EXA_API_KEY: api.EXA_API_KEY ?? "",
    PEOPLE_LOOKUP_LIMIT: api.PEOPLE_LOOKUP_LIMIT ?? "10",
    PEOPLE_LOOKUP_PERIOD_DAYS: api.PEOPLE_LOOKUP_PERIOD_DAYS ?? "1",
  };
  writeEnvFile(ENV.api, header("the API (dev server, tests, checks)"), apiValues);

  // Test users: random passwords, created once and kept. Emails as given in
  // the file (the first run takes them from the environment, else defaults).
  const test = readEnvFile(ENV.apiTest);
  const password = () => randomBytes(24).toString("base64url");
  writeEnvFile(ENV.apiTest, header("the local test users (seeded into local Auth)"), {
    TEST_USER_2_EMAIL: test.TEST_USER_2_EMAIL ?? process.env.LOCAL_TEST_USER_2_EMAIL ?? "dogear-test2@example.com",
    TEST_USER_2_PASSWORD: test.TEST_USER_2_PASSWORD ?? password(),
    TEST_USER_3_EMAIL: test.TEST_USER_3_EMAIL ?? process.env.LOCAL_TEST_USER_3_EMAIL ?? "dogear-test3@example.com",
    TEST_USER_3_PASSWORD: test.TEST_USER_3_PASSWORD ?? password(),
  });

  writeEnvFile(ENV.web, header("the web app (vite --mode localdev)"), {
    VITE_SUPABASE_URL: supabaseUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: publishable,
  });
  writeEnvFile(ENV.extension, header("the Chrome extension (vite build --mode localdev)"), {
    VITE_API_URL: `http://127.0.0.1:${apiValues.PORT}`,
    VITE_WEB_URL: "http://localhost:5173",
    VITE_SUPABASE_URL: supabaseUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: publishable,
  });
  console.log("Wrote the local env files (.env.localdev in apps/api, apps/web, apps/extension; apps/api/.env.test.localdev).");
}

function writeEnvFile(path, head, values) {
  const body = Object.entries(values)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  writeFileSync(path, `${head}${body}\n`, { mode: 0o600 });
}

function localApiEnv() {
  const api = readEnvFile(ENV.api);
  assertLocalTarget(api, "this database step");
  return api;
}

function migrate() {
  const api = localApiEnv();
  // The existing mechanism: drizzle-kit migrate, with the local database only.
  run(join(ROOT, "apps/api/node_modules/.bin/drizzle-kit"), ["migrate"], {
    cwd: join(ROOT, "apps/api"),
    env: { ...childEnv, DATABASE_URL: api.DATABASE_URL, DOGEAR_LOCAL_ENV: "1" },
    quiet: true,
  });
  console.log("Migrations applied (drizzle-kit migrate).");
}

function psql(sql) {
  // psql inside the database container: no client needed on this machine.
  const container = run("docker", ["ps", "--filter", "name=supabase_db_", "--format", "{{.Names}}"], { quiet: true }).trim().split("\n")[0];
  if (!container) throw new Error("The local database container is not running.");
  return run("docker", ["exec", container, "psql", "-U", "postgres", "-d", "postgres", "-At", "-F", "\t", "-c", sql], { quiet: true });
}

function checkRls() {
  localApiEnv();
  const rows = psql(
    "select c.relname, c.relrowsecurity, c.relforcerowsecurity, (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) " +
      "from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by c.relname",
  )
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name, rls, force, policies] = line.split("\t");
      return { name, rls: rls === "t", force: force === "t", policies: Number(policies) };
    });
  const bad = rows.filter((r) => !r.rls || r.force || r.policies > 0);
  console.log(`RLS on with no policies (and not forced): ${rows.filter((r) => !bad.includes(r)).map((r) => r.name).join(", ")}`);
  if (bad.length > 0) throw new Error(`RLS check failed for: ${bad.map((r) => r.name).join(", ")}`);
}

async function seedUsers() {
  const api = localApiEnv();
  const test = readEnvFile(ENV.apiTest);
  const base = api.SUPABASE_URL.replace(/\/$/, "");
  const headers = { apikey: api.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" };
  const list = await (await fetch(`${base}/auth/v1/admin/users?per_page=1000`, { headers })).json();
  for (const n of [2, 3]) {
    const email = test[`TEST_USER_${n}_EMAIL`];
    const password = test[`TEST_USER_${n}_PASSWORD`];
    const existing = list.users?.find((u) => u.email === email);
    const res = existing
      ? await fetch(`${base}/auth/v1/admin/users/${existing.id}`, { method: "PUT", headers, body: JSON.stringify({ password, email_confirm: true }) })
      : await fetch(`${base}/auth/v1/admin/users`, { method: "POST", headers, body: JSON.stringify({ email, password, email_confirm: true }) });
    if (!res.ok) throw new Error(`Could not seed test user ${n} (${res.status}).`);
  }
  console.log("Test users 2 and 3 are in local Auth (email and password only).");
}

async function setup() {
  ensureSigningKey();
  const s = status();
  writeEnvFiles(s);
  migrate();
  checkRls();
  await seedUsers();
}

const command = process.argv[2];
const started = Date.now();
if (command === "start") {
  ensureSigningKey();
  run(SUPABASE, ["start"]);
  await setup();
  console.log(`Local Supabase is up in ${((Date.now() - started) / 1000).toFixed(1)}s. API ${status().API_URL}, database on port 54322.`);
} else if (command === "stop") {
  run(SUPABASE, ["stop"]);
  console.log("Stopped. The local data is kept; pnpm db:start brings it back.");
} else if (command === "reset") {
  const s = status();
  assertLocalTarget({ SUPABASE_URL: s.API_URL, DATABASE_URL: s.DB_URL }, "db:reset");
  run(SUPABASE, ["db", "reset", "--local", "--yes"]);
  await setup();
  console.log(`Reset done in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
} else if (command === "status") {
  const s = status();
  const names = run("docker", ["ps", "--filter", "name=supabase_", "--format", "{{.Names}}\t{{.Status}}"], { quiet: true });
  console.log(`API (Auth, gateway): ${s.API_URL}\nDatabase: postgresql://127.0.0.1:54322 (user postgres)\nEmail catcher: ${s.INBUCKET_URL ?? s.MAILPIT_URL ?? "http://127.0.0.1:54324"}\n\n${names}`);
} else if (command === "memory") {
  console.log(run("docker", ["stats", "--no-stream", "--format", "{{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}"], { quiet: true }));
} else {
  console.log("Usage: node scripts/local-db.mjs start | stop | reset | status | memory");
  process.exit(1);
}
