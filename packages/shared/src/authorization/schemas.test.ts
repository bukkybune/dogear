import { describe, expect, it } from "vitest";
import {
  createJobSchema,
  createPeriodSchema,
  jobParamsSchema,
  updateJobSchema,
  updateMeSchema,
  updatePeriodSchema,
} from "./schemas";

const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : result.error!.issues.map((issue) => issue.path.join("."));

describe("createPeriodSchema", () => {
  const ok = { type: "opt", startDate: "2026-10-01", endDate: "2027-09-30" };

  it("accepts a period, with or without an end date", () => {
    expect(createPeriodSchema.parse(ok)).toEqual(ok);
    expect(createPeriodSchema.safeParse({ type: "opt", startDate: "2026-10-01" }).success).toBe(true);
    expect(createPeriodSchema.safeParse({ ...ok, endDate: null }).success).toBe(true);
    expect(createPeriodSchema.safeParse({ ...ok, endDate: "2026-10-01" }).success).toBe(true); // one day
  });

  it("turns a blank note into null and trims a real one", () => {
    expect(createPeriodSchema.parse({ ...ok, note: "   " }).note).toBeNull();
    expect(createPeriodSchema.parse({ ...ok, note: "  EAD card  " }).note).toBe("EAD card");
  });

  it.each([
    ["an unknown type", { type: "h1b" }, "type"],
    ["a missing start", { startDate: undefined }, "startDate"],
    ["Feb 30", { startDate: "2026-02-30" }, "startDate"],
    ["a timestamp", { startDate: "2026-10-01T00:00:00Z" }, "startDate"],
    ["a date before 2000", { startDate: "1999-12-31" }, "startDate"],
    ["a date after 2100", { endDate: "2101-01-01" }, "endDate"],
    ["an end before the start", { endDate: "2026-09-30" }, "endDate"],
    ["a note over 2000 characters", { note: "x".repeat(2001) }, "note"],
    ["a userId", { userId: "00000000-0000-0000-0000-000000000000" }, ""],
  ])("rejects %s", (_label, change, path) => {
    expect(paths(createPeriodSchema.safeParse({ ...ok, ...change }))).toContain(path);
  });

  it("accepts the range edges", () => {
    expect(createPeriodSchema.safeParse({ type: "opt", startDate: "2000-01-01", endDate: "2100-12-31" }).success).toBe(true);
  });
});

describe("updatePeriodSchema", () => {
  it("needs at least one field, and lets null clear the end date and note", () => {
    expect(paths(updatePeriodSchema.safeParse({}))).toEqual([""]);
    expect(updatePeriodSchema.parse({ endDate: null, note: null })).toEqual({ endDate: null, note: null });
  });

  it("checks the order only when both dates are sent", () => {
    expect(updatePeriodSchema.safeParse({ endDate: "2020-01-01" }).success).toBe(true); // API checks merged values
    expect(paths(updatePeriodSchema.safeParse({ startDate: "2026-10-01", endDate: "2026-09-30" }))).toContain("endDate");
  });

  it("cannot clear the start date or the type", () => {
    expect(updatePeriodSchema.safeParse({ startDate: null }).success).toBe(false);
    expect(updatePeriodSchema.safeParse({ type: null }).success).toBe(false);
  });
});

