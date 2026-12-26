import { JOB_PLATFORMS } from "./read-page";

// The company the user saved for a host, used as one signal the next time a
// page on that host is read. Kept in chrome.storage.local (never
// localStorage). Never for a job platform's host: one board shows jobs from
// many companies, so a remembered name there would be a wrong guess.
export const KNOWN_COMPANIES_KEY = "dogear.companyByHost";
const MAX_HOSTS = 200;

const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const PLATFORM_KEYS = JOB_PLATFORMS.map(compact).filter(Boolean);

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

// The same rule as the reader's: the host's main label is a platform name.
export function isPlatformHost(host: string): boolean {
  const labels = host.split(".");
  if (labels.length < 2) return true;
  const label = labels[labels.length - (labels[labels.length - 2]!.length <= 3 && labels.length > 2 ? 3 : 2)]!;
  return PLATFORM_KEYS.some((p) => label === p || (p.length >= 5 && label.includes(p)));
}

type Store = Record<string, string>;

async function load(): Promise<Store> {
  try {
    const value = (await chrome.storage.local.get(KNOWN_COMPANIES_KEY))[KNOWN_COMPANIES_KEY];
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Store) : {};
  } catch {
    return {};
  }
}

export async function knownCompanyFor(url: string | null): Promise<string | null> {
  const host = hostOf(url);
  if (!host || isPlatformHost(host)) return null;
  const value = (await load())[host];
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : null;
}

export async function rememberCompany(url: string | null, company: string): Promise<void> {
  const host = hostOf(url);
  const name = company.trim().slice(0, 200);
  if (!host || !name || isPlatformHost(host)) return;
  const store = await load();
  delete store[host];
  store[host] = name; // newest last
  const hosts = Object.keys(store);
  for (const old of hosts.slice(0, Math.max(0, hosts.length - MAX_HOSTS))) delete store[old];
  await chrome.storage.local.set({ [KNOWN_COMPANIES_KEY]: store });
}
