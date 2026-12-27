import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { extractJob, JOB_PLATFORMS, readJobPage } from "./read-page";

// The reader against real job pages saved in apps/extension/test-pages
// (gitignored: other companies' content, never committed). Each page runs in
// headless Chrome so layout exists, with the page's own scripts blocked by a
// CSP and every request outside the local server refused: no network.
// expected.json is the truth; a value that differs is "wrong", an empty one is
// a miss. Skipped when the folder or Chrome is absent.
const DIR = new URL("../test-pages/", import.meta.url).pathname;
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ready = existsSync(join(DIR, "expected.json")) && existsSync(CHROME);

// Messages from Chrome's DevTools protocol are untyped JSON; this test only
// reads a few known fields from them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cdp = any;

type Entry = { file: string; title: string; company: string };
const key = (s: string | undefined) => (s ?? "").normalize("NFKC").replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();
const grade = (got: string, want: string) => (key(got) === key(want) ? "right" : !key(got) ? "empty" : "wrong");

async function readAll(entries: Entry[]) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (path.includes("..")) return void res.writeHead(400).end();
    try {
      const data = readFileSync(join(DIR, path));
      const type = /\.html?$/i.test(path) ? "text/html" : extname(path) === ".css" ? "text/css" : "application/octet-stream";
      res.writeHead(200, { "content-type": type, "content-security-policy": "script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'" });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const local = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const profile = mkdtempSync(join(tmpdir(), "dg-pages-"));
  const proc = spawn(CHROME, ["--headless=new", "--remote-debugging-pipe", "--no-first-run", `--user-data-dir=${profile}`, "about:blank"], {
    stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
  });
  const [toChrome, fromChrome] = [proc.stdio[3], proc.stdio[4]] as [NodeJS.WritableStream, NodeJS.ReadableStream];
  let buffer = "";
  let id = 0;
  const pending = new Map<number, { resolve: (v: Cdp) => void; reject: (e: Error) => void }>();
  const events: ((m: Cdp) => void)[] = [];
  fromChrome.on("data", (chunk) => {
    buffer += chunk;
    for (let i = buffer.indexOf("\0"); i >= 0; i = buffer.indexOf("\0")) {
      const message = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      const waiting = pending.get(message.id);
      if (waiting) {
        pending.delete(message.id);
        if (message.error) waiting.reject(new Error(message.error.message));
        else waiting.resolve(message.result);
      } else events.forEach((handle) => handle(message));
    }
  });
  const send = (method: string, params: object = {}, sessionId?: string): Promise<Cdp> =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      toChrome.write(`${JSON.stringify({ id: n, method, params, ...(sessionId && { sessionId }) })}\0`);
    });
  const results = new Map<string, ReturnType<typeof extractJob>>();
  let refused = 0;
  try {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    events.push((m) => {
      if (m.method !== "Fetch.requestPaused") return;
      const local_ = String(m.params.request.url).startsWith(`${local}/`);
      if (!local_) refused++;
      void send(local_ ? "Fetch.continueRequest" : "Fetch.failRequest", { requestId: m.params.requestId, ...(!local_ && { errorReason: "BlockedByClient" }) }, sessionId).catch(() => {});
    });
    await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, sessionId);
    await send("Page.enable", {}, sessionId);
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
    for (const entry of entries) {
      const head = readFileSync(join(DIR, entry.file), "latin1").slice(0, 4000);
      const pageUrl = /saved from url=\(\d+\)(\S+?)\s*-->/.exec(head)?.[1] ?? null;
      // Wait for the page's load event (not a fixed time), then let layout settle.
      const loaded = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 15_000);
        events.push((m) => {
          if (m.method === "Page.loadEventFired" && m.sessionId === sessionId) {
            clearTimeout(timer);
            resolve();
          }
        });
      });
      await send("Page.navigate", { url: `${local}/${encodeURIComponent(entry.file)}` }, sessionId);
      await loaded;
      await new Promise((resolve) => setTimeout(resolve, 300));
      const { executionContextId } = await send("Page.createIsolatedWorld", { frameId: targetId, worldName: "reader" }, sessionId);
      const options = JSON.stringify({ platforms: JOB_PLATFORMS, pageUrl });
      const evaluated = await send(
        "Runtime.evaluate",
        { expression: `(${readJobPage.toString()})(${options})`, contextId: executionContextId, returnByValue: true, awaitPromise: true },
        sessionId,
      );
      if (evaluated.exceptionDetails) throw new Error(`${entry.file}: ${evaluated.exceptionDetails.exception?.description ?? "error"}`);
      results.set(entry.file, extractJob(evaluated.result.value, pageUrl));
    }
  } finally {
    // Wait for Chrome to exit before deleting its profile (it writes while closing).
    await new Promise<void>((resolve) => (proc.exitCode !== null ? resolve() : (proc.once("exit", () => resolve()), proc.kill())));
    server.close();
    // Best effort: Chrome's helper processes can still be writing; a leftover temp folder is harmless.
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left for the OS to clean */ }
  }
  return { results, refused };
}

describe.skipIf(!ready)("the reader on saved job pages (test-pages/)", () => {
  it("fills nothing wrong, and never loses a value the old reader had right", { timeout: 180_000 }, async () => {
    const expected: Entry[] = JSON.parse(readFileSync(join(DIR, "expected.json"), "utf8"));
    const files = readdirSync(DIR).filter((f) => /\.html?$/i.test(f));
    expect(expected.map((e) => e.file).sort()).toEqual(files.sort());
    const baselinePath = join(DIR, "baseline.json");
    const baseline: Entry[] = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : [];

    const { results, refused } = await readAll(expected);
    const report: string[] = [];
    const tally: Record<string, number> = {};
    const problems: string[] = [];
    expected.forEach((want, i) => {
      const got = results.get(want.file)!;
      const old = baseline.find((b) => b.file === want.file);
      for (const field of ["title", "company"] as const) {
        const now = grade(got[field], want[field]);
        tally[`${field} ${now}`] = (tally[`${field} ${now}`] ?? 0) + 1;
        if (now === "wrong") problems.push(`#${i + 1} ${field} is wrong`);
        if (old && grade(old[field], want[field]) === "right" && now !== "right") problems.push(`#${i + 1} ${field} was right before`);
      }
      report.push(`#${i + 1} title ${grade(got.title, want.title)}, company ${grade(got.company, want.company)}`);
    });
    console.log(`${report.join("\n")}\n${JSON.stringify(tally)}\nrequests refused (no network): ${refused}`);
    expect(problems).toEqual([]);
  });
});