describe("createJobSchema", () => {
  const ok = {
    employer: "Globex",
    jobTitle: "Software engineer",
    startDate: "2026-11-17",
    hoursPerWeek: 40,
    paid: true,
    relatedToField: true,
  };

  it("accepts a job, and an open end (still working there)", () => {
    expect(createJobSchema.safeParse(ok).success).toBe(true);
    expect(createJobSchema.safeParse({ ...ok, endDate: null }).success).toBe(true);
    expect(createJobSchema.parse({ ...ok, jobTitle: "  " }).jobTitle).toBeNull();
  });

  it.each([
    ["a blank employer", { employer: "   " }, "employer"],
    ["a 201-character employer", { employer: "x".repeat(201) }, "employer"],
    ["a 201-character title", { jobTitle: "x".repeat(201) }, "jobTitle"],
    ["0 hours", { hoursPerWeek: 0 }, "hoursPerWeek"],
    ["169 hours", { hoursPerWeek: 169 }, "hoursPerWeek"],
    ["20.5 hours", { hoursPerWeek: 20.5 }, "hoursPerWeek"],
    ["hours as text", { hoursPerWeek: "40" }, "hoursPerWeek"],
    ["a missing paid", { paid: undefined }, "paid"],
    ["a missing related to field", { relatedToField: undefined }, "relatedToField"],
    ["paid as text", { paid: "yes" }, "paid"],
    ["an end before the start", { endDate: "2026-11-16" }, "endDate"],
    ["a pay amount", { salary: 90000 }, ""],
    ["an application link (later)", { applicationId: "00000000-0000-0000-0000-000000000000" }, ""],
  ])("rejects %s", (_label, change, path) => {
    expect(paths(createJobSchema.safeParse({ ...ok, ...change }))).toContain(path);
  });

  it("accepts the hour edges", () => {
    expect(createJobSchema.safeParse({ ...ok, hoursPerWeek: 1 }).success).toBe(true);
    expect(createJobSchema.safeParse({ ...ok, hoursPerWeek: 168 }).success).toBe(true);
  });
});

describe("updateJobSchema", () => {
  it("needs at least one field; null clears the title and end, not the employer", () => {
    expect(paths(updateJobSchema.safeParse({}))).toEqual([""]);
    expect(updateJobSchema.parse({ jobTitle: null, endDate: null })).toEqual({ jobTitle: null, endDate: null });
    expect(updateJobSchema.safeParse({ employer: null }).success).toBe(false);
    expect(updateJobSchema.safeParse({ paid: null }).success).toBe(false);
  });
});

describe("updateMeSchema and params", () => {
  it("takes authorizationEnabled and (since Outreach templates) a name; nothing else", () => {
    expect(updateMeSchema.safeParse({ authorizationEnabled: false }).success).toBe(true);
    expect(updateMeSchema.safeParse({}).success).toBe(false);
    expect(updateMeSchema.safeParse({ authorizationEnabled: false, name: "x" }).success).toBe(true);
    expect(updateMeSchema.safeParse({ authorizationEnabled: false, targetRoles: [] }).success).toBe(false);
  });

  it("rejects malformed ids", () => {
    expect(jobParamsSchema.safeParse({ id: "not-a-uuid", jobId: "5f0c1d2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f" }).success).toBe(false);
  });
});

describe("priorUnemploymentDays (STEM only, 0 to 90)", () => {
  const stem = { type: "stem_opt", startDate: "2027-10-01", endDate: "2029-09-30" };

  it("is accepted on a STEM period, from 0 to 90, or null", () => {
    for (const days of [0, 43, 90, null]) {
      expect(createPeriodSchema.safeParse({ ...stem, priorUnemploymentDays: days }).success, String(days)).toBe(true);
    }
    expect(createPeriodSchema.safeParse(stem).success).toBe(true);
  });

  it("is refused outside 0 to 90, as a fraction or text, and on any other type", () => {
    for (const days of [-1, 91, 43.5, "43"]) {
      expect(paths(createPeriodSchema.safeParse({ ...stem, priorUnemploymentDays: days }))).toContain("priorUnemploymentDays");
    }
    expect(paths(createPeriodSchema.safeParse({ ...stem, type: "opt", priorUnemploymentDays: 10 }))).toContain("priorUnemploymentDays");
    expect(createPeriodSchema.safeParse({ ...stem, type: "opt", priorUnemploymentDays: null }).success).toBe(true);
  });

  it("can be changed or cleared on edit (the API checks the type)", () => {
    expect(updatePeriodSchema.parse({ priorUnemploymentDays: 12 })).toEqual({ priorUnemploymentDays: 12 });
    expect(updatePeriodSchema.parse({ priorUnemploymentDays: null })).toEqual({ priorUnemploymentDays: null });
    expect(paths(updatePeriodSchema.safeParse({ priorUnemploymentDays: 91 }))).toContain("priorUnemploymentDays");
    expect(paths(updatePeriodSchema.safeParse({ type: "cpt", priorUnemploymentDays: 5 }))).toContain("priorUnemploymentDays");
  });
});

