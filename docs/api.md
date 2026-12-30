# API reference

Fastify app in `apps/api`. Request schemas and response types live in `packages/shared/src/applications.ts`; this file summarizes them. Keep it in sync when routes change.

## Basics
- Dev: the API listens on `127.0.0.1:3000` and uses the local Supabase stack (`apps/api/.env.localdev`). `SUPABASE_URL` must be https, except http on `localhost` or `127.0.0.1`. The web app calls it through the Vite proxy at `/api/...` (the proxy strips `/api`).
- Production (Render, `render.yaml`; README → Deploying): listens on `PORT` (set by the host) and `0.0.0.0` unless `HOST` is set. With `NODE_ENV=production` it refuses to start, listing the variable names (never values), unless `SUPABASE_URL` is https, `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `WEB_ORIGINS` (https origins) are set, and `TRUST_PROXY=true`. The production web app calls the API at `VITE_API_URL` (cross-origin, allowed by `WEB_ORIGINS`). Migrations never run on deploy: `pnpm --filter @dogear/api db:migrate:production`, on purpose.
- JSON in and out. Field names are camelCase.
- Timestamps are ISO 8601 strings in UTC (`2026-12-10T15:00:00.000Z`). Input timestamps must include an offset (`Z` or `-05:00`).
- Calendar days (`nextFollowUpOn`) are `YYYY-MM-DD` strings, never timestamps.
- Only send `Content-Type: application/json` when there is a body. A bodyless request (for example `DELETE`) with that header is rejected with 400.
- **Rate limits** (`@fastify/rate-limit`, in memory: they reset when the API restarts, and each instance counts on its own): 120 requests a minute per user on protected routes, per client address on public ones; `POST /applications/:id/people-suggestions` 5 a minute per user (on top of the lookup limit); `DELETE /account` 3 an hour per user. Over a limit: `429 rate_limited` with a `Retry-After` header. `RATE_LIMIT_MULTIPLIER` raises them for automated tests only: it is ignored when `NODE_ENV` is production (with one warning line at startup if it is set). The web app and the extension show "Too many requests. Wait a moment and try again."
- **Client address:** `X-Forwarded-For` is trusted only with `TRUST_PROXY=true` (behind the host's proxy), so it cannot be faked when the API is reached directly.
- **CORS:** browsers may call the API only from the origins in `WEB_ORIGINS` (comma-separated, e.g. `https://dogear.app`; no credentials, headers `authorization` and `content-type`). Unset: no cross-origin access at all. In dev the web app goes through the Vite proxy (same origin), and the extension's pages need no CORS for the hosts in its permissions.

