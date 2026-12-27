import { useId } from "react";
import { Link } from "react-router";
import type { HomeJob } from "@dogear/shared";
import { formatDay } from "../../lib/dates";
import { rememberOpener } from "../../lib/focus-return";
import { FROM_HOME } from "./TodayCard";

// Saved jobs whose posting closes within a week: small chips that open the job.
export function ClosingSoon({ jobs, now }: { jobs: HomeJob[]; now: Date }) {
  const labelId = useId();
  if (jobs.length === 0) return null;
  return (
    <section className="home-closing" aria-labelledby={labelId}>
      <h2 id={labelId} className="home-closing-label">
        Closing soon
      </h2>
      <ul className="home-chips">
        {jobs.map((job) => (
          <li key={job.id}>
            <Link
              className="home-chip"
              to={`/tracker/${job.id}`}
              state={FROM_HOME}
              data-focus-key={`closing:${job.id}`}
              onClick={() => rememberOpener(`closing:${job.id}`)}
            >
              <span className="home-chip-company">{job.company}</span>
              <span className="home-chip-date"> · {formatDay(job.closesOn!, now)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
