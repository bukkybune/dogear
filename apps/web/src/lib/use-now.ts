import { useEffect, useState } from "react";

// The current time, refreshed every `intervalMs`. For anything that compares
// against "now" (upcoming vs past interviews, days since activity), so a page
// left open does not keep showing a past interview as upcoming.
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
