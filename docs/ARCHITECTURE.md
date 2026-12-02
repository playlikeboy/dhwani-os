# Dhwani OS — Architecture

## 1. Stack

| Layer | Choice (version) | Why |
|---|---|---|
| Framework | **Next.js 16.4** App Router, React **19.3** | Server Components for data-heavy pages; Server Actions for mutations; one deployable. |
| Bundler | **webpack** (`next dev/build --webpack`) | Turbopack needs native SWC bindings. The build host has glibc < 2.29, so only WASM bindings load. Webpack works with WASM SWC. |
| Language | TypeScript **7** (`strict`, `noUncheckedIndexedAccess`) | Next 16 runs the project-local `tsc` CLI, which supports TS 7. |
| Styling | Tailwind CSS **4.3** (`@theme inline` tokens in `src/app/globals.css`) | Design tokens are CSS variables (`--bg`, `--ink`, `--lime`, `--g0…g4`, `--stage`). Light/dark switch via `.dark` class (`next-themes`). |
| UI primitives | `radix-ui` 1.8 (Dialog, Popover, DropdownMenu, Switch, Slot), `lucide-react`, `motion` 14, `sonner`, `recharts` 3, `class-variance-authority` | Accessible primitives; one icon family; purposeful motion; toasts; charts. |
| Forms | `react-hook-form` 7 + `zod` 4 (`@hookform/resolvers`) | The same zod schemas validate on the client and in services. |
| Database | PostgreSQL (Neon in production, Docker `postgres:17-alpine` locally) | Exclusion constraints, partial unique indexes, deferred triggers. |
| ORM | **Drizzle ORM 0.45** + drizzle-kit 0.31 | Typed SQL; SQL-first migrations. |
| Driver | **node-postgres** (`pg` 8) against the Neon **pooled** endpoint | The booking engine needs interactive transactions (advisory lock → checks → insert). The Neon HTTP driver cannot run them. `pg` works with Neon and plain Postgres alike. |
| Auth | **Better Auth 1.7** (self-hosted), Google OAuth, Drizzle adapter | See §3. |
| Push | `web-push` 4 (VAPID) | Optional browser push. |
| QR | `qrcode` | Check-in QR for the room. |
| Tests | Vitest 5 | Unit tests (pure libs) and integration tests (real Postgres). |

## 2. Layering

```
src/app/**            Routes (RSC pages, layouts, route handlers)
  └─ src/server/actions/*.ts   "use server" wrappers → run(fn, {revalidate, limit})
       └─ src/server/services/*.ts   domain logic: fn(db, actor: Actor, input, now?)
            └─ src/db (Drizzle, schema.ts)  →  PostgreSQL
src/lib/**            Pure, client-safe helpers (time, availability, contribution, periods, csv, validation, sound)
```

- **Pages** call `requireMember()` / `requireAdmin(permission?)` / `requireSignedIn()` from `src/server/session.ts`, then read through services.
- **Server actions** are thin. `run()` (`src/server/action.ts`):
  1. Loads the actor; throws `UNAUTHENTICATED` if there is none.
  2. Applies an optional Postgres-backed rate limit (`rate_limits` table, fixed window).
  3. Calls the service.
  4. Revalidates paths.
  5. Converts `AppError` into a serialisable `ActionResult`. Unexpected errors are logged and returned as a generic message.
- **Services** do all authorization **inside** the function: `assertActiveMember`, `assertCan`, `assertCanBook`, `outranks`, plus band-role checks read from the DB. Calling a service from any entry point (action, route handler, script, test) gets the same enforcement.
- Mutations run in `db.transaction`. They write `audit_logs`, and also `booking_events` for bookings. In-app notifications are inserted in the same transaction.
- Time-sensitive services take a trailing `now: Date = new Date()` so tests are deterministic.

## 3. Authentication: why self-hosted Better Auth