describe("stage 3: CPT and pre-completion OPT fields", () => {
  const cpt = { type: "cpt", startDate: "2026-09-01", endDate: "2026-12-15", employer: "Acme Labs", workSchedule: "part_time" };
  const pre = { type: "pre_completion_opt", startDate: "2026-06-01", workSchedule: "full_time" };

  it("accepts a CPT period with employer, end date and schedule, trimming the employer", () => {
    expect(createPeriodSchema.parse({ ...cpt, employer: "  Acme Labs  " })).toMatchObject({ employer: "Acme Labs", workSchedule: "part_time" });
  });

  it("accepts a pre-completion period with or without an end date", () => {
    expect(createPeriodSchema.safeParse(pre).success).toBe(true);
    expect(createPeriodSchema.safeParse({ ...pre, endDate: "2026-08-31" }).success).toBe(true);
  });

  it.each([
    ["CPT without an employer", { ...cpt, employer: undefined }, "employer"],
    ["CPT with a blank employer", { ...cpt, employer: "   " }, "employer"],
    ["CPT with an employer over 200 characters", { ...cpt, employer: "x".repeat(201) }, "employer"],
    ["CPT without an end date", { ...cpt, endDate: undefined }, "endDate"],
    ["CPT with a null end date", { ...cpt, endDate: null }, "endDate"],
    ["CPT without a schedule", { ...cpt, workSchedule: undefined }, "workSchedule"],
    ["pre-completion without a schedule", { ...pre, workSchedule: undefined }, "workSchedule"],
    ["pre-completion without a start", { ...pre, startDate: undefined }, "startDate"],
    ["an unknown schedule", { ...cpt, workSchedule: "weekends" }, "workSchedule"],
    ["an employer on pre-completion OPT", { ...pre, employer: "Acme" }, "employer"],
    ["an employer on OPT", { type: "opt", startDate: "2026-10-01", employer: "Acme" }, "employer"],
    ["a schedule on OPT", { type: "opt", startDate: "2026-10-01", workSchedule: "full_time" }, "workSchedule"],
    ["a schedule on STEM OPT", { type: "stem_opt", startDate: "2026-10-01", workSchedule: "full_time" }, "workSchedule"],
    ["a schedule on Other", { type: "other", startDate: "2026-10-01", workSchedule: "full_time" }, "workSchedule"],
  ])("rejects %s", (_label, body, path) => {
    expect(paths(createPeriodSchema.safeParse(body))).toContain(path);
  });

  it("uses the approved messages", () => {
    const messages = (body: object) => {
      const result = createPeriodSchema.safeParse(body);
      return result.success ? [] : result.error.issues.map((i) => i.message);
    };
    expect(messages({ ...cpt, employer: undefined })).toContain("Enter the employer.");
    expect(messages({ ...cpt, workSchedule: undefined })).toContain("Choose full-time or part-time.");
    expect(messages({ ...cpt, endDate: undefined })).toContain("Enter the end date.");
  });

  it("an edit may change the employer and schedule, but cannot clear them", () => {
    expect(updatePeriodSchema.safeParse({ employer: "Beta Co", workSchedule: "full_time" }).success).toBe(true);
    expect(paths(updatePeriodSchema.safeParse({ employer: null }))).toContain("employer");
    expect(paths(updatePeriodSchema.safeParse({ workSchedule: null }))).toContain("workSchedule");
    expect(paths(updatePeriodSchema.safeParse({ employer: "  " }))).toContain("employer");
  });
});
