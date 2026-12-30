import { useSyncExternalStore } from "react";
import { ApiRequestError } from "./api-client";

// The hosted API sleeps when nobody uses it (Render's free plan), and its
// first request can take about a minute while it starts. Instead of a blank
// page or an error, the app shows a calm note while any API request has been
// waiting a few seconds, and while a failed one is retried.

// A request waiting this long shows the note (most requests take well under
// a second; a sleeping API takes ~50).
export const SLOW_AFTER_MS = 4000;
// After a failure that looks like a waking API, the note stays this long so
// it does not flicker off between a request and its retry.
const BRIDGE_MS = 4000;

// A failure that a sleeping or starting API gives: no answer at all, or a
// host's gateway error (not one of our API's own errors, which have a code).
export function isWakingError(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return false;
  if (error.status === 0) return true;
  return [502, 503, 504].includes(error.status) && error.code === "unknown";
}

type Clock = { now: () => number; setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void };

export function createWakingTracker(clock: Clock = { now: () => Date.now(), setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms), clearTimeout: (id) => globalThis.clearTimeout(id as number) }) {
  const pending = new Map<number, number>(); // id -> start time
  let nextId = 0;
  let bridgeUntil = 0;
  let slow = false;
  let timer: unknown = null;
  const listeners = new Set<() => void>();

  function evaluate() {
    const now = clock.now();
    let wakeAt = Infinity; // the next moment the answer could change
    let next = now < bridgeUntil;
    if (next) wakeAt = bridgeUntil;
    for (const start of pending.values()) {
      if (now - start >= SLOW_AFTER_MS) next = true;
      else wakeAt = Math.min(wakeAt, start + SLOW_AFTER_MS);
    }
    if (timer !== null) clock.clearTimeout(timer);
    timer = Number.isFinite(wakeAt) ? clock.setTimeout(evaluate, Math.max(0, wakeAt - now)) : null;
    if (next !== slow) {
      slow = next;
      for (const l of listeners) l();
    }
  }

  // Wrap one fetch: counted while it waits; a gateway error or no answer
  // keeps the note up for the retry, any real answer clears that.
  function track(request: Promise<Response>): Promise<Response> {
    const id = nextId++;
    pending.set(id, clock.now());
    evaluate();
    const settle = (waking: boolean) => {
      pending.delete(id);
      bridgeUntil = waking ? clock.now() + BRIDGE_MS : 0;
      evaluate();
    };
    request.then(
      (res) => settle([502, 503, 504].includes(res.status) && !res.headers.get("content-type")?.includes("application/json")),
      () => settle(true),
    );
    return request;
  }

  return {
    track,
    isSlow: () => slow,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const wakingTracker = createWakingTracker();

export function useApiWaking(tracker = wakingTracker): boolean {
  return useSyncExternalStore(tracker.subscribe, tracker.isSlow, () => false);
}

export const WAKING_MESSAGE = "Waking things up, this can take up to a minute.";

// Shown at the top of every signed-in page while the API is slow to answer.
export function WakingNotice({ tracker = wakingTracker }: { tracker?: ReturnType<typeof createWakingTracker> }) {
  const waking = useApiWaking(tracker);
  // The live region is always there, so the message is announced when it
  // appears (a region added together with its text is often missed).
  return (
    <div className="waking-region" role="status" aria-live="polite">
      {waking && <p className="waking-notice">{WAKING_MESSAGE}</p>}
    </div>
  );
}
