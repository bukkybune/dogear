import { useEffect, useId, useRef, useState } from "react";
import {
  DEFAULT_PEOPLE_LOOKUP_LIMIT,
  DEFAULT_PEOPLE_LOOKUP_PERIOD_DAYS,
  findPeopleFallback,
  lookupHelpText,
  lookupLimitMessage,
  lookupsLeftText,
  type ApplicationWithTimeline,
  type PeopleSuggestions,
  type SuggestedPerson,
} from "@dogear/shared";
import { ApiRequestError } from "../../../lib/api";
import { useCreatePerson } from "../../../lib/applications";
import { useMe } from "../../../lib/me";
import { usePeopleSuggestions } from "../../../lib/people-suggestions";

// "Find people" in the job drawer: suggestions from public profiles (Exa, on
// the server). Three groups: Recruiters, Hiring team and, with a School in
// Settings, "From <School>". Each person can be opened or added to Outreach.
// When suggestions cannot help (unavailable, used up today, nobody found),
// one fallback link to LinkedIn, with a one-line reason above it.

const UNAVAILABLE = "Suggestions aren't available right now.";
const PERSON_NAME_MAX = 120;
const PERSON_ROLE_MAX = 120;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w[0] ?? ""))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

// Compares profile addresses without case, "www." or a trailing slash.
const urlKey = (url: string | null | undefined) => {
  if (!url) return "";
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return "";
  }
};

// A used-up lookup limit says which (the API words it from its settings); a
// rate limit says to wait; anything else is "not available right now".
function errorReason(error: unknown, settings: { limit: number; periodDays: number }): string {
  if (error instanceof ApiRequestError && error.code === "lookup_limit") return error.message || lookupLimitMessage(settings);
  if (error instanceof ApiRequestError && error.status === 429) return error.message;
  return UNAVAILABLE;
}

export function SuggestPeople({ application }: { application: ApplicationWithTimeline }) {
  const headingId = useId();
  const resultsHeadingId = useId();
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const { data, search } = usePeopleSuggestions(application.id);
  // The lookup limit in force: from the last result, else from /me, else the defaults.
  const fromMe = useMe().data?.peopleLookups;
  const settings = data
    ? { limit: data.limit, periodDays: data.periodDays }
    : (fromMe ?? { limit: DEFAULT_PEOPLE_LOOKUP_LIMIT, periodDays: DEFAULT_PEOPLE_LOOKUP_PERIOD_DAYS });
  // Focus moves to the results only after a search the user started here.
  const searched = useRef(false);
  useEffect(() => {
    if (searched.current && data && search.isSuccess) {
      searched.current = false;
      resultsHeading.current?.focus();
    }
  }, [data, search.isSuccess]);

  const run = () => {
    searched.current = true;
    search.mutate();
  };
  const fallback = findPeopleFallback(application);
  const empty = data && data.recruiters.length + data.hiringTeam.length + data.school.length === 0;
  const failure = search.isError ? errorReason(search.error, settings) : null;

  return (
    <section className="suggest" aria-labelledby={headingId}>
      <h4 id={headingId} className="suggest-heading">
        Find people
      </h4>
      {!data && !failure && (
        <div className="suggest-start">
          <button type="button" className="button-secondary suggest-button" disabled={search.isPending} onClick={run}>
            Suggest people at {application.company}
          </button>
          <p className="suggest-help">{lookupHelpText(settings)}</p>
        </div>
      )}
      {/* Loading and errors are announced politely. */}
      <div className="suggest-status" role="status" aria-live="polite">
        {search.isPending ? "Searching..." : ""}
      </div>
      <div aria-live="polite">
        {failure && <Fallback reason={failure} link={fallback} />}
      </div>
      {data && !failure && (
        <div className="suggest-results">
          <h5 id={resultsHeadingId} ref={resultsHeading} tabIndex={-1} className="suggest-results-heading">
            Suggestions at {application.company}
          </h5>
          {empty ? (
            <Fallback reason={`No suggestions found at ${application.company}.`} link={fallback} />
          ) : (
            <Results data={data} application={application} />
          )}
          <p className="suggest-left">
            {lookupsLeftText(data.remaining, data.periodDays)}
            {data.remaining > 0 && (
              <>
                {" · "}
                <button type="button" className="link-button" disabled={search.isPending} onClick={run}>
                  Search again
                </button>
              </>
            )}
          </p>
        </div>
      )}
    </section>
  );
}

