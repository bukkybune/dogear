#!/usr/bin/env node
// Smoke test for a deployed Dogear: pnpm smoke <apiUrl> <webUrl>
//   e.g. pnpm smoke https://dogear-api.onrender.com https://dogear.pages.dev
//
// Read-only and signed out: it only sends GET, HEAD and CORS preflight
// (OPTIONS) requests, never signs in, never writes anything, and needs no
// keys. It prints pass or fail per check and exits 1 if any check fails.
// The first request may wake a sleeping API (Render's free plan), so the
// health checks wait up to 90 seconds.

const [apiArg, webArg] = process.argv.slice(2);
if (!apiArg || !webArg) {
  console.error("Usage: pnpm smoke <apiUrl> <webUrl>");
  process.exit(2);
}
const api = new URL(apiArg).origin;
const web = new URL(webArg).origin;
const isLocal = (u) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(u).hostname);

const results = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    if (detail === "skip") results.push({ name, status: "skip" });
    else results.push({ name, status: "pass", detail });
  } catch (error) {
    results.push({ name, status: "fail", detail: error instanceof Error ? error.message : String(error) });
  }
  const r = results.at(-1);
  const label = r.status === "pass" ? "pass" : r.status === "skip" ? "skip" : "FAIL";
  console.log(`${label.padEnd(4)}  ${name}${r.detail ? `: ${r.detail}` : ""}`);
}
function expect(condition, message) {
  if (!condition) throw new Error(message);
}
const get = (url, init = {}, ms = 15_000) => fetch(url, { redirect: "manual", ...init, signal: AbortSignal.timeout(ms) });

console.log(`API ${api}\nWeb ${web}\n`);

// --- API ---------------------------------------------------------------------
await check("API GET /health", async () => {
  const res = await get(`${api}/health`, {}, 90_000);
  expect(res.status === 200, `status ${res.status}`);
  expect((await res.json()).status === "ok", "body is not {status: ok}");
  return "200 ok";
});
await check("API GET /health/ready (database reachable)", async () => {
  const res = await get(`${api}/health/ready`, {}, 90_000);
  expect(res.status === 200, `status ${res.status}`);
  return "200 ok";
});
await check("API needs a token (GET /me signed out is 401)", async () => {
  const res = await get(`${api}/me`);
  expect(res.status === 401, `status ${res.status}`);
  return "401";
});

const preflight = (origin) =>
  get(`${api}/me`, {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "authorization" },
  });
await check("CORS preflight from the web origin is allowed", async () => {
  const res = await preflight(web);
  const allowed = res.headers.get("access-control-allow-origin");
  expect(allowed === web, `access-control-allow-origin is ${allowed ?? "missing"}`);
  expect(/authorization/i.test(res.headers.get("access-control-allow-headers") ?? ""), "authorization header not allowed");
  expect(res.headers.get("access-control-allow-credentials") !== "true", "credentials are allowed (should not be)");
  return `allows ${web}`;
});
await check("CORS preflight from another origin is refused", async () => {
  const res = await preflight("https://not-dogear.example");
  const allowed = res.headers.get("access-control-allow-origin");
  expect(!allowed, `access-control-allow-origin is ${allowed}`);
  return "no allow-origin header";
});

// --- Web ---------------------------------------------------------------------
let html = "";
let csp = "";
for (const path of ["/", "/privacy", "/accessibility"]) {
  await check(`Web GET ${path} is 200 HTML`, async () => {
    const res = await get(`${web}${path}`);
    expect(res.status === 200, `status ${res.status}`);
    expect((res.headers.get("content-type") ?? "").includes("text/html"), "not text/html");
    const body = await res.text();
    expect(body.includes('id="root"'), "no app root in the page");
    if (path === "/") {
      html = body;
      csp = res.headers.get("content-security-policy") ?? "";
    }
    return "200";
  });
}
await check("Web unknown path serves the app", async () => {
  const res = await get(`${web}/smoke-unknown-${Date.now()}`);
  expect(res.status === 200, `status ${res.status}`);
  expect((await res.text()).includes('id="root"'), "not the app's index.html");
  return "200, index.html";
});

await check("Web security headers", async () => {
  const res = await get(`${web}/`);
  const h = (name) => res.headers.get(name);
  const problems = [];
  if (!h("content-security-policy")) problems.push("Content-Security-Policy missing");
  if (h("x-content-type-options") !== "nosniff") problems.push("X-Content-Type-Options not nosniff");
  if (!h("referrer-policy")) problems.push("Referrer-Policy missing");
  if (!/frame-ancestors 'none'/.test(h("content-security-policy") ?? "") && h("x-frame-options") !== "DENY") problems.push("framing allowed");
  if (!h("permissions-policy")) problems.push("Permissions-Policy missing");
  if (!isLocal(web) && !h("strict-transport-security")) problems.push("Strict-Transport-Security missing");
  expect(problems.length === 0, problems.join("; "));
  return isLocal(web) ? "present (HSTS not checked on localhost)" : "present";
});

await check("CSP: no inline script or style, connects only to self, the API and Supabase", async () => {
  expect(csp, "no CSP on /");
  const directive = (name) => (csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? "").split(/\s+/).slice(1);
  expect(directive("script-src").join(" ") === "'self'", `script-src is "${directive("script-src").join(" ")}"`);
  expect(!directive("style-src").includes("'unsafe-inline'"), "style-src allows inline");
  const connect = directive("connect-src");
  expect(connect.includes(api), `connect-src does not allow ${api}`);
  const others = connect.filter((s) => s !== "'self'" && s !== api);
  expect(others.length === 1 && others[0].startsWith("https://"), `connect-src also allows: ${others.join(" ") || "nothing"} (expected only the Supabase origin)`);
  return `connect-src ${connect.join(" ")}`;
});

await check("Web index.html has no inline script", async () => {
  expect(html, "no page to read");
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const inline = scripts.filter(([, attrs, body]) => !/\bsrc=/.test(attrs) || body.trim());
  expect(inline.length === 0, `${inline.length} inline script(s)`);
  expect(!/\son[a-z]+\s*=/i.test(html), "an inline event handler attribute");
  return `${scripts.length} external script(s)`;
});

await check("Web app script is served as JavaScript (not rewritten to HTML)", async () => {
  const src = html.match(/<script\b[^>]*\bsrc="([^"]+)"/i)?.[1];
  expect(src, "no script in index.html");
  const res = await get(new URL(src, web).href, { method: "HEAD" });
  expect(res.status === 200, `status ${res.status}`);
  expect(/javascript/.test(res.headers.get("content-type") ?? ""), `content-type ${res.headers.get("content-type")}`);
  return src;
});

const failed = results.filter((r) => r.status === "fail");
console.log(`\n${results.length - failed.length} of ${results.length} passed${failed.length ? `, ${failed.length} failed` : ""}.`);
process.exit(failed.length ? 1 : 0);
