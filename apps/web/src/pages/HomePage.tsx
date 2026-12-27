import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { closingSoon, greetingPart, homeCalendarRange, todayRows } from "@dogear/shared";
import { api } from "../lib/api";
import { useApplications } from "../lib/applications";
import { localDay } from "../lib/dates";
import { greetingText, optBarModel, thingsText, todayLabel } from "../lib/home-view";
import { useMe } from "../lib/me";
import { queryKeys } from "../lib/query";
import { useNow } from "../lib/use-now";
import { ActivityCard } from "./home/ActivityCard";
import { ClosingSoon } from "./home/ClosingSoon";
import { GetStarted } from "./home/GetStarted";
import { OptBarCard, OptPlaceholder } from "./home/OptBarCard";
import { TodayCard } from "./home/TodayCard";
import { AddJobDialog } from "./tracker/AddJobDialog";

// Home: the greeting, Get started (new users), Today, the OPT bar and
// Closing soon. For a new user every card shows its shape instead of hiding.
// It reads what the other pages already load (the job list, the calendar
// range, the authorization data) and derives everything for the user's own
// today. The DOM is in phone order (greeting, Get started, Today, OPT bar,
// Activity, Closing soon); on a wide screen Activity sits beside Today.
export function HomePage() {
  const [adding, setAdding] = useState(false);
  const now = useNow();
  const today = localDay(now);
  const me = useMe();
  const name = me.data?.profile?.name ?? null;
  const authorizationShown = me.data?.profile?.authorizationEnabled === true;

  const applications = useApplications();
  const range = homeCalendarRange(today);
  const calendar = useQuery({
    queryKey: queryKeys.calendarRange(range.from, range.to),
    queryFn: () => api.getCalendar(range.from, range.to),
  });
  // Immigration data is read only while the module is shown.
  const authorization = useQuery({
    queryKey: queryKeys.authorization,
    queryFn: () => api.getAuthorization(),
    enabled: authorizationShown,
  });

  const jobs = applications.data?.applications ?? [];
  const result = useMemo(
    () =>
      todayRows(
        { jobs, interviews: calendar.data?.interviews ?? [], personFollowUps: calendar.data?.personFollowUps ?? [] },
        { now, today, toDay: (iso) => localDay(new Date(iso)) },
      ),
    [jobs, calendar.data, now, today],
  );
  const loading = applications.isPending || calendar.isPending;
  const bar = authorizationShown ? optBarModel(authorization.data, today) : null;
  const hasPeriods = (authorization.data?.periods.length ?? 0) > 0;
  // Get started waits for what decides its steps, so no step flashes in or out.
  const startReady = me.isSuccess && applications.isSuccess && (!authorizationShown || authorization.isSuccess);
  // The OPT placeholder: module shown, its data loaded, and no period ever set up.
  const optPlaceholder = authorizationShown && authorization.isSuccess && !hasPeriods;
  const closing = closingSoon(jobs, today);

  return (
    <div className="home-page">
      {/* No Add job button here: the Get started card has one for new users. */}
      <header className="home-greeting">
        <h1 tabIndex={-1}>{greetingText(greetingPart(now.getHours()), name)}</h1>
        <p className="home-sub">
          {todayLabel(now)}
          {!loading && result.total > 0 && ` · ${thingsText(result.total)}`}
        </p>
      </header>
      <AddJobDialog open={adding} onClose={() => setAdding(false)} />
      {/* Above the grid, so the grid keeps no empty row once it is gone. */}
      {startReady && (
        <GetStarted
          hasJobs={jobs.length > 0}
          showAuthorization={authorizationShown}
          hasPeriods={hasPeriods}
          onAddJob={() => setAdding(true)}
        />
      )}
      <div className="home-grid">
        <TodayCard
          result={result}
          today={today}
          now={now}
          loading={loading}
          failed={applications.isError || calendar.isError}
          noJobs={jobs.length === 0}
        />
        {bar ? <OptBarCard bar={bar} today={today} /> : optPlaceholder && <OptPlaceholder />}
        <ActivityCard />
        <ClosingSoon jobs={closing} now={now} />
      </div>
    </div>
  );
}
