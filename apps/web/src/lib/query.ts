import { QueryClient } from "@tanstack/react-query";
import { ApiRequestError } from "./api-client";
import { isWakingError } from "./api-waking";

const WAKING_RETRIES = 4;

// One cache of server data for the whole app. After a change (add a job,
// move a status), invalidating a key refetches it, so every view agrees.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Retry once for network or server errors. Never retry a 4xx: asking
      // again will not make a 404 or 400 succeed. (401 is already handled,
      // with its one refresh and retry, inside the API client.)
      // A sleeping hosted API (Render's free plan) can take about a minute to
      // start: no answer, or a gateway error, until it is up. Those get more
      // tries, about a minute in all, while the "Waking things up" note shows.
      retry: (failureCount, error) => {
        if (isWakingError(error)) return failureCount < WAKING_RETRIES;
        if (error instanceof ApiRequestError && error.status >= 400 && error.status < 500) return false;
        return failureCount < 1;
      },
      retryDelay: (failureCount, error) => (isWakingError(error) ? 3000 : Math.min(1000 * 2 ** failureCount, 30_000)),
      staleTime: 30_000,
    },
  },
});

// Query keys in one place, so invalidation cannot miss a typo'd key.
export const queryKeys = {
  applications: ["applications"] as const,
  application: (id: string) => ["applications", id] as const,
  // Under "applications", so every job change (which invalidates that key)
  // refreshes the Activity chart too.
  activity: ["applications", "activity"] as const,
  analytics: ["applications", "analytics"] as const,
  authorization: ["authorization"] as const,
  me: ["me"] as const,
  // Every calendar range starts with "calendar", so one invalidation refreshes them all.
  calendar: ["calendar"] as const,
  calendarRange: (from: string, to: string) => ["calendar", "range", from, to] as const,
  calendarCategories: ["calendar", "categories"] as const,
  // Not under "applications": job changes must never trigger a new search.
  peopleSuggestions: (applicationId: string) => ["people-suggestions", applicationId] as const,
};
