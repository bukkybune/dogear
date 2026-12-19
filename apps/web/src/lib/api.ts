import type { ApplicationList } from "@dogear/shared";
import { createApiClient } from "./api-client";
import { supabase } from "./supabase";

// The real API client, wired to Supabase. In dev, /api goes through the Vite
// proxy to the API on port 3000, so the browser sees one origin.
const client = createApiClient({
  baseUrl: "/api",
  fetch: (...args) => globalThis.fetch(...args),
  getAccessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  refreshSession: async () => {
    const { data, error } = await supabase.auth.refreshSession();
    return error ? null : (data.session?.access_token ?? null);
  },
  signOut: async () => {
    await supabase.auth.signOut();
  },
});

// One function per route, typed with the response types from packages/shared.
export const api = {
  listApplications: () => client.request<ApplicationList>("/applications"),
};

export { ApiRequestError } from "./api-client";
