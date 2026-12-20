import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthorizationResponse, CreateJobInput, CreatePeriodInput, UpdateJobInput, UpdatePeriodInput } from "@dogear/shared";
import { api } from "./api";
import { queryKeys } from "./query";

// Work authorization data: one query for the whole page. Every change
// refetches it, so the counter always runs on what the server has. Kept in
// memory only (TanStack Query's cache, cleared on sign-out), never in
// localStorage.

export function useAuthorization() {
  return useQuery({ queryKey: queryKeys.authorization, queryFn: () => api.getAuthorization() });
}

function useAuthorizationMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.authorization }),
  });
}

export const useCreatePeriod = () => useAuthorizationMutation((input: CreatePeriodInput) => api.createPeriod(input));

export const useUpdatePeriod = () =>
  useAuthorizationMutation(({ id, input }: { id: string; input: UpdatePeriodInput }) => api.updatePeriod(id, input));

export const useDeletePeriod = () => useAuthorizationMutation((id: string) => api.deletePeriod(id));

export const useCreateJob = () =>
  useAuthorizationMutation(({ periodId, input }: { periodId: string; input: CreateJobInput }) =>
    api.createJob(periodId, input),
  );

export const useUpdateJob = () =>
  useAuthorizationMutation(({ periodId, jobId, input }: { periodId: string; jobId: string; input: UpdateJobInput }) =>
    api.updateJob(periodId, jobId, input),
  );

export const useDeleteJob = () =>
  useAuthorizationMutation(({ periodId, jobId }: { periodId: string; jobId: string }) => api.deleteJob(periodId, jobId));

export const useDeleteAllAuthorization = () => useAuthorizationMutation(() => api.deleteAllAuthorization());

// Hide or show the module. Optimistic: the page switches at once, and goes
// back if the request fails.
export function useSetAuthorizationEnabled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => api.updateMe({ authorizationEnabled: enabled }),
    onMutate: async (enabled) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.authorization });
      const previous = queryClient.getQueryData<AuthorizationResponse>(queryKeys.authorization);
      if (previous) queryClient.setQueryData(queryKeys.authorization, { ...previous, enabled });
      return { previous };
    },
    onError: (_error, _enabled, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.authorization, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.authorization }),
  });
}