## Auth
Every route except `/health` needs `Authorization: Bearer <Supabase access token>`.
- Verified locally with jose against the project's JWKS (`/auth/v1/.well-known/jwks.json`): ES256 only, issuer `<SUPABASE_URL>/auth/v1`, audience `authenticated`, not expired, `sub` must be a UUID.
- The user id comes only from the token's `sub`. Request bodies never carry a user id; strict schemas reject one.
- Any failure is the same `401 unauthorized`, with no reason given.
- The first authenticated request creates the user's `profiles` row (`ON CONFLICT DO NOTHING`).
- Authorization and cookie headers are redacted from logs.
- Logs never contain user data. Each response writes one line: the method, the route pattern (`/applications/:id`, never the real URL), the status and the time in ms. No IP address, query string, path value, header, body, user id or email (Fastify's own request logging, which writes the IP and the full URL, is off; the rate limit reads the client address in memory only). Errors are logged by shape only: type, Postgres error code, constraint/table/column names, and stack frames. Messages, query parameters and Postgres details are dropped, because they can repeat what the user typed.

## Errors
Every error has one shape:
```json
{ "error": { "code": "invalid_input", "message": "Some fields are missing or invalid.",
             "fields": [{ "path": "jobUrl", "message": "Use a link that starts with http:// or https://." }] } }
```
`fields` appears only on validation errors.

| Status | code | When |
|---|---|---|
| 400 | `invalid_input` | Body or query fails validation, including unknown fields (`userId`) and an empty PATCH body |
| 400 | `bad_request` | Body cannot be read (malformed JSON, JSON content type with no body) |
| 401 | `unauthorized` | Missing or invalid token |
| 404 | `not_found` | No such route, or an application that does not exist, belongs to another user, or has a malformed id. These are indistinguishable on purpose |
| 409 | `already_in_status` | Status change to the current status with neither a note nor a close reason. A safety net: the web app never sends this |
| 409 | `last_event` | Deleting the only timeline entry of an application |
| 409 | `too_many_interviews` | Adding a 51st interview to an application |
| 409 | `too_many_urls` | Adding an 11th extra address to a job (Chrome extension) |
| 429 | `lookup_limit` | Suggest people past the lookup limit (`PEOPLE_LOOKUP_LIMIT` per `PEOPLE_LOOKUP_PERIOD_DAYS`, default 10 a day): "You've used your 10 suggestions for today. Try again later." ("this month" for 30 days, "these N days" otherwise) |
| 502 | `suggestions_unavailable` | The people-search provider failed or took longer than 8 seconds. Its own error text is never passed on |
| 503 | `suggestions_unavailable` | Suggest people is off (no `EXA_API_KEY`) or the monthly safety cap is reached |
| 409 | `too_many_people` | Adding a 51st person to a job, or a 501st person to your account (Outreach) |
| 409 | `too_many_touches` | Adding a 51st entry to a person's history (Outreach) |
| 409 | `already_on_job` | Linking someone who is already on this job ("Dana Whitfield is already on this job.") |
| 409 | `period_overlap` | An OPT, STEM OPT or pre-completion OPT period (created or edited) would share a day with another period of those types |
| 409 | `too_many_periods` | Adding a 21st authorization period |
| 409 | `too_many_jobs` | Adding a 51st job to a period |
| 409 | `too_many_events` | Adding a 501st calendar event |
| 409 | `too_many_categories` | Adding an 11th own calendar category (built-ins not counted) |
| 409 | `category_exists` | A calendar category name already used by the caller, ignoring case, including the built-in names (Interviews, Follow-ups, Authorization dates) |
| 409 | `builtin_category` | Deleting a built-in calendar category |
| 422 | `period_too_long` | An OPT or pre-completion OPT period longer than 24 months, or a STEM OPT period longer than 36 (calendar months; exactly 24 or 36 is fine), on create or edit. An app choice, not a government rule: "That's longer than any OPT period we know of. Check the dates on your EAD card." (with the real type, "pre-completion OPT" in lower case). CPT and Other have no length limit |
| 422 | `job_outside_period` | A job (created or edited) shares no day with its period. The message names the period: "These dates are outside your OPT period (Dec 22, 2025 – Dec 21, 2026). Pick dates inside it." |
| 429 | `rate_limited` | Too many requests ("Too many requests. Wait a moment and try again."), with a `Retry-After` header: see Rate limits under Basics |
| 502 | `unavailable` | `DELETE /account`: Supabase's admin API failed or timed out. Its own error text is never passed on |
| 503 | `unavailable` | `DELETE /account`: no `SUPABASE_SERVICE_ROLE_KEY` on the API ("Account deletion isn't available right now.") |
| 500 | `internal` | Server bug. Details are logged, never returned |

## Routes

### `GET /health`
Public. `200 { "status": "ok" }`: the process is up.

### `GET /health/ready`
Public. Also runs one trivial database query (3-second timeout): `200 { "status": "ok" }`, or `503 { "status": "unavailable" }`. Neither health route returns versions, environment values or anything about users.

### `DELETE /account`
Delete my account (Settings → Account). Deletes the caller's Supabase auth user with the admin API (the service role key, `SUPABASE_SERVICE_ROLE_KEY`, read only by the API and sent only to Supabase); every row of theirs goes with it by cascade: `profiles` references `auth.users` ON DELETE CASCADE, and every user-owned table cascades from `profiles`, directly or through `applications`, `outreach_people` or `authorization_periods` (audited table by table; an automated test fills every table for a throwaway user, deletes it and finds nothing left). Strict empty body (none, or `{}`); any key is `400`. The user comes only from the token.
- `204` with no body. No key: `503 unavailable`; an admin API failure or timeout: `502 unavailable`. At most 3 per hour per user (`429 rate_limited`).
- The access token stays unexpired, but its user is gone: any later request with it is `401`.
- Logged as the event "account deleted" only: no id, no email.
- The web app re-confirms who you are before calling it (the password, checked with Supabase, for a password sign-in; the typed email address for a Google-only account), then signs out on that device, clears browser storage and shows the public `/account-deleted` page. The API trusts only the token.

### `GET /me`
`200 { id, email, profile: { name, school, targetRoles, authorizationEnabled, createdAt }, peopleLookups: { limit, periodDays } }`. `id` and `email` come from the token; `peopleLookups` is Suggest people's lookup limit in force (from the API's settings), so the web app can word its help before the first search.

### `PATCH /me`
Strict body with at least one of these keys; only the keys sent change:

| Field | Rule |
|---|---|
| `authorizationEnabled` | boolean. Hides or shows the Authorization module ("This does not apply to me", its Undo, "Show it again"). Hiding never deletes authorization data |
| `name` | "Your name" in Settings: trimmed, 1–80 characters, or `null` to clear it. Outreach message templates sign off with it ("[Your name]" when empty). Never logged |
| `school` | "School" in Settings: trimmed, up to 100 characters; `null` or blank clears it. Suggest people's school search (the "From <School>" group) uses it. Never logged |

An empty body is `400`. `200` with the same shape as `GET /me`.

### `POST /applications`
Create an application and its first status event in one transaction.

| Field | Rule |
|---|---|
| `company`, `roleTitle` | required, trimmed, 1–200 characters |
| `jobUrl` | optional or null; `http:`/`https:` only, up to 2048 characters |
| `source` | optional or null; `referral`, `cold_apply`, `recruiter` |
| `status` | optional, default `saved`; any status |
| `occurredAt` | optional, when that first status happened; default now; at most 5 minutes in the future |
| `nextFollowUpOn` | optional or null; `YYYY-MM-DD` |
| `notes` | optional or null; up to 5000 characters |
| `closesOn` | optional or null; `YYYY-MM-DD`. The posting's closing date, a calendar day like `nextFollowUpOn` |
| `optFit`, `sponsorship` | optional; `yes`, `no` or `unknown` (the default). The user's own answers to "Open to OPT or STEM OPT?" and "Visa sponsorship?", never a fact about the company. `null` is 400 |
| `workAuthNote` | optional or null; trimmed, up to 500 characters; blank counts as none. Never logged |
| `linkedinCompanyUrl` | optional or null; the company's LinkedIn page, `http(s)` on `linkedin.com` or a real subdomain, path `/company/<slug>`; stored normalized as `https://www.linkedin.com/company/<slug>/` (subpages, query and fragment dropped); blank counts as none. Anything else is 400 ("Use the company's LinkedIn page, like https://www.linkedin.com/company/acme."). A CHECK (`applications_linkedin_company_url_shape`) holds the stored form. The extension sends it when it read the link on a LinkedIn job page |
| `nextInterview` | optional; an interview object (same rules as `POST .../interviews`); **only when `status` is `screen` or `interview`** (400 otherwise). Created in the same transaction |
| `via` | optional, default `manual`; `manual` or `extension` (the Chrome extension). Written on the first status event. `email` is refused (400): only the server's Gmail parser may use it. A label only, never used for access |

