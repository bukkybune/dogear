import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ApplicationList,
  ApplicationWithTimeline,
  CreateApplicationInput,
  UpdateApplicationInput,
  UpdateStatusInput,
} from "@dogear/shared";
import { api } from "./api";
import { queryKeys } from "./query";

// React hooks for application data. Components use these instead of calling
// the API directly, so caching and refreshing live in one place.

export function useApplications() {
  return useQuery({ queryKey: queryKeys.applications, queryFn: api.listApplications });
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
      const previous = queryClient.getQueryData<ApplicationList>(queryKeys.applications);
      queryClient.setQueryData<ApplicationList>(queryKeys.applications, (list) =>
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
