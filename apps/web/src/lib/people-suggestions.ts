import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PeopleSuggestions } from "@dogear/shared";
import { api } from "./api";
import { queryKeys } from "./query";

// Suggest people: the last result for a job is kept in the cache for the
// session (cleared on sign-out with the rest), so reopening the drawer shows
// it again without a new lookup. Only a click searches: the query never runs
// on its own, and "Search again" is a new lookup.
export function usePeopleSuggestions(applicationId: string) {
  const queryClient = useQueryClient();
  const key = queryKeys.peopleSuggestions(applicationId);
  const cached = useQuery<PeopleSuggestions>({
    queryKey: key,
    queryFn: () => Promise.reject(new Error("Suggestions are only fetched on request.")),
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const search = useMutation({
    mutationFn: () => api.suggestPeople(applicationId),
    onSuccess: (data) => queryClient.setQueryData(key, data),
  });
  return { data: cached.data, search };
}