`201` with an `Application`.

### `POST /applications/match`
Chrome extension: is the page the user is on a job they already saved? A POST so the page's link travels in the body, never in a URL or a log line. Reads only the caller's applications.

| Field | Rule |
|---|---|
| `url` | required; `http:`/`https:` only, up to 2048 characters |
| `company`, `roleTitle` | optional; trimmed, up to 200 characters (empty is allowed and means unknown) |

`200 { match: { kind: "link" | "similar", application: Application } | null }`.
- `link`: a saved job's `jobUrl` has the same match key as `url` (`cleanJobUrl` in `packages/shared` `job-match.ts`: https, no `www.`, no fragment or trailing slash, no tracking parameters, the rest sorted; LinkedIn, Indeed, Greenhouse, Lever, Workday and Handshake have site rules). Several such jobs: the newest created.
- `similar`: no link match, both `company` and `roleTitle` sent, and exactly one saved job has the same company (equal after normalizing: case, accents, punctuation, endings like Inc or LLC) and a close title (`titleCloseness` at least 0.8, level words such as Senior or II equal). Two equally close jobs: `null`. The client must ask the user before linking it.
- Nothing is stored: keys are computed at request time, so changing a rule leaves nothing stale.
- A job's extra addresses (below) count as its link: a page whose key equals one of them is a `link` match.

### `POST /applications/:id/urls`
Chrome extension: remember another address for a job (an apply form on another address or site, often reached from the posting), so the page is recognized next time. A POST so the address travels in the body. Strict body `{ url }`: `http:`/`https:` only, up to 2048 characters (anything else, or any other key, is 400).
- Saved tidied (`tidyJobUrl`: no fragment or tracking parameters). Skipped when its match key (`cleanJobUrl`: https, no `www.`, no fragment, tracking parameters or trailing slash) is already the job's link or one of its addresses.
- At most 10 per job (`JOB_EXTRA_URLS_MAX`): the 11th is `409 too_many_urls`. The row is locked while counting, and a CHECK (`applications_extra_urls_max`) holds it in the database.
- `200 { urls: string[] }`: the job's extra addresses. They are never part of the `Application` shape and are never logged. Another user's job, an unknown or a malformed id is `404`.