Neon now offers **Managed Better Auth** (Neon Auth). We evaluated it first and chose self-hosted Better Auth on the same Postgres for these reasons:

1. **Provisioning.** Managed Auth needs a provisioned Neon project (AWS region, no IP-allow / private networking). It uses its own `@neon/auth` SDK wrapper with a fixed plugin set and no `plugins` option. We need the app to run identically on a laptop against Docker Postgres, and in CI.
2. **Server-side hooks.** We need a `databaseHooks.user.create.before` hook for the optional `ALLOWED_EMAIL_DOMAINS` allowlist. We also need full control of the first-admin bootstrap (`SUPER_ADMIN_EMAILS`). Managed Auth exposes no custom server hooks.
3. **One database, real foreign keys.** `users` lives in the same schema as `club_memberships`, `bookings`, `bands` and the rest. Every club table references `users.id` with a real FK, and integration tests truncate and reseed one database.
4. **Testability.** Tests create users directly. The dev-only email+password login (for seeded demo accounts) is hard-disabled when `NODE_ENV=production`.

Switching to Managed Auth later is possible. Users and sessions would move to `neon_auth`; `getActor()` would read the Neon session; club tables would reference the managed user id.

Configuration (`src/lib/auth.ts`):
- Google provider (`prompt: select_account`). It is enabled only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.
- `usePlural` tables: `users`, `sessions`, `accounts`, `verifications`.
- Account linking is trusted for Google. The `nextCookies()` plugin is installed.
- Cookie prefix `dhwani`; secure cookies on https.
- Built-in rate limit: 60 requests/min.
- **No cookie cache**: every request re-reads the session row, so deleting a removed member's sessions takes effect immediately.
- `BETTER_AUTH_SECRET` is mandatory in production; startup throws without it.

`/auth/callback` resolves the actor and redirects to `/onboarding`, `/pending-approval` or `/dashboard`.

## 4. Authorization model

`loadActor(db, userId, now)` (`src/server/actor.ts`) runs **on every request**, memoised per request with React `cache()`. It reads:
- user and profile → `hasProfile`, `displayName`, `image`;
- `club_memberships` → `status`, `role`;
- active `moderation_actions`: not reversed, `starts_at ≤ now + 2 min`, `ends_at` null or in the future → `suspension`, `roomBan`;
- **effective state**: `onboarding | pending | active | suspended | rejected | removed`;
- **permissions**, computed only when state is `active`:
  - `super_admin` → all permissions;
  - otherwise `role_permissions(role)` ∪ `member_permissions.granted` − `member_permissions.revoked`.

Nothing about authorization is stored in the cookie or trusted from the client. A suspension or role change applies on the next request.

| Permission | Default roles |
|---|---|
| `members.view`, `members.approve`, `members.moderate`, `announcements.manage`, `analytics.view` | moderator, admin, super_admin |
| `members.remove`, `roles.manage`, `bookings.manage`, `rooms.manage`, `bands.manage`, `events.manage`, `equipment.manage`, `settings.manage`, `audit.view` | admin, super_admin |

Rank rules:
- Rank order is `member < moderator < admin < super_admin`. You must outrank the target.
- No self-actions.
- Only super admins grant or revoke `admin` / `super_admin` and edit the role matrix.
- You cannot grant a permission you don't hold.

**First super admin.** `SUPER_ADMIN_EMAILS` is a server env var. When a listed email with a provider-verified address finishes onboarding, it becomes an active `super_admin`. `syncBootstrapAdmin` re-asserts this on each request. The CLI `pnpm admin:bootstrap` is the alternative; its security boundary is access to `DATABASE_URL`.

## 5. Booking engine and concurrency

