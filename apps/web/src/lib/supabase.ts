import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

// The URL the app was opened with, captured before the Supabase client starts.
// supabase-js reads and processes auth parameters (?code=, #error=) during
// startup, so pages that need to know "was I opened from an email link?"
// read this snapshot instead of racing the client for it.
export const initialUrl = new URL(window.location.href);

// The browser talks to Supabase Auth directly for sign-up and sign-in.
// Our API never sees a password; it only verifies the access token.
export const supabase = createClient(env.supabaseUrl, env.supabasePublishableKey, {
  auth: {
    // PKCE: redirects (email links, Google) come back with a one-time code
    // that is exchanged for a session, instead of tokens in the URL.
    flowType: "pkce",
    // Keep the session across reloads and refresh the access token before it
    // expires. Stored in localStorage; the CSP is what protects it from XSS.
    persistSession: true,
    autoRefreshToken: true,
    // Exchange the ?code= from a redirect automatically on page load.
    detectSessionInUrl: true,
  },
});
