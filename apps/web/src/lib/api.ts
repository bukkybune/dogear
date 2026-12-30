import type {
  ActivityResponse,
  AnalyticsSummary,
  Application,
  CalendarCategory,
  CalendarColor,
  CalendarEvent,
  CalendarResponse,
  AuthorizationPeriod,
  AuthorizationPeriodWithJobs,
  AuthorizationResponse,
  CreateJobInput,
  CreatePeriodInput,
  EmploymentRecord,
  MeResponse,
  SetupInput,
  AuthorizationSetup,
  UpdateJobInput,
  UpdateMeInput,
  UpdatePeriodInput,
  ApplicationList,
  ApplicationWithTimeline,
  CreateApplicationInput,
  CreateInterviewInput,
  Interview,
  UpdateApplicationInput,
  UpdateEventInput,
  UpdateInterviewInput,
  UpdateStatusInput,
  CreatePersonInput,
  CreateTouchInput,
  KnownPerson,
  OutreachPerson,
  UpdatePersonInput,
  PeopleSuggestions,
} from "@dogear/shared";
import { createApiClient } from "./api-client";

export type CalendarEventInput = {
  title: string;
  date: string;
  time: string | null;
  categoryId: string | null;
  note: string | null;
};
import { wakingTracker } from "./api-waking";
import { env } from "./env";
import { supabase } from "./supabase";

// The real API client, wired to Supabase. In dev, /api goes through the Vite
// proxy to the API on port 3000, so the browser sees one origin; a production
// build calls VITE_API_URL (CORS allows the web app's origin).
const client = createApiClient({
  baseUrl: env.apiBaseUrl,
  fetch: (...args) => wakingTracker.track(globalThis.fetch(...args)),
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

  // Outreach: people contacted about a job.
  createPerson: (applicationId: string, input: CreatePersonInput) =>
    client.request<OutreachPerson>(`/applications/${applicationId}/people`, { method: "POST", body: input }),

  updatePerson: (personId: string, input: UpdatePersonInput) =>
    client.request<OutreachPerson>(`/people/${personId}`, { method: "PATCH", body: input }),

  removePersonFromJob: (applicationId: string, personId: string) =>
    client.request<void>(`/applications/${applicationId}/people/${personId}`, { method: "DELETE" }),

  createTouch: (personId: string, input: CreateTouchInput) =>
    client.request<OutreachPerson>(`/people/${personId}/touches`, { method: "POST", body: input }),

  listKnownPeople: (company: string) =>
    client.request<{ people: KnownPerson[] }>(`/people?company=${encodeURIComponent(company)}`),

  linkPerson: (applicationId: string, personId: string) =>
    client.request<OutreachPerson>(`/applications/${applicationId}/people`, { method: "POST", body: { personId } }),

  deleteTouch: (personId: string, touchId: string) =>
    client.request<void>(`/people/${personId}/touches/${touchId}`, { method: "DELETE" }),

  // Delete my account: the user comes from the token; no body.
  deleteAccount: () => client.request<void>("/account", { method: "DELETE" }),

  // Suggest people (Exa, through the API). No body: the server builds the
  // searches from the saved job and the user's School.
  suggestPeople: (applicationId: string) =>
    client.request<PeopleSuggestions>(`/applications/${applicationId}/people-suggestions`, { method: "POST" }),

  // Work authorization (owner-only immigration data).
  getAuthorization: () => client.request<AuthorizationResponse>("/authorization"),

  deleteAllAuthorization: () => client.request<void>("/authorization", { method: "DELETE" }),

  createPeriod: (input: CreatePeriodInput) =>
    client.request<AuthorizationPeriodWithJobs>("/authorization/periods", { method: "POST", body: input }),

  updatePeriod: (id: string, input: UpdatePeriodInput) =>
    client.request<AuthorizationPeriod>(`/authorization/periods/${id}`, { method: "PATCH", body: input }),

  deletePeriod: (id: string) => client.request<void>(`/authorization/periods/${id}`, { method: "DELETE" }),

  createJob: (periodId: string, input: CreateJobInput) =>
    client.request<EmploymentRecord>(`/authorization/periods/${periodId}/jobs`, { method: "POST", body: input }),

  updateJob: (periodId: string, jobId: string, input: UpdateJobInput) =>
    client.request<EmploymentRecord>(`/authorization/periods/${periodId}/jobs/${jobId}`, {
      method: "PATCH",
      body: input,
    }),

  deleteJob: (periodId: string, jobId: string) =>
    client.request<void>(`/authorization/periods/${periodId}/jobs/${jobId}`, { method: "DELETE" }),

  saveSetup: (input: SetupInput) =>
    client.request<AuthorizationSetup>("/authorization/setup", { method: "PUT", body: input }),

  // Home's Activity chart: timestamps only, bucketed on the client.
  getActivity: () => client.request<ActivityResponse>("/activity"),
  // The Analytics page: counts only.
  getAnalyticsSummary: () => client.request<AnalyticsSummary>("/analytics/summary"),

  // Calendar: one range read, own events, categories and their colors.
  getCalendar: (from: string, to: string) => client.request<CalendarResponse>(`/calendar?from=${from}&to=${to}`),

  createCalendarEvent: (input: CalendarEventInput) =>
    client.request<CalendarEvent>("/calendar/events", { method: "POST", body: input }),

  updateCalendarEvent: (id: string, input: Partial<CalendarEventInput>) =>
    client.request<CalendarEvent>(`/calendar/events/${id}`, { method: "PATCH", body: input }),

  deleteCalendarEvent: (id: string) => client.request<void>(`/calendar/events/${id}`, { method: "DELETE" }),

  listCalendarCategories: () => client.request<{ categories: CalendarCategory[] }>("/calendar/categories"),

  createCalendarCategory: (input: { name: string; color: CalendarColor }) =>
    client.request<CalendarCategory>("/calendar/categories", { method: "POST", body: input }),

  updateCalendarCategory: (id: string, input: { name?: string; color?: CalendarColor }) =>
    client.request<CalendarCategory>(`/calendar/categories/${id}`, { method: "PATCH", body: input }),

  deleteCalendarCategory: (id: string) => client.request<void>(`/calendar/categories/${id}`, { method: "DELETE" }),

  getMe: () => client.request<MeResponse>("/me"),

  updateMe: (input: UpdateMeInput) => client.request<MeResponse>("/me", { method: "PATCH", body: input }),
};

export { ApiRequestError } from "./api-client";
