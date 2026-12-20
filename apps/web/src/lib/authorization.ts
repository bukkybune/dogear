import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SetupInput, CreateJobInput, CreatePeriodInput, UpdateJobInput, UpdatePeriodInput } from "@dogear/shared";
import { api } from "./api";
import { queryKeys } from "./query";

// Work authorization data: one query for the whole page. Every change
// refetches it, so the counter always runs on what the server has. Kept in
// memory only (TanStack Query's cache, cleared on sign-out), never in
// localStorage.

// Always refetched when a page that shows it mounts, even within the usual
// 30 s freshness: data added in another tab or device must never leave a
// page deciding on an old answer (a disabled delete button, or the setup
// survey opening for someone who already has a period).
export function useAuthorization() {
  return useQuery({
    queryKey: queryKeys.authorization,
    queryFn: () => api.getAuthorization(),
    refetchOnMount: "always",
  });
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

export const useSaveSetup = () => useAuthorizationMutation((input: SetupInput) => api.saveSetup(input));
