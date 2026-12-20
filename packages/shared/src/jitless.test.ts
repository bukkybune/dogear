import { expect, it, vi } from "vitest";

// Its own file, so zod is loaded fresh here (packages from node_modules are
// not reloaded between tests in one file). The control is jitless-control.test.ts.
it("loaded first: zod never calls new Function, and validation still works", async () => {
  const spy = vi.spyOn(globalThis, "Function");
  await import("./jitless");
  const { createPeriodSchema } = await import("./authorization/schemas");
  expect(createPeriodSchema.safeParse({ type: "opt", startDate: "2026-10-01" }).success).toBe(true);
  expect(createPeriodSchema.safeParse({ type: "opt", startDate: "2026-02-30" }).success).toBe(false);
  expect(spy).not.toHaveBeenCalled();
});
