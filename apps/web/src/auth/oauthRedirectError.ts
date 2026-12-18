import { initialUrl } from "../lib/supabase";

// If the app was opened at /login with ?error=... (the user cancelled on
// Google's screen, or Google/Supabase refused), this is the message to show.
function fromInitialUrl(): string | null {
  if (initialUrl.pathname !== "/login") return null;
  const query = initialUrl.searchParams;
  const hash = new URLSearchParams(initialUrl.hash.slice(1));
  const code = query.get("error") ?? hash.get("error");
  if (!code) return null;
  if (code === "access_denied") return "Google sign-in was cancelled.";
  return "Google sign-in did not work. Try again, or sign in with your email.";
}

let pending = fromInitialUrl();

// Pure read: safe as a useState initializer, which React StrictMode calls twice.
export function peekOAuthRedirectError(): string | null {
  return pending;
}

// Call from an effect after showing it, so navigating away and back to
// /login does not show the same message again.
export function clearOAuthRedirectError(): void {
  pending = null;
}
