import type { User } from "@supabase/supabase-js";
import { queryClient } from "./query";
import { supabase } from "./supabase";

// Delete my account: how the dialog re-confirms who you are. With a password
// sign-in (the "email" provider) it asks for the password and checks it with
// Supabase; an account that signs in only with Google types its email
// address instead. The server trusts only the access token either way: this
// guards against a click on an unattended, signed-in screen.
export type ConfirmMethod = "password" | "email";

export function confirmMethod(user: Pick<User, "app_metadata" | "identities">): ConfirmMethod {
  const providers = new Set<string>([
    ...(Array.isArray(user.app_metadata?.providers) ? (user.app_metadata.providers as string[]) : []),
    ...(typeof user.app_metadata?.provider === "string" ? [user.app_metadata.provider] : []),
    ...(user.identities ?? []).map((i) => i.provider),
  ]);
  return providers.has("email") ? "password" : "email";
}

// The typed email must match the account's, ignoring case and outer spaces.
export const emailMatches = (typed: string, email: string | undefined) =>
  !!email && typed.trim().toLowerCase() === email.trim().toLowerCase();

// After the account is deleted: sign out on this device, forget everything
// stored in the browser, and go to the public "Your account was deleted" page
// with a full load, so nothing from the session stays in memory.
export async function leaveDeletedAccount(go: (path: string) => void = (path) => window.location.replace(path)) {
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  queryClient.clear();
  try {
    localStorage.clear();
    sessionStorage.clear();
  } catch {
    // Storage blocked: nothing was stored there.
  }
  go("/account-deleted");
}
