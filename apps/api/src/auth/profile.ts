import { db } from "../db/client";
import { profiles } from "../db/schema";
import { unauthorized } from "../errors";

// User ids this process has already ensured a profile for. Only a shortcut:
// if it is lost (restart, another instance), the insert below runs once more
// and does nothing. Correctness never depends on it, so the API stays
// stateless. Cleared when large so memory stays bounded.
const known = new Set<string>();
const MAX_KNOWN = 10_000;

// Create the profile on a user's first authenticated request (a decision in
// CLAUDE.md: no database trigger). ON CONFLICT DO NOTHING makes it safe when
// two first requests arrive at the same time.
export async function ensureProfile(userId: string): Promise<void> {
  if (known.has(userId)) return;
  try {
    await db.insert(profiles).values({ id: userId }).onConflictDoNothing();
  } catch (error) {
    // 23503 = foreign key violation: the token is valid but the auth user was
    // deleted after it was issued. Treat it as signed out.
    if (pgErrorCode(error) === "23503") throw unauthorized();
    throw error;
  }
  if (known.size >= MAX_KNOWN) known.clear();
  known.add(userId);
}

// After an account is deleted: forget the shortcut, so a request that still
// carries the old (unexpired) token tries the insert, which fails on the
// missing auth user and is answered 401. Another API instance may keep the id
// until it restarts or clears its set; its reads find nothing and its writes
// fail the same foreign key.
export function forgetProfile(userId: string): void {
  known.delete(userId);
}

// Drizzle may wrap the driver's error; look for a Postgres code on it or its cause.
function pgErrorCode(error: unknown): string | undefined {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return undefined;
}
