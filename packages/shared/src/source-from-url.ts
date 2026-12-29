import type { ApplicationSource } from "./applications";

// Source from a job's link: only known job boards, and all of them map to
// "cold_apply" (the existing options are referral, cold_apply and recruiter;
// a link can only tell us that the job was found on a board). An employer's
// own application page (Greenhouse, Lever, Workday, a careers site) says
// nothing about how the job was found, so it leaves Source unset, as does
// anything unknown. Pure: no network calls. The user can always change it.

export const JOB_BOARD_DOMAINS = [
  "linkedin.com",
  "indeed.com",
  "joinhandshake.com",
  "glassdoor.com",
  "ziprecruiter.com",
  "monster.com",
  "simplyhired.com",
  "dice.com",
  "wellfound.com",
  "builtin.com",
  "careerbuilder.com",
  "usajobs.gov",
  "idealist.org",
  "workatastartup.com",
  "wayup.com",
] as const;

// The exact domain or a real subdomain of it: "uk.linkedin.com" yes,
// "notindeed.com" and "indeed.com.evil.com" no.
const onDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

export function sourceFromUrl(raw: string | null | undefined): ApplicationSource | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return JOB_BOARD_DOMAINS.some((domain) => onDomain(host, domain)) ? "cold_apply" : null;
}
