# Dogear

A web app and Chrome extension for tracking job applications, interviews and follow-ups, with an optional work authorization module (OPT, STEM OPT, CPT) for international students.

- `apps/web`: React + Vite
- `apps/api`: Fastify + Drizzle
- `apps/extension`: the Chrome extension (MV3)
- `packages/shared`: zod schemas and shared logic

## Local development

Development, the API tests and the browser checks run only against a local Supabase stack in Docker (Postgres, Auth, the API gateway and an email catcher). They refuse to run against anything else: `apps/api/scripts/local-guard.ts` stops them unless both the Supabase URL and the database URL point at `localhost` or `127.0.0.1`. The hosted project is production only: nothing on your laptop connects to it, and no file here holds its keys (they live in Render). Local development reads only the `.env.localdev` and `.env.test.localdev` files that `pnpm db:start` writes; nothing reads `apps/api/.env` or `apps/api/.env.test`.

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

### The extension: Chrome Web Store build

```sh
DOGEAR_API_URL=… DOGEAR_WEB_URL=… DOGEAR_SUPABASE_URL=… DOGEAR_SUPABASE_PUBLISHABLE_KEY=… \
  pnpm --filter @dogear/extension build:store
```

| Variable | What to pass |
|---|---|
| `DOGEAR_API_URL` | The production API (the Render address), https, no path |
| `DOGEAR_WEB_URL` | The web app (`https://dogearapp.app`), for "Open in Dogear" and the password links |
| `DOGEAR_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `DOGEAR_SUPABASE_PUBLISHABLE_KEY` | The publishable key (public by design). Never the secret key: the build refuses it |

All four end up inside the extension's files, so none of them may be secret. The build:

- refuses a missing value, `http://`, this machine or a local network, and a secret key;
- never reads the `.env` files;
- checks that the built manifest's host permissions are exactly the API and Supabase;
- checks that the bundle holds no secret key, local dev address or database URL;
- writes `apps/extension/release/dogear-extension-<version>.zip` (git-ignored) and prints its files.

The version comes from `apps/extension/package.json`. Store listing text: `apps/extension/STORE.md`. It uploads nothing: upload the zip yourself in the Chrome Web Store developer dashboard.

### Not available locally

Google sign-in is not configured in the local stack. The "Continue with Google" button fails locally, so test Google sign-in, and anything that depends on a Google account (such as deleting a Google-only account), on the live site with your own account. The local stack also has no custom email service or email confirmation.

## Deploying

The API runs on Render (free web service, `render.yaml`) and the web app on Cloudflare Pages. The database and sign-in stay on the hosted Supabase project, which is production: it holds real accounts.

> **Never put production keys in a file on your laptop.** Not in `.env`, not in a script, not in a note. Production values live only in the Render and Cloudflare dashboards (and Supabase's). When a step below needs one in your terminal, paste it at a hidden prompt so it is neither shown nor saved in your shell history.

### Order of steps

1. **Migrate the production database** (below). Do it before the first deploy, and again before deploying any commit that adds a migration.
2. **Render: the API.** Dashboard → New → Blueprint → pick this repository. Render reads `render.yaml` and asks for the variables marked `sync: false` (table below). Use the Pages address you plan to use (for example `https://dogear.pages.dev`) as `WEB_ORIGINS`. Once deployed, note the service's address (for example `https://dogear-api.onrender.com`) and check `https://<it>/health/ready`.
3. **Cloudflare Pages: the web app.** Workers & Pages → Create → Pages → connect this repository, with the settings and variables below (`VITE_API_URL` = the Render address).
4. If the Pages address differs from the one you guessed in step 2, update `WEB_ORIGINS` on Render (saving restarts the service).
5. **Supabase → Authentication → URL Configuration:** Site URL = the Pages address; add `https://<pages address>/**` to the redirect URLs. For Google sign-in, add the Pages address to the OAuth client's JavaScript origins (see the roadmap's "Before anyone else signs up").
6. **Smoke test** (below).

`render.yaml` sets `autoDeploy: false`: pushing to `main` does not deploy the API by itself. Deploy from the Render dashboard (Manual Deploy → Deploy latest commit), after any migration it needs. Cloudflare Pages builds every push to the production branch.

### API on Render

Build command (from the repo root, because the API needs `packages/shared`):

```sh
NODE_ENV=development npx --yes pnpm@11.29.1 install --frozen-lockfile --filter "@dogear/api..." && npx --yes pnpm@11.29.1 --filter @dogear/api build
```

Start command: `node apps/api/dist/server.js`. Health check: `/health/ready` (it runs one database query). `NODE_ENV=development` applies to the install only, so the build tools (devDependencies) are installed; the server runs with `NODE_ENV=production`.

Every variable the API reads in production:

