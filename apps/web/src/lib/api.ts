import type {
  Application,
  ApplicationList,
  ApplicationWithTimeline,
  CreateApplicationInput,
  CreateInterviewInput,
  Interview,
  UpdateApplicationInput,
  UpdateEventInput,
  UpdateInterviewInput,
  UpdateStatusInput,
} from "@dogear/shared";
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

// One function per route (docs/api.md), typed with packages/shared.
export const api = {
  // One page; the Tracker walks every page with loadAllApplications.
  listApplications: (cursor: string | null = null, limit = 500) =>
    client.request<ApplicationList>(
      `/applications?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    ),

  getApplication: (id: string) => client.request<ApplicationWithTimeline>(`/applications/${id}`),

  createApplication: (input: CreateApplicationInput) =>
    client.request<Application>("/applications", { method: "POST", body: input }),

  changeStatus: (id: string, input: UpdateStatusInput) =>
    client.request<ApplicationWithTimeline>(`/applications/${id}/status`, {
      method: "PATCH",
      body: input,
    }),

  updateApplication: (id: string, input: UpdateApplicationInput) =>
    client.request<Application>(`/applications/${id}`, { method: "PATCH", body: input }),

  deleteApplication: (id: string) =>
    client.request<void>(`/applications/${id}`, { method: "DELETE" }),

  updateEvent: (applicationId: string, eventId: string, input: UpdateEventInput) =>
    client.request<ApplicationWithTimeline>(`/applications/${applicationId}/events/${eventId}`, {
      method: "PATCH",
      body: input,
    }),

  deleteEvent: (applicationId: string, eventId: string) =>
    client.request<ApplicationWithTimeline>(`/applications/${applicationId}/events/${eventId}`, {
      method: "DELETE",
    }),

  createInterview: (applicationId: string, input: CreateInterviewInput) =>
    client.request<Interview>(`/applications/${applicationId}/interviews`, { method: "POST", body: input }),

  updateInterview: (applicationId: string, interviewId: string, input: UpdateInterviewInput) =>
    client.request<Interview>(`/applications/${applicationId}/interviews/${interviewId}`, {
      method: "PATCH",
      body: input,
    }),

  deleteInterview: (applicationId: string, interviewId: string) =>
    client.request<void>(`/applications/${applicationId}/interviews/${interviewId}`, { method: "DELETE" }),
};

export { ApiRequestError } from "./api-client";