`createBooking` runs one transaction:
1. `SELECT pg_advisory_xact_lock(hashtext(roomId))` serialises writers per room.
2. It re-checks the requester's eligibility inside the transaction, which catches a stale actor.
3. It validates:
   - band membership and approval; participants are all active members;
   - duration bounds and increment alignment;
   - minimum notice and maximum advance;
   - daily and weekly quotas per IST day and Mon–Sun week;
   - capacity and maximum participants;
   - weekly availability via `fitsAvailability` (per-local-day split, so midnight crossings work);
   - room blocks and buffer.
4. It inserts the booking with status `pending` or `confirmed`, the participants and a `booking_events` row.
5. **Database guarantee:**
   ```sql
   EXCLUDE USING gist (room_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
     WHERE (status IN ('pending','confirmed'))
   ```
   Even a raw SQL insert cannot overlap a live booking. Error `23P01` / `bookings_no_overlap` maps to `CONFLICT` "That slot was just taken". The integration suite fires 8 concurrent creates for one slot; exactly one succeeds.

Availability maths lives in `src/lib/availability.ts` and is pure and unit-tested. Weekly windows are stored as IST minutes (`0–1440`) per weekday and merged when adjacent.

`finalizePastBookings` is idempotent. It is called by cron and when the admin overview loads:
- ended confirmed bookings with attendance → `completed`;
- ended confirmed bookings with no attendance, after the `noShowGraceMinutes` grace → `no_show`;
- pending bookings whose start has passed → `declined` (expired).

## 6. Integrity triggers (`drizzle/0001_constraints.sql`)

| Trigger | Effect |
|---|---|
| `audit_logs_append_only`, `booking_events_append_only` | `UPDATE` / `DELETE` raise `insufficient_privilege`. |
| `bookings_no_delete`, `moderation_actions_no_delete` | Hard deletes are forbidden; status or reversal is used instead. |
| `band_members_keep_leader` | `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED`. At commit, a non-archived/rejected band with active members must have ≥ 1 active leader, so leadership can be transferred inside a transaction. |

The seed's `--reset-demo` temporarily disables named triggers with `ALTER TABLE … DISABLE TRIGGER` (not `session_replication_role`, which needs superuser and would skip FK checks).

## 7. Activity pipeline

`src/server/services/activity.ts` is the **only** writer of `member_activities` and `band_activities`.
- `recordBookingAttendance` inserts `booking_attendance` idempotently. If the booking is ≥ `activity.minCountedMinutes` long, it also writes a `member_activities` row (`individual_session` or `band_rehearsal`, keyed by IST date) and upserts a `band_activities` row with the attendee count.
- Removing attendance, cancelling or a no-show deletes the derived rows.
- Event attendance writes rows that are unique per (user, event, type).

The graph and statistics read only these tables; `revoked_at` rows are ignored.

## 8. Notifications and push

- `notify(tx, notice)` inserts rows inside the caller's transaction:
  - it filters muted categories (`membership` and `admin` always deliver);
  - it excludes the acting user;
  - it dedupes on `(user_id, dedupe_key)`.
- **Push is out-of-band.** `flushPushQueue` claims rows with `pushed_at IS NULL` from the last 30 minutes. The claim is an atomic `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED) RETURNING`. It sends to the user's subscriptions and prunes 404/410 endpoints. A rolled-back transaction therefore never produces a push. Delivery is at-most-once, and the function never throws.
- `sendBookingReminders` creates one reminder per booking (`reminder:<bookingId>`).

## 9. Cron

`GET /api/cron` with `Authorization: Bearer $CRON_SECRET`. The comparison is constant-time; a missing secret means 401. It runs `finalizePastBookings`, `sendBookingReminders` and `flushPushQueue`, then returns JSON counts. Schedule it every 5–15 minutes from Vercel Cron, Cloudflare Cron Triggers, GitHub Actions or system cron.

## 10. PWA

