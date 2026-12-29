// Source from the link: only known job boards map to a Source (all of them to
// "cold_apply", the only existing option that a link can tell us). Exact
// domain or a real subdomain only; anything else stays unset.
import { describe, expect, it } from "vitest";
import { APPLICATION_SOURCES } from "./applications";
import { JOB_BOARD_DOMAINS, sourceFromUrl } from "./source-from-url";

describe("sourceFromUrl", () => {
  it.each([
    "https://www.linkedin.com/jobs/view/123/",
    "https://linkedin.com/jobs/view/123",
    "https://uk.linkedin.com/jobs/view/123",
    "https://www.indeed.com/viewjob?jk=abc",
    "https://ca.indeed.com/viewjob?jk=abc",
    "https://app.joinhandshake.com/jobs/1",
    "https://www.glassdoor.com/job-listing/x",
    "https://www.ziprecruiter.com/c/Acme/Job/x",
    "https://wellfound.com/jobs/1",
    "https://www.usajobs.gov/job/1",
    "http://WWW.LINKEDIN.COM/jobs/view/1",
  ])("%s → cold_apply", (url) => {
    expect(sourceFromUrl(url)).toBe("cold_apply");
  });

  it.each([
    "https://notindeed.com/viewjob?jk=1",
    "https://indeed.com.evil.com/viewjob?jk=1",
    "https://linkedin.com.example.org/jobs/view/1",
    "https://evil-linkedin.com/jobs",
    "https://acme.com/careers/1",
    "https://boards.greenhouse.io/acme/jobs/1", // an employer's application page, not a job board
    "https://jobs.lever.co/acme/1",
    "https://acme.wd1.myworkdayjobs.com/en-US/careers/job/1",
    "ftp://linkedin.com/jobs",
    "javascript:alert(1)",
    "not a url",
    "",
  ])("%s → null (unknown or not a job board)", (url) => {
    expect(sourceFromUrl(url)).toBeNull();
  });

  it("null and undefined stay unset", () => {
    expect(sourceFromUrl(null)).toBeNull();
    expect(sourceFromUrl(undefined)).toBeNull();
  });

  it("only maps to an existing Source option", () => {
    for (const domain of JOB_BOARD_DOMAINS) expect(APPLICATION_SOURCES).toContain(sourceFromUrl(`https://${domain}/x`));
  });

  it("a trailing dot on the host is the same host", () => {
    expect(sourceFromUrl("https://www.indeed.com./viewjob?jk=1")).toBe("cold_apply");
  });
});
