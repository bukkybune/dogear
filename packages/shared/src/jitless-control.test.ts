import { expect, it, vi } from "vitest";

// Control for jitless.test.ts: without the jitless module, zod probes
// new Function (the call the browser reported as a CSP violation). This
// proves the spy there would see it.
it("without jitless, zod probes new Function", async () => {
  const spy = vi.spyOn(globalThis, "Function");
  const { createPeriodSchema } = await import("./authorization/schemas");
  createPeriodSchema.safeParse({ type: "opt", startDate: "2026-10-01" });
  expect(spy).toHaveBeenCalled();
});
