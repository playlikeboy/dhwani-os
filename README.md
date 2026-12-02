<p align="center">
  <img src="public/logo.png" alt="Dhwani logo" width="112" height="112" />
</p>

<h1 align="center">Dhwani OS</h1>

<p align="center">
  <b>Make music. Find your people. Own the stage.</b><br/>
  The digital home of <a href="https://dhwanibitmesra.in">Dhwani — the Music Society of BIT Mesra</a> (est. 1998).
</p>

<p align="center"><a href="https://dhwani-os.campusloop.space"><b>dhwani-os.campusloop.space</b></a></p>

> **New:** live music-room **key tracking** (who has the keys, parcel-style handover history, recipient confirmation),
> **equipment status & repairs** with photo reports, **meetings** with RSVP and reminders, **bulk email**,
> urgent announcements, and **email one-time-code sign-in** via Cloudflare Email Service. See [docs/PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md#update--keys-equipment-notifications-meetings-communications).

---

Dhwani OS is an installable web app (PWA) for running a college music club. It covers:
- music-room bookings on a live calendar, with no double bookings;
- bands with join requests, invitations and leadership;
- a GitHub-style contribution graph fed only by **verified** attendance;
- a musician directory with *Find your bandmates*;
- events and RSVPs, gear inventory, announcements and notifications;
- a full admin console: approvals, moderation, roles, analytics, audit log and settings.

## Screenshots

| Dashboard | Room calendar | Bands | Admin |
|---|---|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Calendar](docs/screenshots/calendar.png) | ![Bands](docs/screenshots/bands.png) | ![Admin](docs/screenshots/admin.png) |

| Mobile home | Mobile booking | Onboarding | Login |
|---|---|---|---|
| ![Mobile home](docs/screenshots/mobile-dashboard.png) | ![Mobile booking](docs/screenshots/mobile-booking.png) | ![Onboarding](docs/screenshots/onboarding.png) | ![Login](docs/screenshots/login.png) |

## Highlights

- **Members only.** Google sign-in creates an *application*. Only approved, active members can book, and every participant must be an approved member.
- **Booking engine.** Times are in Asia/Kolkata and windows are configurable per weekday. Midnight-crossing sessions are supported.
  - Limits: quotas, notice, advance window, buffer, approval flow.
  - Overlaps are impossible: a per-room advisory lock plus a PostgreSQL `EXCLUDE USING gist` constraint.
- **Calendar.** Week view with click-and-drag; day view with swipe; month and agenda views; QR check-in at the room.
- **Contribution graph.** Lights up only for attended sessions, events and performances. Shows streaks, hours and monthly trends. Leaderboards never reward booking spam and subtract no-shows.
- **Bands.** Discovery with filters, open positions, join requests, invites, co-leaders, leadership transfer. A DB-enforced invariant means a band always has a leader.
- **Admin.** Room ban, suspension and removal are three separate, reversible, audited actions. Roles go from super admin down to member, with per-permission overrides. Includes analytics with CSV exports and a printable semester report.
- **Student profiles.** Roll number (admin-only), branch, year, and a **K24-style batch badge** from the entry year.
- **Feels like an instrument.** Synthesised pentatonic click sounds, haptics, animated SVG instruments, dark and light themes, reduced-motion support.

## Tech stack

| | |
|---|---|
| App | Next.js 16 (App Router, webpack), React 19, TypeScript 7 (strict) |
| UI | Tailwind CSS 4, Radix UI, Motion, Lucide, Recharts, Sonner |
| Data | PostgreSQL / **Neon**, Drizzle ORM + drizzle-kit, node-postgres |
| Auth | Better Auth (Google OAuth), server-side sessions |
| PWA | Web manifest, service worker, Web Push (VAPID) |
| Tests | Vitest — unit + integration against real Postgres (incl. concurrency) |

Read more in [`docs/`](docs):