| Variable | Where | Notes |
|---|---|---|
| `NODE_VERSION` | `render.yaml` (22.18.0) | Render's Node version |
| `NODE_ENV` | `render.yaml` (`production`) | Turns on the startup checks; makes the test-only settings ignored |
| `TRUST_PROXY` | `render.yaml` (`true`) | Required in production: client addresses come from Render's proxy |
| `EXA_MONTHLY_LOOKUP_CAP` | `render.yaml` (400) | Suggest people: lookups per month, all users |
| `PEOPLE_LOOKUP_LIMIT` | `render.yaml` (10) | Lookups per user per period |
| `PEOPLE_LOOKUP_PERIOD_DAYS` | `render.yaml` (1) | The period, in days |
| `SUPABASE_URL` | Render dashboard | `https://<project-ref>.supabase.co`. Required, https only |
| `DATABASE_URL` | Render dashboard, **secret** | Required. Supabase → Connect → **Session pooler** (port 5432). Render's free plan has no IPv6, and the direct `db.<ref>.supabase.co` address is IPv6 only |
| `SUPABASE_SERVICE_ROLE_KEY` | Render dashboard, **secret** | Required (Delete my account). Supabase → Project Settings → API Keys → secret key |
| `WEB_ORIGINS` | Render dashboard | Required. The Pages address, https, no trailing slash. Comma-separated if there are several (a custom domain too) |
| `EXA_API_KEY` | Render dashboard, **secret** | Optional. Empty: Suggest people is off and shows its fallback link |
| `PORT` | set by Render | Not yours to set. The API listens on it, on `0.0.0.0` |

Never set `PEOPLE_PROVIDER`, `RATE_LIMIT_MULTIPLIER` or `HOST` on Render. The first two are test only and ignored in production; the API logs one warning line if `RATE_LIMIT_MULTIPLIER` is set. If anything required is missing or wrong, the API stops at startup and the Render log lists the variable names (never their values).

**Slow first request:** the free plan sleeps after about 15 minutes without traffic, and the next request can take about a minute while it starts. The web app shows "Waking things up, this can take up to a minute." at the top of the page after 4 seconds of waiting, retries for about a minute, and then loads normally.

### Web app on Cloudflare Pages

| Setting | Value |
|---|---|
| Framework preset | None |
| Root directory | (empty: the repo root) |
| Build command | `npx --yes pnpm@11.29.1 install --frozen-lockfile --filter "@dogear/web..." && npx --yes pnpm@11.29.1 --filter @dogear/web build` |
| Build output directory | `apps/web/dist` |

Variables (Settings → Variables and Secrets, Production). None of them is secret: `VITE_` values end up in the browser's JavaScript.

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase → API Keys → publishable key |
| `VITE_API_URL` | The Render address, e.g. `https://dogear-api.onrender.com` |
| `NODE_VERSION` | `22.18.0` |
| `SKIP_DEPENDENCY_INSTALL` | `1` (the build command installs only what the web app needs) |

A production build refuses to run without `VITE_API_URL`, or with an `http://` address. It writes two files into `apps/web/dist` for Pages:

- `_headers`: the Content Security Policy for every path, generated from the same values (scripts, styles and fonts only from the site itself; connections only to the site, `VITE_API_URL` and `VITE_SUPABASE_URL`; no framing), plus `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Strict-Transport-Security`, and a one-year cache for the hashed files in `/assets/`.
- `_redirects`: deliberately without a catch-all rule. Pages already serves `index.html` for any path that is not a file (there is no top-level `404.html`), which covers `/privacy`, `/accessibility` and every app route. A `/* /index.html 200` rule would also catch `/assets/*.js`, because on Pages a rule wins over a real file.

Preview deployments (other branches) get their own `*.pages.dev` addresses, which are not in `WEB_ORIGINS`, so they cannot call the API.

To try the production build on your laptop: `pnpm --filter @dogear/web build` then `pnpm --filter @dogear/web preview` (http://localhost:4173, same CSP), with the `VITE_` values set in your shell for local or https test addresses, never production keys.

### Migrations against production, on purpose

Migrations never run on deploy. Run them from your terminal, after reviewing what is new in `apps/api/drizzle`.

The production `DATABASE_URL` is never saved in a file. Copy it from Render (or Supabase → Connect → Session pooler), set it in the terminal for this one command with `export`, and close the terminal window afterwards:

```sh
cd apps/api
read -rs DATABASE_URL     # paste the URL, press Enter (nothing is shown or kept in your shell history)
export DATABASE_URL
pnpm db:migrate:production
# then close this terminal window
```

`db:migrate:production` applies only the migrations not yet applied. It refuses to run without `DATABASE_URL`, or with a local database (`localhost`, `127.0.0.1`). It never falls back to the local env file, and it prints no part of the URL.

### Rotating secrets

For the Supabase secret key, the database password or the Exa key. No secret value is ever written into this repository, a file on your laptop or a note.

1. **Create the new one** where it lives: Supabase → Project Settings → API Keys (a new secret key), Supabase → Database settings (reset the database password, then copy the new Session pooler URL), or the Exa dashboard.
2. **Update it in Render only:** the service → Environment → `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` or `EXA_API_KEY`. Nothing else holds these.
3. **Redeploy:** Manual Deploy → Deploy latest commit (saving a variable also restarts the service).
4. **Run `pnpm smoke`** with the API and web addresses (below) and check that everything passes.
5. **Delete the old one** in Supabase or Exa. A database password has no old copy to delete: resetting it ends the old one, so steps 2 to 4 follow straight away.

### Smoke test

After a deploy:

```sh
pnpm smoke https://dogear-api.onrender.com https://dogear.pages.dev
```

It is read-only and signed out (GET, HEAD and CORS preflight requests only; no keys needed), and prints pass or fail per check:

- API: `/health` and `/health/ready`, and `/me` refused without a token;
- CORS: a preflight from the web address is allowed, one from another origin is refused;
- web: the security headers, the CSP's script and connect rules, `/`, `/privacy` and `/accessibility` return 200, an unknown path serves the app, no inline script, and the app's script is served as JavaScript.

The first check waits up to 90 seconds in case the API is asleep. It exits 1 if anything fails.
