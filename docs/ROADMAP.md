# Dhwani OS — Roadmap

## Delivered

| Phase | Scope | Status |
|---|---|---|
| 1 · Foundation | Next.js 16 app, Neon/Postgres + Drizzle migrations, Better Auth Google login, onboarding wizard, membership states, roles + fine-grained permissions, design system, sound/haptics layer | Done |
| 2 · Booking | Room + weekly IST availability, midnight-crossing logic, week/day/month/agenda calendar with drag-select, individual + band bookings, limits/quotas/buffer/approval, DB-level overlap prevention, cancellation history, admin booking control | Done |
| 3 · Bands | Creation + approval, discovery with filters, join requests, invitations, leave, roles, leadership transfer, disband, leader invariant trigger, membership history | Done |
| 4 · Activity & analytics | QR/code check-in, admin attendance, contribution graphs (member + band), streaks, directory + Find your bandmates, club/band/member analytics, anti-spam leaderboards | Done |
| 5 · Administration | Member moderation (room ban / suspension / removal / warning), roles & admins, audit log, settings, events, announcements, equipment inventory + requests | Done |
| 6 · PWA & polish | Manifest, icons, shortcuts, install prompt, service worker + offline page, push, bottom nav, safe areas, reduced motion, tests (unit + integration with concurrency) | Done |

## P1 — strongly recommended

| # | Feature | State | Design notes |
|---|---|---|---|
| 1 | QR attendance | **Shipped** | Room QR → `/check-in?code=`; rotating secret; lockout after 5 wrong codes. Next: time-boxed signed QR (HMAC of code + 5-min window) shown on a room tablet. |
| 2 | Song repertoire manager | Planned | `band_songs(id, band_id, title, artist, key, bpm, status: learning/ready/retired, notes)`; readiness % on band profile. |
| 3 | Band recruitment board | Partly | Open positions + filters + "open to band" flag exist. Next: `recruitment_posts` with expiry and applicant tracking. |
| 4 | Audition management | Planned | Event type `audition` exists; add `audition_slots` + `audition_results(score, notes, decision)` visible to admins only. |
| 5 | Digital practice logs | Planned | `practice_logs(booking_id, author_id, body, songs[])` editable by participants for 48 h after a completed booking. |
| 6 | Setlist builder | Planned | `setlists(event_id, band_id)` + ordered `setlist_items(song_id, position, duration)`; drag-sort; duration total vs slot. |
| 7 | Room maintenance scheduling | **Shipped** | `room_blocks` with optional conflict cancellation + notifications. |
| 8 | Member achievements | Planned | Derived badges (first session, 10/50/100 hours, 30-day streak, first performance) computed from `member_activities`; `achievements` table for awarded ones + toast with sound. |
| 9 | CSV/PDF exports | **Shipped** | Bookings/members/activity CSV (injection-safe); print-to-PDF reports. |
| 10 | Semester reports | **Shipped** | `/admin/analytics/report`. |

## P2 — future expansion (modular, non-blocking)

| # | Feature | Notes |
|---|---|---|
| 11 | Jam session discovery | Public "open jam" bookings members can join (participant self-join with cap). |
| 12 | Music collaboration board | Posts tagged by roles/genres; reuse bandmate matching. |
| 13 | Internal auditions & casting | Builds on #4. |
| 14 | Volunteer management | `event_participants.role = volunteer` exists; add shifts. |
| 15 | Club finances | `ledger_entries` (double-entry), receipts storage, treasurer permission. |
| 16 | Sponsorship & event budgets | Per-event budget lines linked to ledger. |
| 17 | Equipment borrowing & returns | Request/issue/return exists; add due dates + overdue reminders + off-premise loans. |
| 18 | Practice challenges | Time-boxed goals on top of `member_activities`. |
| 19 | Polls & voting | `polls`, `poll_options`, `poll_votes` (unique per user). |
| 20 | Alumni directory | Membership state `alumni`; read-only directory. |
| 21 | External collaboration requests | Public form → admin inbox, rate limited, captcha. |
| 22 | Performance portfolio | Profile section from `performance` activities + media links. |
| 23 | AI bandmate recommendations | Replace heuristic scoring in `findBandmates` with embeddings of profiles + activity. |
| 24 | AI event posters | Generate from event + accent colour; admin review before publish. |
| 25 | AI semester reports | Narrative summary over `getSemesterReport` data. |

## Platform follow-ups

- Capacitor wrapper (Android/iOS) loading the deployed origin; native haptics + FCM/APNs push.
- Email notifications (preferences column `email` already exists) via a transactional provider.
- Object storage for band logos / equipment images (currently URLs).
- Multi-room support in the calendar UI (schema and services already support multiple rooms).