function Fallback({ reason, link }: { reason: string; link: { label: string; url: string } }) {
  return (
    <div className="suggest-fallback">
      <p className="suggest-reason">{reason}</p>
      <a className="suggest-fallback-link" href={link.url} target="_blank" rel="noopener noreferrer">
        {link.label}
        <span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    </div>
  );
}

function Results({ data, application }: { data: PeopleSuggestions; application: ApplicationWithTimeline }) {
  const groups = [
    { name: "Recruiters", people: data.recruiters },
    { name: "Hiring team", people: data.hiringTeam },
    { name: `From ${data.schoolName ?? ""}`, people: data.school },
  ].filter((g) => g.people.length > 0);
  return (
    <>
      {groups.map((group) => (
        <SuggestGroup key={group.name} name={group.name} people={group.people} application={application} />
      ))}
      <div className="suggest-notes">
        {data.smallTeam && <p>Small team: these are likely most of the recruiting and HR people at this company.</p>}
        <p>Profiles can be out of date. Check before you reach out.</p>
      </div>
    </>
  );
}

function SuggestGroup({ name, people, application }: { name: string; people: SuggestedPerson[]; application: ApplicationWithTimeline }) {
  const id = useId();
  return (
    <div className="suggest-group" role="group" aria-labelledby={id}>
      <h6 id={id} className="suggest-group-heading">
        {name}
      </h6>
      <ul className="suggest-list">
        {people.map((person) => (
          <SuggestRow key={person.url} person={person} application={application} />
        ))}
      </ul>
    </div>
  );
}

function SuggestRow({ person, application }: { person: SuggestedPerson; application: ApplicationWithTimeline }) {
  const create = useCreatePerson(application.id);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const already = added || application.people.some((p) => urlKey(p.profileUrl) !== "" && urlKey(p.profileUrl) === urlKey(person.url));

  async function add() {
    setError(null);
    try {
      // The existing Outreach fields only. A profile link must be https.
      await create.mutateAsync({
        name: person.name.slice(0, PERSON_NAME_MAX),
        ...(person.title && { role: person.title.slice(0, PERSON_ROLE_MAX) }),
        ...(person.url.startsWith("https://") && { profileUrl: person.url }),
      });
      setAdded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add this person.");
    }
  }

  return (
    <li className="suggest-row">
      <span className="suggest-initials" aria-hidden="true">
        {initials(person.name)}
      </span>
      <div className="suggest-person">
        <p className="suggest-name">{person.name}</p>
        {/* The company as the person's own profile names it; the title alone without it. */}
        {person.title && <p className="suggest-title">{person.company ? `${person.title} at ${person.company}` : person.title}</p>}
        {person.connection ? (
          <span className="suggest-tag">{person.connection}</span>
        ) : (
          person.recruitsFor && <span className="suggest-tag">Recruits for: {person.recruitsFor}</span>
        )}
        {person.location && <p className="suggest-location">{person.location}</p>}
        <div className="suggest-actions">
          <a className="button-secondary button-small suggest-open" href={person.url} target="_blank" rel="noopener noreferrer">
            {person.linkLabel}
            {/* Browsers add a space before hidden text, so it starts with one. */}
            <span className="visually-hidden"> profile of {person.name} (opens in a new tab)</span>
          </a>
          {already ? (
            <span className="suggest-added">
              Added<span className="visually-hidden"> to Outreach</span>
            </span>
          ) : (
            <button type="button" className="button-secondary button-small suggest-add" disabled={create.isPending} onClick={() => void add()}>
              Add<span className="visually-hidden"> {person.name}</span> to Outreach
            </button>
          )}
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}
