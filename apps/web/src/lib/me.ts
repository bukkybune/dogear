import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthorizationResponse, MeResponse } from "@dogear/shared";
import { api } from "./api";
import { queryKeys } from "./query";

// The signed-in user's profile (GET /me). The sidebar reads the Authorization
// toggle from here, so drawing the shell never loads immigration data.
export function useMe() {
  return useQuery({ queryKey: queryKeys.me, queryFn: () => api.getMe() });
}

// Show or hide the Authorization module. Optimistic in both places that
// show it (the sidebar via /me, the page via /authorization); both go back if
// the request fails.
export function useSetAuthorizationEnabled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => api.updateMe({ authorizationEnabled: enabled }),
    onMutate: async (enabled) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: queryKeys.me }),
        queryClient.cancelQueries({ queryKey: queryKeys.authorization }),
      ]);
      const me = queryClient.getQueryData<MeResponse>(queryKeys.me);
      const authorization = queryClient.getQueryData<AuthorizationResponse>(queryKeys.authorization);
      if (me?.profile) queryClient.setQueryData(queryKeys.me, { ...me, profile: { ...me.profile, authorizationEnabled: enabled } });
      if (authorization) queryClient.setQueryData(queryKeys.authorization, { ...authorization, enabled });
      return { me, authorization };
    },
    onError: (_error, _enabled, context) => {
      if (context?.me) queryClient.setQueryData(queryKeys.me, context.me);
      if (context?.authorization) queryClient.setQueryData(queryKeys.authorization, context.authorization);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.authorization }),
      ]),
  });
}

// "Your name" (Settings): Outreach templates sign off with it; null clears it.
// "School" in Settings (Suggest people's school search). null clears it.
export function useSetMySchool() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (school: string | null) => api.updateMe({ school }),
    onSuccess: (me) => queryClient.setQueryData(queryKeys.me, me),
  });
}

export function useSetMyName() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string | null) => api.updateMe({ name }),
    onSuccess: (me) => queryClient.setQueryData(queryKeys.me, me),
  });
}