| Doc | Contents |
|---|---|
| [PRODUCT_SPEC](docs/PRODUCT_SPEC.md) | Product spec |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | System design |
| [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | Tables, constraints, triggers |
| [USER_FLOWS](docs/USER_FLOWS.md) | Step-by-step user journeys |
| [ADMIN_GUIDE](docs/ADMIN_GUIDE.md) | Running the club from the admin console |
| [ROADMAP](docs/ROADMAP.md) | Shipped phases and backlog |

## Quick start (local)

Requirements: Node 22+, pnpm, Docker.

```bash
# 1. Postgres
docker run -d --name dhwani-pg -e POSTGRES_PASSWORD=dhwani -e POSTGRES_USER=dhwani \
  -e POSTGRES_DB=dhwani -p 127.0.0.1:54329:5432 postgres:17-alpine

# 2. Configure
cp .env.example .env
#   DATABASE_URL="postgresql://dhwani:dhwani@127.0.0.1:54329/dhwani"
#   BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
#   ENABLE_DEV_LOGIN="true"   # demo accounts, development only

# 3. Install, migrate, seed, run
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev            # http://localhost:3000
```

With `ENABLE_DEV_LOGIN=true`, the login page offers demo accounts, all with password `dhwani-demo-2026`:

| Account | Role / state |
|---|---|
| `admin@demo.dhwani.local` | admin |
| `moderator@demo.dhwani.local` | moderator |
| `aarav.sinha@demo.dhwani.local` | member |
| `ritika.saxena@demo.dhwani.local` | pending applicant |

## Neon setup

1. Create a Neon project in an AWS region close to your users (e.g. `ap-southeast-1`).
2. Copy the **pooled** connection string (Project → Connect → *Pooled connection*). Use it as `DATABASE_URL`, with `?sslmode=require`.
3. Run `pnpm db:migrate`. It applies the SQL migrations, enables `btree_gist`, installs the triggers, and creates the music room with the default schedule.
4. Optional: use Neon branches for preview deployments. Each branch gets its own `DATABASE_URL`.

## Google OAuth setup

1. Google Cloud Console → *APIs & Services* → *Credentials* → **OAuth client ID** (Web application).
2. **Authorized JavaScript origin:** `https://your-domain` (and `http://localhost:3000` for development).
3. **Authorized redirect URI:** `{BETTER_AUTH_URL}/api/auth/callback/google`, e.g. `https://your-domain/api/auth/callback/google`.
4. Put the credentials in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Put the first admin's Gmail in `SUPER_ADMIN_EMAILS`. That person signs in and becomes super admin (see [ADMIN_GUIDE](docs/ADMIN_GUIDE.md#1-first-super-admin-bootstrap)).

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | Postgres / Neon pooled connection string |
| `BETTER_AUTH_SECRET` | yes (prod) | 32+ random bytes; signs sessions |
| `BETTER_AUTH_URL` | yes | Public origin, no trailing slash |
| `NEXT_PUBLIC_APP_URL` | yes | Same origin; used for metadata and QR links |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | yes | Google OAuth credentials |
| `SUPER_ADMIN_EMAILS` | recommended | Comma-separated emails auto-promoted to super admin (verified Google email required) |
| `ALLOWED_EMAIL_DOMAINS` | no | Restrict sign-ups to these domains; empty = any Google account (approval still required) |
| `ENABLE_DEV_LOGIN` | no | `true` enables password login for demo accounts; ignored in production |
| `CRON_SECRET` | yes (prod) | Bearer token for `GET /api/cron` |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | no | Web Push |
| `DB_POOL_MAX` | no | node-postgres pool size (default 5) |

## Scripts

| Script | What it does |
|---|---|
| `pnpm dev` | Dev server (webpack) |
| `pnpm build` / `pnpm start` | Production build / server |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | All tests (unit + integration) |
| `pnpm test:unit` | Pure-logic tests only (no DB) |
| `pnpm db:generate` | Generate a migration from `src/db/schema.ts` |
| `pnpm db:migrate` | Apply migrations + baseline reference data |
| `pnpm db:seed` | Demo data (`--reset-demo`, `--only-reset`; refuses in production) |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm admin:bootstrap <email> [--role admin\|super_admin]` | Promote an onboarded user |

## Testing

```bash
docker exec dhwani-pg psql -U dhwani -d postgres -c "CREATE DATABASE dhwani_test"
pnpm test
```

- Integration tests always use a separate database. By default that is `DATABASE_URL` with the database name replaced by `dhwani_test`; set `TEST_DATABASE_URL` to override.
- The helper refuses to truncate any database not named `*dhwani_test*` unless `TEST_DATABASE_URL` is set explicitly.
- Coverage includes:
  - availability (weekday/weekend/midnight crossing) and booking rules;
  - an **8-way concurrent booking race**;
  - onboarding and bootstrap admin; band lifecycle and leader invariant;
  - moderation (ban vs suspension vs removal) and permissions;
  - contribution graph and streaks; analytics scoring; events capacity race; notifications and push queue.

## Deployment

Dhwani OS is a standard Node server and runs anywhere Node 22 runs.

```bash
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
pnpm start          # PORT=3000 by default
```

- **Self-hosted behind Cloudflare Tunnel:** run `pnpm start` under a process manager (systemd/pm2). Point a `cloudflared` tunnel ingress at `http://localhost:3000` for your hostname. Set `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` to the public https origin.
- **Cron:** call `GET /api/cron` with `Authorization: Bearer $CRON_SECRET` every 5–15 minutes. It finalises bookings, sends reminders and flushes push.
- Add the production origin to the Google OAuth client.

## Security

- Every protected operation is authorized on the server, inside the domain services. The actor is re-loaded from the database on every request; no roles live in cookies.
- Double booking is prevented by the database itself. Bookings, audit logs, booking events and moderation records cannot be deleted (triggers).
- No secrets reach the client. There is no setup endpoint and no default admin password.
- Rate limits on sensitive actions; zod validation everywhere; security headers; CSV injection guards; constant-time comparison for check-in codes and the cron secret.
- Demo/dev password login is hard-disabled in production.

Report vulnerabilities privately to the maintainers. Do not open a public issue.

## Project structure

```
src/
  app/          routes — (app)/ member area · admin/ console · api/ (auth, cron) · login · onboarding
  components/   ui · music (animated SVG instruments) · shell · pwa · calendar · bookings · bands
                members · activity · events · analytics · admin …
  db/           Drizzle schema + client
  lib/          time (IST), availability, contribution graph, periods, csv, permissions, validation, sound
  server/       actor & session guards, action runner, services/*, actions/*, notify, push, rate limit
drizzle/        SQL migrations
scripts/        migrate · seed · bootstrap-admin
tests/          unit · integration
public/         sw.js · icons · logo · og image
docs/           product, architecture, schema, flows, admin guide, roadmap
```

## License

No license has been specified yet. All rights reserved by Dhwani, BIT Mesra, until one is added.
