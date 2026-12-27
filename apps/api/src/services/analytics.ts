import { sql } from "drizzle-orm";
import type { AnalyticsSummary } from "@dogear/shared";
import type { Db } from "../db/client";

// The Analytics page's counts, computed in SQL (no job is loaded), every
// part filtered by the user id from the token. Counts only.
//
// Definitions (from status_events history):
// - ever applied: an "applied" event, or current status Applied, Screen,
//   Interview or Offer.
// - reached a screen or later: a Screen, Interview or Offer event, or
//   current status one of those. Closed jobs that had those events count.
// - reached an interview or later: ever applied, and an Interview or Offer
//   event or current status Interview or Offer.
// - applied with a person: ever applied and at least one linked person.
export async function getAnalyticsSummary(db: Db, userId: string): Promise<AnalyticsSummary> {
  const rows = await db.execute<Record<string, number>>(sql`
    with jobs as (
      select
        a.current_status,
        a.opt_fit,
        a.sponsorship,
        exists (select 1 from status_events e where e.application_id = a.id and e.status = 'applied') as had_applied,
        exists (select 1 from status_events e where e.application_id = a.id and e.status in ('screen', 'interview', 'offer')) as had_screen,
        exists (select 1 from status_events e where e.application_id = a.id and e.status in ('interview', 'offer')) as had_interview,
        exists (select 1 from outreach_links l where l.application_id = a.id) as has_person
      from applications a
      where a.user_id = ${userId}
    ),
    flags as (
      select
        *,
        (had_applied or current_status in ('applied', 'screen', 'interview', 'offer')) as ever_applied,
        (had_screen or current_status in ('screen', 'interview', 'offer')) as reached,
        (had_interview or current_status in ('interview', 'offer')) as reached_interview
      from jobs
    )
    select
      count(*) filter (where current_status = 'saved')::int as saved,
      count(*) filter (where current_status = 'applied')::int as applied,
      count(*) filter (where current_status = 'screen')::int as screen,
      count(*) filter (where current_status = 'interview')::int as interview,
      count(*) filter (where current_status = 'offer')::int as offer,
      count(*) filter (where current_status = 'closed')::int as closed,
      count(*) filter (where ever_applied)::int as ever_applied,
      count(*) filter (where reached)::int as reached,
      count(*) filter (where ever_applied and reached_interview)::int as reached_interview,
      count(*) filter (where ever_applied and has_person)::int as applied_with_person,
      count(*) filter (where opt_fit = 'yes')::int as opt_yes,
      count(*) filter (where opt_fit = 'no')::int as opt_no,
      count(*) filter (where opt_fit = 'unknown')::int as opt_unknown,
      count(*) filter (where sponsorship = 'yes')::int as sp_yes,
      count(*) filter (where sponsorship = 'no')::int as sp_no,
      count(*) filter (where sponsorship = 'unknown')::int as sp_unknown,
      (select count(*)::int from outreach_people p where p.user_id = ${userId}) as people,
      (select count(*)::int from outreach_touches t join outreach_people p on p.id = t.person_id where p.user_id = ${userId}) as touches
    from flags
  `);
  const r = rows[0]!;
  return {
    byStatus: { saved: r.saved!, applied: r.applied!, screen: r.screen!, interview: r.interview!, offer: r.offer!, closed: r.closed! },
    everApplied: r.ever_applied!,
    reachedScreenOrLater: r.reached!,
    reachedInterviewOrLater: r.reached_interview!,
    people: r.people!,
    touches: r.touches!,
    appliedWithPerson: r.applied_with_person!,
    optFit: { yes: r.opt_yes!, no: r.opt_no!, unknown: r.opt_unknown! },
    sponsorship: { yes: r.sp_yes!, no: r.sp_no!, unknown: r.sp_unknown! },
  };
}
