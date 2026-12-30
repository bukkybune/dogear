// @vitest-environment happy-dom
// The "Waking things up" note: shown while an API request has waited a few
// seconds (a sleeping hosted API), kept between a failed try and its retry,
// gone once the API answers.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiRequestError } from "./api-client";
import { createWakingTracker, isWakingError, SLOW_AFTER_MS, WAKING_MESSAGE, WakingNotice } from "./api-waking";

function fakeClock() {
  let now = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let id = 0;
  return {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => (timers.set(++id, { at: now + ms, fn }), id),
    clearTimeout: (t: unknown) => void timers.delete(t as number),
    advance(ms: number) {
      now += ms;
      for (const [k, t] of [...timers]) if (t.at <= now) (timers.delete(k), t.fn());
    },
  };
}

function deferred() {
  let resolve!: (r: Response) => void, reject!: (e: unknown) => void;
  const promise = new Promise<Response>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const flush = () => act(async () => {});
afterEach(cleanup);

describe("waking tracker", () => {
  it("quiet for a fast answer, shown after a few seconds of waiting, gone when it answers", async () => {
    const clock = fakeClock();
    const tracker = createWakingTracker(clock);
    render(<WakingNotice tracker={tracker} />);
    const req = deferred();
    tracker.track(req.promise);
    act(() => clock.advance(SLOW_AFTER_MS - 1));
    expect(screen.queryByText(WAKING_MESSAGE)).toBeNull();
    act(() => clock.advance(1));
    expect(screen.getByRole("status").textContent).toBe(WAKING_MESSAGE);
    req.resolve(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    await flush();
    expect(screen.queryByText(WAKING_MESSAGE)).toBeNull();
  });

  it("stays up between a failed try (no answer) and its retry, then goes after a real answer", async () => {
    const clock = fakeClock();
    const tracker = createWakingTracker(clock);
    const first = deferred();
    tracker.track(first.promise).catch(() => {});
    clock.advance(SLOW_AFTER_MS);
    expect(tracker.isSlow()).toBe(true);
    first.reject(new TypeError("Failed to fetch"));
    await flush();
    clock.advance(3000); // the retry delay
    expect(tracker.isSlow()).toBe(true);
    const retry = deferred();
    tracker.track(retry.promise);
    retry.resolve(new Response(null, { status: 204 }));
    await flush();
    expect(tracker.isSlow()).toBe(false);
  });

  it("a gateway error page counts as waking; our API's own JSON errors do not", async () => {
    const clock = fakeClock();
    const tracker = createWakingTracker(clock);
    const a = deferred();
    tracker.track(a.promise);
    a.resolve(new Response("<html>", { status: 502, headers: { "content-type": "text/html" } }));
    await flush();
    expect(tracker.isSlow()).toBe(true);
    clock.advance(5000);
    expect(tracker.isSlow()).toBe(false);
    const b = deferred();
    tracker.track(b.promise);
    b.resolve(new Response('{"error":{}}', { status: 503, headers: { "content-type": "application/json" } }));
    await flush();
    expect(tracker.isSlow()).toBe(false);
  });

  it("the live region is always in the page, empty when all is well", () => {
    render(<WakingNotice tracker={createWakingTracker(fakeClock())} />);
    expect(screen.getByRole("status").textContent).toBe("");
  });
});

describe("isWakingError", () => {
  it("no answer and gateway errors without our code are waking; real API errors are not", () => {
    expect(isWakingError(new ApiRequestError(0, "network", "x"))).toBe(true);
    expect(isWakingError(new ApiRequestError(502, "unknown", "x"))).toBe(true);
    expect(isWakingError(new ApiRequestError(504, "unknown", "x"))).toBe(true);
    expect(isWakingError(new ApiRequestError(502, "suggestions_unavailable", "x"))).toBe(false);
    expect(isWakingError(new ApiRequestError(503, "unavailable", "x"))).toBe(false);
    expect(isWakingError(new ApiRequestError(500, "internal", "x"))).toBe(false);
    expect(isWakingError(new Error("x"))).toBe(false);
  });
});
