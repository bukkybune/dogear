import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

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
