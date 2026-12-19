import { describe, expect, it } from "vitest";
import type { Interview } from "@dogear/shared";
import { formatInterviewTime, splitInterviews, upcomingNextInterview } from "./interviews";
import { safeHttpUrl } from "./links";

describe("safeHttpUrl (link or plain text)", () => {
  it.each([
    ["https://zoom.us/j/123", "https://zoom.us/j/123"],
    ["http://meet.example.com/abc", "http://meet.example.com/abc"],
    ["  https://zoom.us/j/123  ", "https://zoom.us/j/123"],
    ["HTTPS://Zoom.us/j/123", "https://zoom.us/j/123"], // uppercase scheme is still https
    ["HtTp://example.com", "http://example.com/"],
  ])("links %s", (text, href) => {
    expect(safeHttpUrl(text)).toBe(href);
  });

  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)", // uppercase scheme
    "JAVASCRIPT:alert(document.cookie)",
    "  javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "mailto:recruiter@example.com",
    "vbscript:msgbox(1)",
    "12 Main St, 3rd floor",
    "zoom.us/j/123", // no scheme: not an absolute URL
    "/relative/path",
    "",
  ])("shows %j as plain text", (text) => {
    expect(safeHttpUrl(text)).toBeNull();
  });
});

const now = new Date("2026-12-19T15:00:00Z");
const interview = (id: string, scheduledAt: string): Interview => ({
  id,
  scheduledAt,
  type: "other",
  durationMinutes: null,
  linkOrLocation: null,
  notes: null,
  createdAt: scheduledAt,
  updatedAt: scheduledAt,
});

describe("splitInterviews", () => {
  it("puts upcoming soonest first and past most recent first", () => {
    const { upcoming, past } = splitInterviews(
      [
        interview("far", "2027-01-20T15:00:00Z"),
        interview("old", "2026-11-01T15:00:00Z"),
        interview("soon", "2026-12-20T15:00:00Z"),
        interview("recent", "2026-12-18T15:00:00Z"),
      ],
      now,
    );
    expect(upcoming.map((i) => i.id)).toEqual(["soon", "far"]);
    expect(past.map((i) => i.id)).toEqual(["recent", "old"]);
  });

  it("treats an interview that started a moment ago as past", () => {
    const { upcoming, past } = splitInterviews([interview("now", "2026-12-19T14:59:59Z")], now);
    expect(upcoming).toHaveLength(0);
    expect(past).toHaveLength(1);
  });
});

describe("upcomingNextInterview (stale list guard)", () => {
  it("keeps a next interview that is still ahead", () => {
    const next = { scheduledAt: "2026-12-20T15:00:00Z", type: "technical" as const };
    expect(upcomingNextInterview({ nextInterview: next }, now)).toEqual(next);
  });

  it("hides one that has started since the list was fetched", () => {
    const stale = { scheduledAt: "2026-12-19T14:00:00Z", type: "technical" as const };
    expect(upcomingNextInterview({ nextInterview: stale }, now)).toBeNull();
    expect(upcomingNextInterview({ nextInterview: null }, now)).toBeNull();
  });
});

describe("formatInterviewTime", () => {
  it("reads like 'Thu, Jan 8, 2:00 PM' in the given zone", () => {
    const inNewYork = new Date("2027-01-01T12:00:00Z");
    expect(formatInterviewTime("2027-01-08T19:00:00Z", inNewYork, "America/New_York")).toBe("Fri, Jan 8, 2:00 PM");
  });

  it("leaves the year off a near date across New Year (the mockup's case)", () => {
    expect(formatInterviewTime("2027-01-08T19:00:00Z", now, "America/New_York")).toBe("Fri, Jan 8, 2:00 PM");
  });

  it("adds the year when the date is more than about six months away", () => {
    expect(formatInterviewTime("2027-09-08T18:00:00Z", now, "America/New_York")).toBe("Wed, Sep 8, 2027, 2:00 PM");
  });
});
