import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { queryKeys } from "../lib/query";
import { PageHeader } from "../layout/PageHeader";

// 6a: proves the shell, the fetch wrapper, and the data cache work together.
// 6b replaces the list with the table view and adds "Add job".
export function TrackerPage() {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: queryKeys.applications,
    queryFn: api.listApplications,
  });

  return (
    <>
      <PageHeader title="Tracker" />
      {isPending && (
        <p className="muted" role="status">
          Loading your jobs…
        </p>
      )}
      {isError && (
        <div className="panel" role="alert">
          <p>Could not load your jobs. {error.message}</p>
          <button type="button" className="button-secondary" onClick={() => refetch()}>
            Try again
          </button>
        </div>
      )}
      {data && data.applications.length === 0 && (
        <div className="panel">
          <p>No jobs yet. Your applications will show up here.</p>
        </div>
      )}
      {data && data.applications.length > 0 && (
        <div className="panel">
          <p className="muted">
            {data.applications.length} {data.applications.length === 1 ? "job" : "jobs"}
          </p>
          <ul className="plain-list">
            {data.applications.map((a) => (
              <li key={a.id}>
                <strong>{a.roleTitle}</strong> · {a.company} · {a.currentStatus}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
