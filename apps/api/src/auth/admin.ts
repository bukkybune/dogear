// Deleting a user's account: the Supabase Auth admin API, with the project's
// service role (secret) key. The key is read only here, from
// SUPABASE_SERVICE_ROLE_KEY, sent only to Supabase, and never logged or
// returned. Without it there is no admin client and the route answers 503.
//
// Deleting the auth user deletes everything else: profiles references
// auth.users ON DELETE CASCADE, and every user-owned table cascades from
// profiles (directly, or through applications, outreach_people or
// authorization_periods).

export interface AuthAdmin {
  deleteUser(userId: string): Promise<void>;
}

// A failed call. Carries only a reason: never Supabase's own error text.
export class AuthAdminError extends Error {
  constructor(readonly reason: "timeout" | "http" | "network") {
    super(`auth admin call failed: ${reason}`);
    this.name = "AuthAdminError";
  }
}

const TIMEOUT_MS = 8000;

export function supabaseAuthAdmin(
  supabaseUrl: string,
  serviceRoleKey: string,
  { fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {},
): AuthAdmin {
  // Legacy service_role keys are JWTs and also go in Authorization; the newer
  // sb_secret_ keys are not JWTs and go in the apikey header only.
  const headers: Record<string, string> = { apikey: serviceRoleKey };
  if (serviceRoleKey.startsWith("eyJ")) headers.authorization = `Bearer ${serviceRoleKey}`;
  return {
    async deleteUser(userId) {
      let res: Response;
      try {
        res = await fetchImpl(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
          method: "DELETE",
          headers,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        const name = (error as { name?: string })?.name;
        throw new AuthAdminError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
      }
      // Already gone (a second click, or deleted elsewhere): nothing left to do.
      if (res.status === 404) return;
      if (!res.ok) throw new AuthAdminError("http");
    },
  };
}

export function selectAuthAdmin(source: NodeJS.ProcessEnv = process.env): AuthAdmin | null {
  const key = source.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const url = source.SUPABASE_URL?.trim();
  return key && url ? supabaseAuthAdmin(url, key) : null;
}
