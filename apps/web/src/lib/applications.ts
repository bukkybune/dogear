import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ApplicationWithTimeline,
  CreateApplicationInput,
  CreateInterviewInput,
  UpdateApplicationInput,
  UpdateEventInput,
  UpdateInterviewInput,
  UpdateStatusInput,
  CreatePersonInput,
  CreateTouchInput,
  UpdatePersonInput,
} from "@dogear/shared";
import { api } from "./api";
import { loadAllApplications, PAGE_SIZE, type AllApplications } from "./load-all";
import { sortByActivity } from "./tracker-filters";
import { queryKeys } from "./query";

// React hooks for application data. Components use these instead of calling
// the API directly, so caching and refreshing live in one place.

// Every job, all pages (up to LOAD_ALL_CAP), so search and filters never miss
// one. Same cache key as before, so every mutation that invalidates the list
// reloads all pages. Sorted for display (the API pages in creation order).
export function useApplications() {
  return useQuery({
    queryKey: queryKeys.applications,
    queryFn: () => loadAllApplications((cursor) => api.listApplications(cursor, PAGE_SIZE)),
    select: (data) => ({ ...data, applications: sortByActivity(data.applications) }),
  });
}

// One application with its timeline, for the drawer.
export function useApplication(id: string) {
  return useQuery({ queryKey: queryKeys.application(id), queryFn: () => api.getApplication(id) });
}

export function useUpdateApplication(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateApplicationInput) => api.updateApplication(id, input),
    onSuccess: (updated) => {
      // Keep the drawer's timeline; replace the edited fields.
      queryClient.setQueryData<ApplicationWithTimeline>(queryKeys.application(id), (current) =>
        current && { ...current, ...updated },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications });
    },
  });
}

export function useCreateApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateApplicationInput) => api.createApplication(input),
    // Refetch the list so the new job appears with its server-derived fields
    // (lastActivityAt, closedReason) rather than guessing them here.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.applications }),
  });
}

// Optimistic: the row moves to the new status immediately. If the API call
// fails, the list is put back as it was and the caller shows the error.
export function useChangeStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateStatusInput }) =>
      api.changeStatus(id, input),

    onMutate: async ({ id, input }) => {
      // Stop in-flight list fetches so they cannot overwrite the optimistic value.
      await queryClient.cancelQueries({ queryKey: queryKeys.applications });
      const previous = queryClient.getQueryData<AllApplications>(queryKeys.applications);
      queryClient.setQueryData<AllApplications>(queryKeys.applications, (list) =>
        list && {
          ...list,
          applications: list.applications.map((a) =>
            a.id === id ? { ...a, currentStatus: input.status } : a,
          ),
        },
      );
      return { previous };
    },

    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.applications, context.previous);
    },

    // The response is the full application with its new timeline: the drawer
    // can show it straight away.
    onSuccess: (updated, { id }) => {
      queryClient.setQueryData(queryKeys.application(id), updated);
    },

    // Success or failure, refetch so derived fields (lastActivityAt,
    // closedReason, and the recomputed status) come from the server.
    onSettled: (_data, _error, { id }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications });
      void queryClient.invalidateQueries({ queryKey: queryKeys.application(id) });
    },
  });
}

// Interviews. After any add, edit, or remove, refetch both the drawer's
// application (its interview list) and the applications list (the table's
// Next interview column and the no-reply flag read nextInterview from it).
function useInterviewMutation<TVars>(applicationId: string, mutationFn: (vars: TVars) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.application(applicationId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.applications }),
      ]);
    },
  });
}

export const useCreateInterview = (applicationId: string) =>
  useInterviewMutation(applicationId, (input: CreateInterviewInput) => api.createInterview(applicationId, input));

export const useUpdateInterview = (applicationId: string) =>
  useInterviewMutation(applicationId, ({ id, input }: { id: string; input: UpdateInterviewInput }) =>
    api.updateInterview(applicationId, id, input),
  );

export const useDeleteInterview = (applicationId: string) =>
  useInterviewMutation(applicationId, (interviewId: string) => api.deleteInterview(applicationId, interviewId));

// Outreach people. After any change, refetch every application query (the
// "applications" prefix): the drawer's people, the list's "N people" tag, and
// any other job the same person is linked to; and the Calendar (follow-ups).
function usePeopleMutation<TVars>(mutationFn: (vars: TVars) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.applications }),
        queryClient.invalidateQueries({ queryKey: queryKeys.calendar }),
      ]),
  });
}

export const useCreatePerson = (applicationId: string) =>
  usePeopleMutation((input: CreatePersonInput) => api.createPerson(applicationId, input));

export const useUpdatePerson = () =>
  usePeopleMutation(({ id, input }: { id: string; input: UpdatePersonInput }) => api.updatePerson(id, input));

export const useRemovePerson = (applicationId: string) =>
  usePeopleMutation((personId: string) => api.removePersonFromJob(applicationId, personId));

export const useLinkPerson = (applicationId: string) =>
  usePeopleMutation((personId: string) => api.linkPerson(applicationId, personId));

export const useCreateTouch = () =>
  usePeopleMutation(({ personId, input }: { personId: string; input: CreateTouchInput }) => api.createTouch(personId, input));

export const useDeleteTouch = () =>
  usePeopleMutation(({ personId, touchId }: { personId: string; touchId: string }) => api.deleteTouch(personId, touchId));

// Timeline entries. The response is the application with its recomputed
// status and timeline: put it in the drawer's cache, and refetch the list
// (its status, lastActivityAt, and No reply flag may have changed).
function useEventMutation<TVars>(
  applicationId: string,
  mutationFn: (vars: TVars) => Promise<ApplicationWithTimeline>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (updated) => {
      queryClient.setQueryData(queryKeys.application(applicationId), updated);
      await queryClient.invalidateQueries({ queryKey: queryKeys.applications });
    },
  });
}

export const useUpdateEvent = (applicationId: string) =>
  useEventMutation(applicationId, ({ eventId, input }: { eventId: string; input: UpdateEventInput }) =>
    api.updateEvent(applicationId, eventId, input),
  );

export const useDeleteEvent = (applicationId: string) =>
  useEventMutation(applicationId, (eventId: string) => api.deleteEvent(applicationId, eventId));
