// pnpm --filter @dogear/extension build:store
//
// Builds the extension for the Chrome Web Store from values passed on the
// command line (README → "Chrome extension: store build"):
//   DOGEAR_API_URL                   the production API, https
//   DOGEAR_WEB_URL                   the web app, https ("Open in Dogear", password links)
//   DOGEAR_SUPABASE_URL              https://<project-ref>.supabase.co
//   DOGEAR_SUPABASE_PUBLISHABLE_KEY  the publishable key (public; never the secret key)
//
// Refuses missing values, http, this machine or a local stack, and a secret
// key. Never reads the .env files: Vite reads env files from an empty folder
// made here. Writes release/dogear-extension-<version>.zip (git-ignored) and
// prints the files in it. Uploads nothing.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const here = new URL("..", import.meta.url).pathname;
const fail = (message) => {
  console.error(`build:store refused: ${message}`);
  process.exit(1);
};

const LOCAL_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.test|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1?\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i;

function httpsUrl(name) {
  const raw = process.env[name]?.trim();
  if (!raw) fail(`${name} is not set.`);
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`${name} is not a valid address.`);
  }
  if (url.protocol !== "https:") fail(`${name} must start with https://.`);
  if (LOCAL_HOST.test(url.hostname)) fail(`${name} points at this machine or a local network, not production.`);
  if (url.pathname !== "/" || url.search || url.hash) fail(`${name} must be an origin only (no path), like https://example.com.`);
  return url.origin;
}

const apiUrl = httpsUrl("DOGEAR_API_URL");
const webUrl = httpsUrl("DOGEAR_WEB_URL");
const supabaseUrl = httpsUrl("DOGEAR_SUPABASE_URL");
if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(supabaseUrl)) fail("DOGEAR_SUPABASE_URL must be https://<project-ref>.supabase.co.");
const key = process.env.DOGEAR_SUPABASE_PUBLISHABLE_KEY?.trim();
if (!key) fail("DOGEAR_SUPABASE_PUBLISHABLE_KEY is not set.");
if (key.startsWith("sb_secret_")) fail("DOGEAR_SUPABASE_PUBLISHABLE_KEY is a secret key. Use the publishable key; the secret key must never go in the extension.");
if (!/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key)) fail("DOGEAR_SUPABASE_PUBLISHABLE_KEY does not look like a publishable key (sb_publishable_…).");

const { version } = JSON.parse(readFileSync(join(here, "package.json"), "utf8"));
const emptyEnvDir = mkdtempSync(join(tmpdir(), "dogear-store-env-"));
const outDir = mkdtempSync(join(tmpdir(), "dogear-store-dist-"));
try {
  const build = spawnSync("pnpm", ["exec", "vite", "build", "--mode", "store", "--outDir", outDir, "--emptyOutDir"], {
    cwd: here,
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      DOGEAR_STORE_ENV_DIR: emptyEnvDir,
      VITE_API_URL: apiUrl,
      VITE_WEB_URL: webUrl,
      VITE_SUPABASE_URL: supabaseUrl,
      VITE_SUPABASE_PUBLISHABLE_KEY: key,
    },
  });
  if (build.status !== 0) fail("the build failed (see above).");

  // The built manifest must name exactly the values passed in.
  const manifest = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8"));
  const expectHosts = JSON.stringify([`${apiUrl}/*`, `${supabaseUrl}/*`]);
  if (JSON.stringify(manifest.host_permissions) !== expectHosts) fail("the built manifest's host permissions are not exactly the API and Supabase.");
  if (manifest.version !== version) fail("the built manifest's version does not match package.json.");

  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(relative(outDir, path));
    }
  };
  walk(outDir);
  const unexpected = files.filter((f) => /\.map$|\.env|test|\.DS_Store|\.ts$|\.tsx$/i.test(f));
  if (unexpected.length) fail(`unexpected files in the build: ${unexpected.join(", ")}`);
  const text = files.filter((f) => /\.(js|html|css|json)$/.test(f)).map((f) => readFileSync(join(outDir, f), "utf8")).join("\n");
  // supabase-js itself mentions localhost and the sb_secret_ prefix (its own
  // defaults and a warning check), so look for real values: a secret key, the
  // local dev addresses (web 5173, API 3000, Supabase 54321) or a database URL.
  const leaks = [
    [/sb_secret_[A-Za-z0-9_-]{16,}/, "a secret key"],
    [/(localhost|127\.0\.0\.1):(5173|3000|54321)/, "a local dev address"],
    [/postgres(ql)?:\/\/[^\s"'`]*@/, "a database URL"],
  ].filter(([re]) => re.test(text));
  if (leaks.length) fail(`the build contains ${leaks.map(([, what]) => what).join(" and ")}.`);

  const releaseDir = join(here, "release");
  if (!existsSync(releaseDir)) mkdirSync(releaseDir);
  const zipPath = join(releaseDir, `dogear-extension-${version}.zip`);
  rmSync(zipPath, { force: true });
  // -X: no extra file attributes; files sorted, so the list is stable.
  const zip = spawnSync("zip", ["-X", "-q", zipPath, ...files.sort()], { cwd: outDir, stdio: "inherit" });
  if (zip.status !== 0) fail("zip failed.");

  console.log(`\nWrote ${relative(join(here, "..", ".."), zipPath)} (version ${version}, ${files.length} files):`);
  for (const f of files.sort()) console.log(`  ${f}  ${statSync(join(outDir, f)).size} bytes`);
  console.log(`\nHost permissions: ${manifest.host_permissions.join(", ")}`);
} finally {
  rmSync(emptyEnvDir, { recursive: true, force: true });
  rmSync(outDir, { recursive: true, force: true });
}
