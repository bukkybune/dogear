// pnpm check:rules — run by hand (not part of the tests; it uses the network).
//
// For every source in packages/shared rules.ts (and the watch list's other
// reports) it checks the link, looks for the phrases our rules rely on, and
// reads Study in the States' "Last updated" date. It never edits the rules
// and never marks anything confirmed: a person re-reads what it flags,
// updates rules.ts, and moves RULES_CHECKED_ON.
//
// Privacy: only the public URLs in rules.ts are fetched, with a generic
// user agent. No user data, tokens or environment values are sent.
import { RULES_CHECKED_ON, RULES_TODO, SOURCES, WATCH, rulesAge, type Source } from "@dogear/shared";
import { cfrEdition, govinfoMostRecent, htmlToText, isBlocked, lastUpdated, missingPhrases, pdfToText, verdict, type CheckResult } from "./check-rules-lib";

const USER_AGENT = "Mozilla/5.0 (compatible; rules-link-check)";

async function fetchText(url: string): Promise<{ status: number; finalUrl: string; text: string }> {
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/xml,application/pdf;q=0.9,*/*;q=0.8" },
    signal: AbortSignal.timeout(30_000),
  });
  const type = response.headers.get("content-type") ?? "";
  const body = Buffer.from(await response.arrayBuffer());
  const text = type.includes("pdf") || url.endsWith(".pdf") ? pdfToText(body) : htmlToText(body.toString("utf8"));
  return { status: response.status, finalUrl: response.url || url, text };
}

async function checkSource(name: string, source: Source): Promise<CheckResult> {
  const target = source.checkUrl ?? source.url;
  const base = { name, url: target, recordedUpdated: source.updated ?? null };
  try {
    const page = await fetchText(target);
    const blocked = isBlocked(target, page.finalUrl, page.status);
    return {
      ...base,
      status: page.status,
      blocked,
      missing: blocked || page.status >= 400 ? [] : missingPhrases(page.text, source.expect ?? []),
      pageUpdated: lastUpdated(page.text),
    };
  } catch (error) {
    return { ...base, status: null, blocked: false, missing: [], pageUpdated: null, error: (error as Error).message };
  }
}

// When the readable copy is checked instead, the link people click is
// still checked for being reachable (a block page is fine there).
async function checkHumanLink(name: string, url: string): Promise<CheckResult> {
  try {
    const page = await fetchText(url);
    return { name, url, status: page.status, blocked: isBlocked(url, page.finalUrl, page.status), missing: [], pageUpdated: null, recordedUpdated: null };
  } catch (error) {
    return { name, url, status: null, blocked: false, missing: [], pageUpdated: null, recordedUpdated: null, error: (error as Error).message };
  }
}

const today = new Date().toLocaleDateString("en-CA");
const jobs: Promise<CheckResult>[] = [];
for (const [key, source] of Object.entries(SOURCES) as [string, Source][]) {
  jobs.push(checkSource(key, source));
  if (source.checkUrl) jobs.push(checkHumanLink(`${key} (link)`, source.url));
}
for (const item of WATCH) {
  for (const other of item.otherSources) jobs.push(checkHumanLink(`watch: ${item.key} (${other.title})`, other.url));
}

// A newer CFR edition on govinfo than the copy a source checks: switch the
// checkUrl to it and re-check that source's phrases.
async function checkEdition(name: string, copyUrl: string): Promise<CheckResult> {
  const recent = govinfoMostRecent(copyUrl)!;
  const base = { name: `${name} (newer CFR edition)`, url: recent, blocked: false, pageUpdated: null, recordedUpdated: null };
  try {
    const response = await fetch(recent, { redirect: "follow", method: "HEAD", headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
    const newest = cfrEdition(response.url)?.year ?? null;
    const current = cfrEdition(copyUrl)!.year;
    if (newest === null) return { ...base, status: response.status, missing: [], error: "could not read the newest edition" };
    return { ...base, status: response.status, missing: newest > current ? [`govinfo now has the ${newest} edition (checking ${current})`] : [] };
  } catch (error) {
    return { ...base, status: null, missing: [], error: (error as Error).message };
  }
}
for (const [key, source] of Object.entries(SOURCES) as [string, Source][]) {
  if (govinfoMostRecent(source.checkUrl)) jobs.push(checkEdition(key, source.checkUrl!));
}

const results = await Promise.all(jobs);
let needsALook = 0;
console.log(`Rules check, ${today}. RULES_CHECKED_ON ${RULES_CHECKED_ON}.\n`);
for (const result of results) {
  const { verdict: v, reasons } = verdict(result, RULES_CHECKED_ON);
  if (v === "needs a look") needsALook++;
  const status = result.error ? "error" : result.blocked ? "blocked" : String(result.status);
  const phrases = result.missing.length ? `${result.missing.length} missing` : "";
  console.log(`${v.padEnd(14)} ${status.padEnd(8)} ${result.name}${phrases ? `  [${phrases}]` : ""}`);
  for (const reason of reasons) console.log(`${" ".repeat(24)}- ${reason}`);
}

if (RULES_TODO.length) {
  console.log("\nTo do:");
  for (const item of RULES_TODO) console.log(`  - ${item.source}: ${item.text}`);
}

const age = rulesAge(today);
console.log(
  `\nRules last checked ${RULES_CHECKED_ON}; ${age.stale ? `STALE since ${age.staleFrom}: re-check every rule` : `fresh until ${age.staleFrom}`}.`,
);
console.log(`${results.length} checks, ${needsALook} need a look.`);
process.exitCode = needsALook > 0 || age.stale ? 1 : 0;