### `GET /applications?limit=200&cursor=…&status=…`
The user's applications, one page at a time, **newest created first** (`createdAt` desc, then `id` desc). `limit`: 1–500, default 200. `cursor`: the previous page's `nextCursor`; omit it for the first page. `status` (optional, one of the statuses; anything else is 400): only jobs at that current status (the extension's "Is this one of your saved jobs?" reads `status=saved`).

`200 { applications: ApplicationListItem[], hasMore: boolean, nextCursor: string | null }`. `ApplicationListItem` is an `Application` plus three derived fields: `lastActivityAt` (the latest status event's `occurredAt`), `nextInterview` (`{ scheduledAt, type }` of the earliest interview after now, or null) and `peopleCount` (how many Outreach people are linked to the job).

- Pages follow creation order because it never changes: activity on a job between page requests cannot move it across the cursor, so walking `nextCursor` to the end sees every job exactly once. (Paging by last activity could skip a job that gained activity mid-walk.)
- The cursor is opaque: base64url JSON holding the last row's `created_at` as Postgres text (microsecond precision; a JS `Date` would round to milliseconds and could skip rows) and its `id`. A malformed cursor is `400` (`fields: [{ path: "cursor" }]`).
- Clients sort for display. The web app loads every page (up to 5,000 jobs) and sorts by `lastActivityAt`, then `createdAt`, then `id`, newest first.

The "no reply" flag is not an API field: compute it with `isNoReply` from `packages/shared`.

### `GET /applications/:id`
`200` with an `ApplicationWithTimeline`: an `Application` plus `timeline: StatusEvent[]`, oldest first (by `occurredAt`, then `createdAt`), `interviews: Interview[]`, earliest first, and `people: OutreachPerson[]`, first added first. `404` if not found or not yours.

### `PATCH /applications/:id/status`
Change status: locks the row, inserts a status event, and recomputes `currentStatus`, in one transaction. **The current status is the most recently recorded event's** (`createdAt`, then `occurredAt`, then `id`), so a move always becomes current, whatever `occurredAt` it is given (including moving back to `saved` with a past date). `occurredAt` only places the entry in the timeline.

| Field | Rule |
|---|---|
| `status` | required |
| `occurredAt` | optional; default the time of the insert; at most 5 minutes in the future |
| `note` | optional or null; up to 1000 characters; blank counts as none |
| `closeReason` | optional or null; `rejected`, `withdrawn`, `offer_declined`, `no_response` (shown as "Never heard back"), `other`; **only when `status` is `closed`** (400 otherwise; a database CHECK enforces it too). Not accepted on create |
| `via` | optional, default `manual`; `manual` or `extension`, written on the new status event (`email` is 400) |

`200` with the updated `ApplicationWithTimeline`. `409 already_in_status` when `status` equals the current status and there is neither a note nor a close reason (with either, the event is recorded, e.g. to add or correct why it closed). `404` if not found or not yours.

### `PATCH /applications/:id/events/:eventId`
Edit a timeline entry. Allowlist: `occurredAt` (not more than 5 minutes in the future) and `note` (up to 1000 characters; `null` or blank clears it). `status`, `closeReason`, and `via` are not editable (strict body: 400). An empty body is `400`.

### `DELETE /applications/:id/events/:eventId`
Remove a timeline entry. `409 last_event` if it is the application's only entry.

Both run in one transaction: lock the application row filtered by the caller (`SELECT … FOR UPDATE`; no row → `404`), change the event filtered by that application (another application's event → `404`), then recompute `currentStatus` from the most recently recorded remaining event and refresh `updatedAt`. So editing any entry's date never changes the status; deleting the most recently recorded entry reverts to the one recorded before it; deleting any other entry leaves the status alone. Both return `200` with the updated `ApplicationWithTimeline`.

### `PATCH /applications/:id`
Edit fields. Allowlist only: `company`, `roleTitle`, `jobUrl`, `source`, `nextFollowUpOn`, `closesOn`, `notes`, `optFit`, `sponsorship`, `workAuthNote`, `linkedinCompanyUrl`, with the same rules as create.
- A missing key leaves the field unchanged; `null` clears an optional field. `company` and `roleTitle` cannot be cleared, and neither can `optFit` or `sponsorship` (`null` is 400; send `unknown`).
- An empty body is `400`.
- `currentStatus` or `status` is `400` with a pointer to the status route; status only changes through `/status` so every change has an event.
- `updatedAt` is refreshed.

`200` with the updated `Application`. `404` if not found or not yours.

### `DELETE /applications/:id`
Hard delete; the timeline, interviews and Outreach links are removed by `ON DELETE CASCADE`, and in the same transaction the people it leaves with no job (and their touches) are deleted. People linked to another job stay. `204` with no body. `404` if not found, not yours, or already deleted.

### `POST /applications/:id/people-suggestions`
Suggest people (Find people, in the job drawer). Searches public profiles with the people-search provider (Exa, server-side only) and returns three groups. Strict empty body: no body, or `{}`; any key is `400`. The application must be the caller's (`404` otherwise, including a malformed id; nothing is counted).

- **Searches:** built on the server from stored data only (`buildSuggestQueries` in `packages/shared` `outreach/people-suggest.ts`): the company without its legal ending (Inc, LLC, Co, Corp, Ltd), the title's role family (no level words or numerals, plural) and team words (only after a comma or dash), the job type from the title (internship, new grad or experienced), and the caller's School. Two searches per lookup (recruiters, hiring team), plus a school search only when a School is saved. Each: category `people`, type `auto`, 5 results with highlights, an 8-second timeout. Only the company name, role words and school name leave Dogear.
- **Filtering and ranking** (`rankPeopleSuggestions`, same file): a person needs a current work entry (no end date) at the company, compared tolerantly ("Unverferth Mfg" matches "Unverferth Manufacturing Co., Inc."); others are hidden and counted in `hiddenCount` (returned, not shown in the web app). Recruiters (title with recruiter, talent, sourcer, staffing, HR, human resources, people operations, early careers, campus or university; up to 5; early-talent recruiters first for internships and new grad jobs, technical recruiters for the role family first otherwise); hiring team (manager, director, head or lead and not recruiting; up to 3; the team words and role family first); the school group (up to 3; needs an education entry naming the school, "Studied at <School>", or else a work entry there, "Worked at <School>"). A headline naming another company moves a person to the bottom of their group. Everyone else is dropped. Deduped by profile address; no http(s) address, no row.
- **Limits:** `PEOPLE_LOOKUP_LIMIT` lookups (default 10) per user per rolling `PEOPLE_LOOKUP_PERIOD_DAYS` days (default 1; 30 reads as "monthly"), `429 lookup_limit`; a lookup counts once however many searches it runs, and counts once it passes the limits, even if the provider then fails. A global safety cap per calendar month across all users, `EXA_MONTHLY_LOOKUP_CAP` (default 1000), gives `503 suggestions_unavailable`. Counted with the caller's profile row locked (table `people_lookups`).
- **Unavailable:** no `EXA_API_KEY` gives `503 suggestions_unavailable`; a provider failure or timeout gives `502 suggestions_unavailable`.
- **Privacy:** nothing about the people returned is stored or logged. The log line has counts, status, duration and the provider's reported cost only.

`200 { recruiters: Person[], hiringTeam: Person[], school: Person[], schoolName?, hiddenCount, smallTeam, limit, periodDays, remaining }` with `Person = { name, title, company?, location?, url, linkLabel, recruitsFor?, connection? }`. `company` is the company as the person's own matching work entry names it (not the name saved on the job); omitted when missing. `linkLabel` is "LinkedIn" for linkedin.com/in/ addresses, else the host. `recruitsFor` only when the person's own title or headline says it (at most 40 characters). `smallTeam` is true below 5 recruiting/HR people. `limit` and `periodDays` are the lookup limit in force, `remaining` what is left of it. `schoolName` only with a School. Validated by `peopleSuggestionsSchema`; no raw provider field is ever returned.

Tests and Chrome checks use a fake provider, chosen only by `PEOPLE_PROVIDER=fake` and ignored when `NODE_ENV` is production; the API tests blank `EXA_API_KEY`.

### `GET /activity`
Home's Activity chart. Timestamps only, the caller's only (every query filters by the token's user id; events and interviews through their application). No query: any key (`userId`, say) is `400`.

`200 { jobs: { createdAt, firstEventAt, appliedAt: string[] }[], interviews: string[] }`:
- `jobs`: one per job, oldest created first, with no id or anything else about it: when it was added, its earliest status event's `occurredAt`, and the `occurredAt` of every `applied` event (oldest first).
- `interviews`: `scheduledAt` of the caller's interviews up to now (never future ones), oldest first.

The client buckets them in its own days with `activitySeries` in `packages/shared` `activity.ts`: Saved = each job once, on the day of its earliest event or creation; Applied = each job's earliest applied event; Interviews = interviews up to now. Week = Monday to Sunday, cut at today; Month = Monday-to-Sunday weeks inside the month, cut at its edges; All = one point per calendar month since the first activity. Nothing is stored.

### `GET /analytics/summary`
The Analytics page. Counts only (no ids, titles or anything else about a job), the caller's only, computed in SQL with every part filtered by the token's user id. No query: any key (`userId`, say) is `400`.

`200 { byStatus: { saved, applied, screen, interview, offer, closed }, everApplied, reachedScreenOrLater, reachedInterviewOrLater, people, touches, appliedWithPerson, optFit: { yes, no, unknown }, sponsorship: { yes, no, unknown } }`, all whole numbers:
- `byStatus`: jobs by current status.
- `everApplied`: jobs with an `applied` status event, or whose current status is Applied, Screen, Interview or Offer.
- `reachedScreenOrLater`: jobs with a Screen, Interview or Offer event, or whose current status is one of those. A closed job that had one counts.
- `reachedInterviewOrLater`: jobs that ever applied (as above) and have an Interview or Offer event, or whose current status is Interview or Offer. A closed job that had one counts.
- `people`: Outreach people; `touches`: their logged touches (connection requests, messages, emails and calls).
- `appliedWithPerson`: jobs that ever applied (as above) and have at least one linked person.
- `optFit`, `sponsorship`: jobs by the user's own answer.

### Interviews
Scheduled interviews belong to an application. They are separate from status events: adding one does not change the status, does not create a timeline entry, and does not count as activity for `lastActivityAt`.

Every interview route checks, in the same statement as the read or write, that the interview belongs to the application in the URL **and** the application belongs to the caller. Anything else (another user's, another application's, unknown, malformed id) is the same `404`.

#### `POST /applications/:id/interviews`
| Field | Rule |
|---|---|
| `scheduledAt` | required; ISO timestamp with offset; past is allowed; at most 2 calendar years from now |
| `type` | optional, default `other`; `phone_screen`, `technical`, `behavioral`, `onsite`, `final`, `other` |
| `durationMinutes` | optional or null; integer 5–600 (a database CHECK enforces the range too) |
| `linkOrLocation` | optional or null; trimmed, up to 2048 characters; free text (a meeting link or an address) |
| `notes` | optional or null; up to 5000 characters |

`201` with an `Interview`. `409 too_many_interviews` when the application already has 50 (the count runs with the application row locked, so concurrent adds cannot exceed it).

#### `PATCH /applications/:id/interviews/:interviewId`
Same fields, all optional. A missing key leaves the field unchanged; `null` clears `durationMinutes`, `linkOrLocation`, or `notes`; `scheduledAt` and `type` cannot be cleared. An empty body is `400`. `updatedAt` is refreshed. `200` with the updated `Interview`.

#### `DELETE /applications/:id/interviews/:interviewId`
`204` with no body; `404` the second time.

### Outreach
People contacted about a job (recruiters, team members, hiring managers). Fully manual. A person belongs to the caller and can be linked to several of their jobs. Kept minimal: name, role, an https profile link, a short note and a status; no emails or phone numbers (strict bodies refuse them). Owner-only: people are filtered by the caller, links through both the job and the person in the same statement; anything else is the same `404`. Names, roles, links and notes are never logged. People writes lock the caller's profile row, so the caps cannot be raced.

#### `POST /applications/:id/people`
| Field | Rule |
|---|---|
| `name` | required, trimmed, 1–120 characters |
| `role` | optional or null; up to 120 |
| `profileUrl` | optional or null; `https:` only, up to 2048 |
| `note` | optional or null; up to 500 |
| `status` | optional, default `to_contact`; `to_contact`, `messaged`, `replied`, `no_reply` |

Creates the person and links them to the job. `201` with an `OutreachPerson`. `409 too_many_people` past 50 people on the job or 500 people in the account.

**Someone already added:** the body `{ personId }` (strict: nothing else with it) links one of the caller's existing people to this job too; no new person is created. `201` with the `OutreachPerson` (its `jobCount` grows). Another user's person, an unknown person or another user's job is `404`; a person already on this job is `409 already_on_job`; the job's cap of 50 counts linked people too (`409 too_many_people`, raced safely under the same profile lock). The per-user cap is unaffected (no new person).

#### `GET /people?company=`
The caller's people, for "Someone you already added": `200 { people: KnownPerson[] }` with `{ id, name, role, companies, atCompany }`. `companies` are the companies of the jobs they are linked to; `atCompany` is true when one of them is the same company as `company` after normalizing (case, punctuation, endings like Inc). Those come first, then by name. `company` is optional (trimmed, up to 200); unknown query keys are `400`. At most 500 rows (the per-user cap). Names are never logged.

#### `PATCH /people/:id`
Same fields, all optional, plus `followUpOn` (`YYYY-MM-DD` or `null`): a date set here is set by hand (`followUpSuggested` becomes false); `null` clears it. `null` also clears `role`, `profileUrl` and `note`; the name cannot be cleared. Moving to `replied` or `no_reply` clears the follow-up date. An empty body is `400`. `200` with the `OutreachPerson`. Mark done in the Calendar is `{ followUpOn: null }`.

#### `POST /people/:id/touches`
Log what you did to reach someone (their history).

| Field | Rule |
|---|---|
| `kind` | required; `connection_request`, `message`, `email`, `call` |
| `occurredOn` | required, `YYYY-MM-DD`; not in the future (the server allows up to tomorrow in UTC for time zones ahead of it; the web app checks the user's own today) |
| `replied` | optional, default `false`; "They replied" |
| `note` | optional or null; up to 500 |
| `followUpOn` | optional; `YYYY-MM-DD` or `null`. Sent only when the user changed the suggested date in the dialog: it then counts as set by hand; `null` leaves none |

One transaction, with the person row locked (proves ownership; concurrent adds wait, so the cap cannot be raced): insert the touch, then apply the shared rules (`touchOutcome` in `packages/shared` `outreach/rules.ts`):
- Status: `replied: true` moves the person to `replied`; any other touch moves `to_contact` or `no_reply` to `messaged`; `replied` never moves back on its own.
- Follow-up date: cleared when the person is now `replied`; else the date sent, if any (set by hand); else a date set by hand earlier is kept; else `occurredOn` plus 4 business days (Saturdays and Sundays skipped, no holidays), marked suggested.

If any step fails, nothing is kept. `201` with the `OutreachPerson` (touches oldest first). `409 too_many_touches` past 50.

#### `PATCH /people/:id/touches/:touchId`
`kind`, `occurredOn`, `replied`, `note` (null clears), all optional; an empty body is `400`. Edits change the touch only, never the person's status or follow-up date. `200` with the `OutreachPerson`.

#### `DELETE /people/:id/touches/:touchId`
`204`; the status and follow-up date stay. `404` the second time, or for a touch of another person.

#### `DELETE /applications/:id/people/:personId`
Removes the person from the job. If no other job uses them, the person and their history are deleted in the same transaction. `204`; `404` for a person not on this job.

### Work authorization
Immigration data. Owner-only: every route filters by the caller (jobs through their period, in the same statement), anything else is the same `404`, and nothing from these routes is logged beyond the method, route pattern, status and timing. Limits (90, 150, the 20-hour rule) are not stored or accepted: they live in `packages/shared` `authorization/rules.ts`. Unemployment days are never returned: the client derives them for its own "today".

Dates are calendar days (`YYYY-MM-DD`), real dates between `2000-01-01` and `2100-12-31`; an end date (when set) is on or after the start. On a PATCH that sends only one date, the merged values are checked (`400` on `endDate`).

**OPT, STEM OPT and pre-completion OPT periods may not overlap each other** (`409 period_overlap`), on create and on every edit (dates, clearing the end date, or changing the type): "These dates overlap your pre-completion OPT period (Jun 1, 2026 to Aug 31, 2026). OPT periods cannot overlap, including pre-completion OPT and STEM OPT." An open end date runs forever, so it overlaps every later period of those types; the message says which period clashes and, for an open end, which end date to set. A rejected edit changes nothing. CPT and Other periods may overlap anything. Period writes lock the user's profile row, so two overlapping periods sent at once cannot both be saved.

#### `GET /authorization`
`200 { enabled, setup, periods: AuthorizationPeriodWithJobs[] }`: periods by `startDate`, each with `jobs` by `startDate`. `enabled` is `profiles.authorization_enabled`. `setup` is the first-visit answers (`AuthorizationSetup`) or `null` until they are answered or skipped.

#### `PUT /authorization/setup`
Saves the first-visit setup answers, one row per user, chosen by the token (there is no id in the URL). Strict body, one of:

| Body | Notes |
|---|---|
| `{ skipped: true }` | Clears any answers and records the skip |
| `{ situation: "student" \| "graduated_not_applied", programEndDate }` | `programEndDate` is a date or `null` ("I don't know it yet"); it must be sent |
| `{ situation: "applied_waiting", programEndDate, requestedStartDate }` | Each a date or `null` |
| `{ situation: "have_ead" \| "on_stem" \| "not_sure" }` | No dates (EAD dates go in an OPT period) |

Every column is written each time, so switching situation clears the dates the new one does not use, and answering clears a skip. `200` with the `AuthorizationSetup`. Dates follow the same range rules as periods. The derived dates (filing window, the earlier date to aim for, the later date) are computed on the client with `packages/shared` and never stored.

#### `POST /authorization/periods`
| Field | Rule |
|---|---|
| `type` | required; `opt`, `stem_opt`, `cpt`, `other`, `pre_completion_opt` |
| `startDate` | required |
| `endDate` | optional or null (not known yet) |
| `note` | optional or null; up to 2000 characters; blank counts as none |
| `employer` | **CPT only, required for CPT** ("Enter the employer."); trimmed, 1–200 characters |
| `workSchedule` | `full_time` or `part_time`; **CPT and pre-completion OPT only, required for them** ("Choose full-time or part-time.") |
| `priorUnemploymentDays` | optional or null; integer 0–90; **STEM OPT periods only** (400 otherwise; database CHECKs too). The unemployment days used before this STEM period, as the user typed them. Used only when no OPT period is paired with it; unknown (null) is never treated as 0 |

For CPT, `endDate` is required ("Enter the end date."). `201` with the period and `jobs: []`. `409 too_many_periods` past 20 per user, `409 period_overlap`.

#### `PATCH /authorization/periods/:id`
Same fields, all optional; `null` clears `endDate`, `note` and `priorUnemploymentDays`. `type` can change only while the period has no jobs (`400` on `type`). `priorUnemploymentDays` is checked against the type the period will have (`400` on that field if not STEM OPT); changing a STEM OPT period to another type clears it. `employer` and `workSchedule` can be set or changed (checked against the type the period will have) but never cleared (`null` is `400`), and a CPT end date cannot be cleared. A CPT period saved before these fields existed keeps its nulls until they are set. A type change drops what the new type cannot have; changing into CPT needs `employer`, `workSchedule` and an end date, into pre-completion OPT needs `workSchedule`. An empty body is `400`. `200` with the period (without jobs).

#### `DELETE /authorization/periods/:id`
`204`; its jobs go too (`ON DELETE CASCADE`). `404` the second time.

#### `DELETE /authorization`
Deletes all of the caller's periods, jobs and setup answers, in one transaction. `204`, also when there was nothing. Does not change `authorizationEnabled`.

#### `POST /authorization/periods/:id/jobs`
| Field | Rule |
|---|---|
| `employer` | required, trimmed, 1–200 characters |
| `jobTitle` | optional or null; up to 200; blank counts as none |
| `startDate` | required |
| `endDate` | optional or null ("I still work here") |
| `hoursPerWeek` | required; integer 1–168 |
| `paid` | required boolean (no pay amount is stored) |
| `relatedToField` | required boolean |

Only OPT and STEM OPT periods take jobs: any other type is `400` ("Jobs can be added only to OPT and STEM OPT periods."). A job must share at least one day with its period (`422 job_outside_period` otherwise, also on edit); it may start before or run past the period. A job is one record under one period, but the client counts it on every OPT and STEM OPT period its dates touch (shared jobs), with each period's own rules; nothing about this is stored or returned. Editing the period itself is never refused because of its jobs (a job left outside is kept and not counted). `201` with the job. `409 too_many_jobs` past 50 per period (counted with the period row locked).

#### `PATCH /authorization/periods/:id/jobs/:jobId`
Same fields, optional; `null` clears `jobTitle` and `endDate`. Empty body `400`. `200` with the job.

#### `DELETE /authorization/periods/:id/jobs/:jobId`
`204`; `404` the second time.

### Calendar
Owner-only, like everything else: every read and write filters by the caller (interviews through their application, in the same statement); another user's, unknown or malformed ids are the same `404`. Titles, notes and category names are never logged. Authorization dates are not served here: the client derives them from `GET /authorization` with `authorizationDates` in `packages/shared` (estimates, never stored, nothing while the module is hidden, never a "limit reached" date).

#### `GET /calendar?from=YYYY-MM-DD&to=YYYY-MM-DD`
Everything dated in the range, both ends included. `to` on or after `from`, at most 400 days (`CALENDAR_RANGE_MAX_DAYS`); otherwise `400`. Unknown query keys are `400`.

`200 { interviews, followUps, personFollowUps, events }`:
- `interviews`: `{ id, applicationId, company, roleTitle, scheduledAt, type, durationMinutes, linkOrLocation, notes }`, by `scheduledAt`. Interviews are instants and the range is in the user's days, which the server does not know, so it sends every interview from 00:00 UTC the day before `from` to 00:00 UTC two days after `to`; the client keeps those whose local day is in range.
- `followUps`: `{ applicationId, company, roleTitle, nextFollowUpOn, currentStatus, notes }` (the application's status and notes, for the agenda's cards) for applications whose `nextFollowUpOn` is in range, by day. "Mark done" is `PATCH /applications/:id { nextFollowUpOn: null }`.
- `personFollowUps`: Outreach follow-up dates in range, `{ personId, name, status, followUpOn, applicationId, company, roleTitle }`, by day, then name. ONE per person: each names the job the person was most recently linked to (latest link `created_at`, then the higher job id), so someone on two jobs shows once. "Mark done" is `PATCH /people/:id { followUpOn: null }`.
- `events`: the caller's own `CalendarEvent`s in range, by day, all-day first, then by time.

#### `POST /calendar/events`
| Field | Rule |
|---|---|
| `title` | required, trimmed, 1–200 |
| `date` | required, `YYYY-MM-DD` (2000–2100) |
| `time` | optional or null (all day); `HH:MM`, 24-hour, a wall-clock time that is never converted |
| `categoryId` | optional or null; one of the caller's own categories (a built-in, another user's or an unknown id is `400` on `categoryId`) |
| `note` | optional or null; up to 1000; blank counts as none |

`201` with the event. `409 too_many_events` past 500 per user (counted with the profile row locked).

#### `PATCH /calendar/events/:id`
Same fields, optional; `null` clears `time`, `categoryId` and `note`. Empty body `400`. `200` with the event.

#### `DELETE /calendar/events/:id`
`204`; `404` the second time.

#### `GET /calendar/categories`
`200 { categories: CalendarCategory[] }`: the three built-ins first (interviews, follow_ups, authorization; created with their default colors clay, straw, sage on first read), then own categories in creation order, each with `eventCount`.

#### `POST /calendar/categories`
`{ name, color }`: `name` trimmed, 1–40, unique per user ignoring case (`409 category_exists`); `color` one of `clay`, `straw`, `sage`, `blue`, `lilac`, `peach`, `rose`, `stone` (anything else, such as a hex value, is `400`). `201`. `409 too_many_categories` past 10 own categories.

#### `PATCH /calendar/categories/:id`
`{ name?, color? }`, at least one. Built-ins: `color` only (`name` is `400`). `200` with the category.

#### `DELETE /calendar/categories/:id`
`204`; its events stay, with no category (`ON DELETE SET NULL`). Built-ins: `409 builtin_category`.

## Types
```ts
Application = { id, company, roleTitle, jobUrl, source, currentStatus, closedReason,
                nextFollowUpOn, closesOn, optFit, sponsorship, workAuthNote,
                linkedinCompanyUrl, notes, createdAt, updatedAt }   // no userId; optFit, sponsorship: yes | no | unknown; no extra addresses
ApplicationListItem = Application & { lastActivityAt, nextInterview: { scheduledAt, type } | null, peopleCount }
ApplicationWithTimeline = Application & { timeline: StatusEvent[], interviews: Interview[], people: OutreachPerson[] }
StatusEvent = { id, status, occurredAt, note, via, closedReason, createdAt }   // via: manual | extension | email
ApplicationMatchResponse = { match: { kind: "link" | "similar", application: Application } | null }
PeopleSuggestions = { recruiters: SuggestedPerson[], hiringTeam: SuggestedPerson[], school: SuggestedPerson[], schoolName?, hiddenCount, smallTeam, limit, periodDays, remaining }
SuggestedPerson = { name, title, company?, location?, url, linkLabel, recruitsFor?, connection? }   // nothing else from the provider
ActivityResponse = { jobs: { createdAt, firstEventAt, appliedAt: string[] }[], interviews: string[] }   // timestamps only
AnalyticsSummary = { byStatus: Record<status, number>, everApplied, reachedScreenOrLater, reachedInterviewOrLater, people, touches, appliedWithPerson, optFit: { yes, no, unknown }, sponsorship: { yes, no, unknown } }   // counts only
Interview = { id, scheduledAt, type, durationMinutes, linkOrLocation, notes, createdAt, updatedAt }
OutreachPerson = { id, name, role, profileUrl, note, status, followUpOn, followUpSuggested, jobCount, touches: OutreachTouch[], createdAt, updatedAt }   // no userId; touches oldest first
OutreachTouch = { id, kind, occurredOn, replied, note, createdAt }   // kind: connection_request | message | email | call
KnownPerson = { id, name, role, companies: string[], atCompany }
AuthorizationPeriod = { id, type, startDate, endDate, note, priorUnemploymentDays, employer, workSchedule, createdAt, updatedAt }   // no userId, no limit
AuthorizationPeriodWithJobs = AuthorizationPeriod & { jobs: EmploymentRecord[] }
EmploymentRecord = { id, employer, jobTitle, startDate, endDate, hoursPerWeek, paid, relatedToField, createdAt, updatedAt }
AuthorizationSetup = { situation, programEndDate, requestedStartDate, skippedAt, updatedAt }   // situation null when skipped
CalendarResponse = { interviews: CalendarInterview[], followUps: CalendarFollowUp[], personFollowUps: CalendarPersonFollowUp[], events: CalendarEvent[] }
CalendarPersonFollowUp = { personId, name, status, followUpOn, applicationId, company, roleTitle }
CalendarInterview = { id, applicationId, company, roleTitle, scheduledAt, type, durationMinutes, linkOrLocation, notes }
CalendarFollowUp = { applicationId, company, roleTitle, nextFollowUpOn, currentStatus, notes }
CalendarEvent = { id, title, date, time, categoryId, note, createdAt, updatedAt }   // time "HH:MM" or null; no userId
CalendarCategory = { id, builtin, name, color, eventCount, createdAt }   // builtin null for own ones; name null for built-ins
```

Clients show `linkOrLocation` as a link only when `new URL()` parses it with an `http:` or `https:` protocol (with `rel="noopener noreferrer"`); otherwise as plain text.

`closedReason` on an application is derived, never stored on it: while `currentStatus` is `closed`, it is the close reason of the most recently recorded closed event that has one, with no non-closed event recorded after it (the same recording order as `currentStatus`, not dates); otherwise null. So reopening clears it, closing again without a reason does not bring an old one back, and a note-only closed event keeps it. On a `StatusEvent`, `closedReason` is the reason stored on that event (closed events only).

## Tests
`pnpm test` in `apps/api` runs Vitest against the local Supabase stack (`pnpm db:start`, see the README) as test users 2 and 3 (random passwords in the git-ignored `apps/api/.env.test.localdev`, seeded into local Auth). A guard (`apps/api/scripts/local-guard.ts`) refuses to run unless `SUPABASE_URL` and `DATABASE_URL` both point at `localhost` or `127.0.0.1`; a hosted `supabase.co` project, or any other host, stops the run. Local tokens are ES256 with a JWKS, so the API verifies them with the same code as hosted ones.