| Piece | Details |
|---|---|
| Manifest | `src/app/manifest.ts` → `/manifest.webmanifest`. id `/`, `start_url` `/dashboard?source=pwa`, standalone, any + maskable icons (192/512), screenshots (narrow + wide), four shortcuts. |
| Service worker | `public/sw.js`, registered in production only (`ServiceWorker` component), served `no-cache`. See the strategies below. |
| Install | `InstallBanner` (after 2.5 s; dismissible for 14 days) and `InstallButton` (sidebar/settings). Uses `beforeinstallprompt`; iOS gets "Share → Add to Home Screen" steps. |
| Mobile shell | Bottom nav with a raised **Book** button, safe-area padding (`env(safe-area-inset-*)`), `viewport-fit=cover`, 16 px inputs (no iOS zoom), bottom-sheet modals. |

Service-worker strategies:
- Precaches the shell (`/offline`, logo, icons, manifest).
- Static assets (`/_next/static`, images, fonts): cache-first.
- Navigations: network-first, then cache, then `/offline`.
- **Never cached**: non-GET requests, `/api/*`, RSC requests (`RSC` header) and server actions (`Next-Action`). The app never claims an offline booking succeeded.
- Handles `push` and `notificationclick`.

### Capacitor readiness
- All data access is server-side over same-origin HTTP, with no browser-only storage of state.
- Auth is cookie-based, and the shell already handles safe areas.
- A Capacitor wrapper can load the deployed origin (`server.url`), or a static shell that points to it.
- Sound and haptics degrade gracefully, so `navigator.vibrate` can be swapped for `@capacitor/haptics`.
- Push would move from VAPID to FCM/APNs behind the same `push_subscriptions` abstraction.

## 11. Sound and haptics

`src/lib/sound.ts` synthesises every UI sound with Web Audio; there are no audio files.
- Taps walk a two-octave A-minor pentatonic scale, so navigating plays a phrase. The phrase resets after 2.5 s idle.
- Named cues: `nav`, `toggle`, `open`/`close`, `success` (arpeggio), `book` (strum + thump), `strum`, `cell`, `error`.
- `FeedbackProvider` is one delegated `pointerdown` listener. It plays a cue for buttons, links, tabs and switches. Elements opt out with `data-sound="off"` or choose a cue with `data-sound="…"`.
- Haptics use `navigator.vibrate`.
- Both are toggled from the user menu or Settings and stored in localStorage.

## 12. Security checklist (implemented)

- Server-side role, membership and room-access checks in every service; pages also guard.
- Zod validation on every input; Postgres CHECK constraints back it up.
- Postgres-backed rate limits on sensitive actions (onboarding, booking, check-in, band requests and invites, settings) plus Better Auth's own limiter.
- Secrets are server-only (`src/lib/env.ts`, `server-only` imports). Only `NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_VAPID_PUBLIC_KEY` reach the client.
- Security headers: `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`; `poweredByHeader` is off.
- The check-in code is compared in constant time and is never sent to members.
- CSV exports neutralise formula injection.
- Band and social URLs must be https.
- Audit log covers every admin action, with before/after values for settings and booking modifications.

## 13. Directory map

```
src/
  app/            routes: (app)/ member area, admin/, api/, login, onboarding, pending-approval, offline
  components/     ui/ (button, primitives, form, modal) · music/ (animated SVG art) · shell/ · pwa/
                  activity/ · bands/ · calendar/ · bookings/ · events/ · members/ · admin/ · analytics/ …
  db/             schema.ts, index.ts (pool + drizzle)
  lib/            time, availability, contribution, periods, csv, permissions, constants, settings-schema,
                  validation/*, sound, auth, auth-client, env, utils
  server/         actor, session, action, audit, notify, push, rate-limit, settings, baseline, shell,
                  services/*, actions/*
drizzle/          SQL migrations (0000 init, 0001 constraints, 0002 roll/entry year)
scripts/          migrate.ts, seed.ts, bootstrap-admin.ts
tests/            unit/*, integration/*, helpers.ts, setup.ts
public/           sw.js, logo, icons/, og.png
```
