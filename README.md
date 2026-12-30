# Dogear

A web app and Chrome extension for tracking job applications, interviews and follow-ups, with an optional work authorization module (OPT, STEM OPT, CPT) for international students.

- `apps/web`: React + Vite
- `apps/api`: Fastify + Drizzle
- `apps/extension`: the Chrome extension (MV3)
- `packages/shared`: zod schemas and shared logic

## Local development

Development, the API tests and the browser checks run only against a local Supabase stack in Docker (Postgres, Auth, the API gateway and an email catcher). They refuse to run against anything else: `apps/api/scripts/local-guard.ts` stops them unless both the Supabase URL and the database URL point at `localhost` or `127.0.0.1`. The hosted project is production.

### Requirements

- Node 22 and pnpm (see `packageManager` in `package.json`)
- Docker Desktop, running. The Supabase CLI is a pinned dev dependency (`pnpm install` downloads it); nothing is installed globally.

### First time

```sh
pnpm install
pnpm db:start
```

The first `db:start` downloads the container images (a few minutes), then:

1. creates the local JWT signing key (`supabase/signing_keys.json`, ES256, git-ignored);
2. writes the local env files from the stack's own keys (all git-ignored):
   - `apps/api/.env.localdev`: the API (dev server, tests, checks)
   - `apps/api/.env.test.localdev`: test users 2 and 3, with random passwords
   - `apps/web/.env.localdev`: the web app
   - `apps/extension/.env.localdev`: the extension
3. applies the migrations (`drizzle-kit migrate`);
4. checks that every table has row level security on, with no policies;
5. creates test users 2 and 3 in local Auth (email and password only).

To give the test users particular email addresses, set `LOCAL_TEST_USER_2_EMAIL` and `LOCAL_TEST_USER_3_EMAIL` the first time. After that the file keeps them.

### Every day

```sh
pnpm db:start     # start the local stack (quick after the first time)
pnpm dev          # web app on http://localhost:5173, API on http://127.0.0.1:3000
pnpm db:stop      # stop the stack; your local data is kept
```

Sign up in the local web app with any email address and a 12-character password. Email confirmation is off locally. Emails (password reset) go to the email catcher at http://127.0.0.1:54324.

### Your real data: dev:hosted

> **Warning: this is real data.** `pnpm dev:hosted` runs the web app and API dev servers against the hosted Supabase project, which holds your real job tracking (and, once deployed, other people's accounts). Everything you do there changes real data.

```sh
pnpm dev:hosted   # web app on http://localhost:5173, API on http://127.0.0.1:3000, both on the hosted project
```

It reads the existing `apps/api/.env` and `apps/web/.env`. Only the two dev servers run this way. Tests, the browser checks and `db:start`, `db:reset` and the seeding read only the local files, and the guard refuses hosted values even if one is set in your shell. Stop `pnpm dev` before starting `pnpm dev:hosted`: both use ports 5173 and 3000.

### Other commands

```sh
pnpm db:status    # what is running, and the local URLs
pnpm db:reset     # wipe the local database, then migrate and seed again
pnpm db:memory    # memory and CPU use of the local containers
```

### Tests

```sh
pnpm typecheck
pnpm test                                   # every package
pnpm --filter @dogear/api test              # API tests (needs pnpm db:start)
pnpm check:rules
pnpm --filter @dogear/api check:refresh-reuse
```

The API tests create and delete data for test users 2 and 3 in the local database. Use your own local account for trying things by hand.

### The extension

`pnpm --filter @dogear/extension dev` (or `build:local`) builds `apps/extension/dist` against the local stack and API. Load that folder in Chrome (chrome://extensions, Developer mode, Load unpacked).

### Not available locally

Google sign-in is not configured in the local stack. The "Continue with Google" button fails locally, so test Google sign-in, and anything that depends on a Google account (such as deleting a Google-only account), on the hosted project. The local stack also has no custom email service or email confirmation.
