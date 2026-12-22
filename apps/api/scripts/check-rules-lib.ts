// Pure helpers for `pnpm check:rules` (tested offline in test/check-rules.test.ts).
import { inflateSync } from "node:zlib";

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: "-", mdash: "-", hellip: "...", sect: "§",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

// Plain text from HTML or XML: no scripts, styles or tags; entities decoded.
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  );
}

// For comparing: one kind of quote and dash, single spaces, lower case.
export function normalize(text: string): string {
  return text
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/[\s ]+/g, " ")
    .trim()
    .toLowerCase();
}

export function missingPhrases(text: string, phrases: readonly string[]): string[] {
  const haystack = normalize(text);
  return phrases.filter((phrase) => !haystack.includes(normalize(phrase)));
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

// "Last updated: July 27, 2026" (Study in the States pages) as 2026-07-27.
export function lastUpdated(text: string): string | null {
  const match = /last updated:?\s*([a-z]+)\s+(\d{1,2}),\s*(\d{4})/i.exec(text);
  if (!match) return null;
  const month = MONTHS.indexOf(match[1]!.toLowerCase());
  if (month < 0) return null;
  return `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[2]!.padStart(2, "0")}`;
}

// A site that refuses automated readers instead of serving the page: a
// redirect to another host with "unblock" in it (federalregister.gov,
// ecfr.gov), or 403/429.
export function isBlocked(requested: string, finalUrl: string, status: number): boolean {
  if (status === 403 || status === 429) return true;
  const from = new URL(requested).hostname;
  const to = new URL(finalUrl).hostname;
  return from !== to && /unblock|captcha|challenge/i.test(to);
}

// Text from a PDF: inflate each compressed stream and collect the strings
// shown by text operators. Enough for phrase checks, not for layout.
export function pdfToText(pdf: Buffer): string {
  const raw = pdf.toString("latin1");
  const pieces: string[] = [];
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(match[1]!, "latin1")).toString("latin1");
    } catch {
      continue; // images, fonts, or not compressed with Flate
    }
    const strings = [...content.matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map((m) =>
      m[1]!
        .replace(/\\([0-7]{3})/g, (_s, octal: string) => String.fromCharCode(parseInt(octal, 8)))
        .replace(/\\([()\\])/g, "$1")
        .replace(/\\[nrt]/g, " "),
    );
    if (strings.length) pieces.push(strings.join(""));
  }
  return pieces.join(" ");
}

export type Verdict = "ok" | "check by hand" | "needs a look";

export type CheckResult = {
  name: string;
  url: string;
  status: number | null;
  blocked: boolean;
  missing: string[];
  pageUpdated: string | null;
  recordedUpdated: string | null;
  error?: string;
};

// What a person must do about one source.
export function verdict(result: CheckResult, checkedOn: string): { verdict: Verdict; reasons: string[] } {
  const reasons: string[] = [];
  if (result.error) reasons.push(`could not fetch (${result.error})`);
  else if (result.blocked) return { verdict: "check by hand", reasons: ["the site blocks automated readers"] };
  else if (result.status !== null && result.status >= 400) reasons.push(`HTTP ${result.status}`);
  for (const phrase of result.missing) reasons.push(`phrase missing: "${phrase}"`);
  const since = result.recordedUpdated ?? checkedOn;
  if (result.pageUpdated && result.pageUpdated > since) reasons.push(`page updated ${result.pageUpdated} (after ${since})`);
  return { verdict: reasons.length ? "needs a look" : "ok", reasons };
}

// A govinfo CFR copy ("CFR-2025-title8-vol1-sec214-2"): its edition year and
// section, so the checker can ask govinfo whether a newer edition exists.
export function cfrEdition(url: string | undefined): { year: number; title: number; part: number; section: string } | null {
  const match = url ? /govinfo\.gov\/.*CFR-(\d{4})-title(\d+)-vol\d+-sec(\d+)-([\w.]+)\.xml$/.exec(url) : null;
  if (!match) return null;
  return { year: Number(match[1]), title: Number(match[2]), part: Number(match[3]), section: match[4]! };
}

// govinfo's link service, which redirects to the newest edition it has.
export function govinfoMostRecent(url: string | undefined): string | null {
  const edition = cfrEdition(url);
  if (!edition) return null;
  return `https://www.govinfo.gov/link/cfr/${edition.title}/${edition.part}?sectionnum=${edition.section}&year=mostrecent&link-type=xml`;
}
