import { AuthError, createClient } from "@supabase/supabase-js";
import { env } from "./env";
import { chromeStorage } from "./storage";

// The same Supabase project and account as the web app, with its own session
// (signing in here does not touch the web app's). The session lives in
// chrome.storage.local. The API never sees a password; it verifies the
// access token. Tokens are never logged.
export const supabase = createClient(env.supabaseUrl, env.supabasePublishableKey, {
  auth: {
    storage: chromeStorage,
    persistSession: true,
    // While the popup is open; on the next open, getSession() refreshes an
    // expired access token with the stored refresh token before any request.
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

export async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

// For "Signed in as …" in the account menu. Never logged.
export async function getSessionEmail(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.email ?? null;
}

export async function refreshAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.refreshSession();
  return data.session?.access_token ?? null;
}

// "local": signs out this extension only, not the web app or other devices.
export async function signOut(): Promise<void> {
  await supabase.auth.signOut({ scope: "local" });
}

// The web app's wording (apps/web/src/auth/errors.ts): never say whether an
// account exists.
export async function signIn(email: string, password: string): Promise<string | null> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (!error) return null;
  if (error instanceof AuthError) {
    if (error.status === 429 || error.code?.startsWith("over_")) return "Too many attempts. Wait a few minutes and try again.";
    if (error.code === "invalid_credentials") return "Email or password is incorrect.";
    if (error.code === "email_not_confirmed") return "Confirm your email first. Check your inbox for the link we sent.";
    if (error.code === "validation_failed" || error.code === "email_address_invalid") return "Email or password is incorrect.";
  }
  return "Something went wrong. Check your connection and try again.";
}
