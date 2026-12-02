# Dhwani OS — User Flows

All server-side checks referenced here live in `src/server/services/*`. The UI only mirrors them.

## 1. Sign in → onboarding → approval

```mermaid
flowchart TD
  A[/login: Continue with Google/] --> B[Google OAuth via Better Auth]
  B --> C[/auth/callback/]
  C -->|no profile| D[/onboarding — 4-step wizard/]
  D -->|completeOnboarding| E{membership.requireApproval?}
  E -->|email in SUPER_ADMIN_EMAILS and verified| F[active super_admin]
  E -->|approval off| G[active member]
  E -->|approval on| H[/pending-approval/]
  H -->|admin approves| G
  H -->|admin rejects| R[rejected screen]
  G --> I[/dashboard/]
  C -->|pending / suspended / rejected / removed| H
  C -->|active| I
```

Onboarding steps:
1. **Identity**: full name, display name, Google photo, optional college email.
2. **College**: roll number (admin-only, unique), branch, entry year (live **K24** badge preview), current year.
3. **Music**: primary role tiles with animated instrument icons, secondary roles, instruments, experience.
4. **Taste**: genres (≥ 1), bio, "open to joining a band".

Notes:
- Validation errors from the server map back to fields and jump to the right step. A duplicate roll number returns `fields.rollNo`.
- On submit, admins with `members.approve` get an `admin` notification "New membership application".
- The applicant sees a cassette-themed pending screen until approved. On approval they get a `membership` notification; their next request lands on `/dashboard`.

## 2. Booking the music room

### 2.1 From the calendar (week view)
1. `/calendar` shows the week with an hour gutter. It distinguishes:
   - closed hours (hatched);
   - maintenance blocks (coral hatch);
   - bookings (lime / band colour; pending = amber dashed);
   - club events;
   - a live "now" line.
2. Drag across free time to select. The selection snaps to the slot increment and shows a live duration pill. It turns red over closed or booked time, or beyond the maximum duration.
3. Release to open the booking sheet, prefilled with start and end. A single tap selects the default duration instead.
4. Choose Individual or Band. Band lists only approved bands you belong to; `?band=<id>` preselects one. Then set purpose, participants (active members only), notes and equipment.
5. Submit → `createBooking`. On success:
   - a full-screen confirmation with a success burst and a "book" strum;
   - an `.ics` download and a link to the booking.

On phones, `/calendar` opens in **day view** with a swipeable day strip and "next free slots" chips. `/bookings/new` is a dedicated mobile flow.

### 2.2 Server checks (in order)
```mermaid
sequenceDiagram
  participant U as Member
  participant A as createBookingAction (run)
  participant S as bookings.createBooking
  participant DB as Postgres
  U->>A: input
  A->>A: loadActor, rate limit (create)
  A->>S: actor, input
  S->>DB: BEGIN; pg_advisory_xact_lock(hashtext(room))
  S->>DB: re-check requester active and not room-banned
  S->>S: band membership, participants active, duration/increment,<br/>notice/advance, daily/weekly quota, capacity
  S->>S: fitsAvailability (split per IST day)
  S->>DB: blocks / buffer / overlap queries
  S->>DB: INSERT booking (+participants, booking_events)
  DB-->>S: EXCLUDE constraint (23P01 if overlap)
  S->>DB: notify participants; COMMIT
  S-->>U: confirmed, or pending if approval is required
```

- **Conflict.** Two people may submit the same slot simultaneously. The lock serialises them and the exclusion constraint is the final guard. The loser sees "That slot was just taken" with an error sound, and the grid refreshes.
- **Midnight crossing.** Example: Fri 22:30 → Sat 02:00 is split into Fri 1350–1440 and Sat 0–120. Each piece must fit that day's windows. Mon 23:00 → Tue 09:00 fails because Tue closes at 08:00.

### 2.3 Cancellation
- Who can cancel:
  - the requester;
  - a band leader or co-leader, for a band booking;
  - an admin with `bookings.manage`.
- Members must cancel at least `cancellationCutoffMinutes` before the start. Exception: within 15 minutes of creating a not-yet-started booking.
- Admins can cancel any time before the end.
- Cancelling removes any attendance and derived activity, writes `booking_events`, and notifies the other participants. When an admin cancels, it also notifies the requester.

### 2.4 Check-in (QR)
1. The admin prints the room QR from `/admin/rooms`. It encodes `{APP_URL}/check-in?code=<secret>`.
2. The member scans it (camera / `BarcodeDetector`) or types the code on `/check-in`. The booking page has a check-in card too.
3. `checkInByCode` finds the member's current confirmed booking: from `checkInEarlyMinutes` before the start until the end.
4. It records `booking_attendance` and `member_activities`; for a band booking it also updates `band_activities`. The graph square lights up.
5. Five wrong codes in 10 minutes lock check-in. The member then asks an admin to mark them present.

### 2.5 After the session
`finalizePastBookings` runs from cron and on the admin overview:
- attendance present → `completed`;
- no attendance after the grace period → `no_show`;
- stale pending booking → `declined` (expired).

Admins can override with mark attendance, mark no-show or mark completed.

## 3. Bands

```mermaid
stateDiagram-v2
  [*] --> pending: createBand (approval on)
  [*] --> approved: createBand (approval off)
  pending --> approved: admin approve
  pending --> rejected: admin reject (reason)
  approved --> suspended: admin suspend
  suspended --> approved: reactivate
  approved --> archived: leader disbands / admin archives
  suspended --> archived
```

| Flow | Steps and rules |
|---|---|
| Create | `/bands/create`: name (unique, case-insensitive), genres, description, founders (active members), leader, open roles, colour. A live preview card shows the result. Pending bands are visible only to founders and admins. |
| Join request | On an approved band: "Request to join" with desired role and message. No duplicate pending request and no double membership. Respects `maxBandsPerMember`. Leaders and co-leaders get a notification and accept or reject from the band page or the dashboard inbox. |
| Invite | Leader or co-leader searches active members. If the invitee already requested, the request is accepted instead. The invitee accepts or declines from the band page or the dashboard. |
| Leave | Sets `left_at`, writes history, keeps all bookings. The sole leader with other members is told to transfer leadership first. A sole member must disband. |
| Transfer leadership | Leader only, to an active member. The old leader becomes co-leader. The deferred trigger guarantees a leader at commit. |
| Roles | Leader promotes or demotes co-leaders. Co-leaders can remove only plain members. |
| Disband | Leader only, or an admin archive. Ends memberships, expires pending requests and invitations, keeps history and bookings. |

## 4. Admin approvals

- `/admin` overview shows pending members, bands and bookings, the live room, and unresolved issues.
- `/admin/members` opens on **Pending** when there are applicants. Each card shows roll number, branch, batch badge, roles, genres and application time. Approve is one tap; reject needs a reason.
- `/admin/bands` lists pending bands first, with founders and genre; approve, or reject with a reason.
- `/admin/bookings` has a pending queue at the top when `booking.requireApproval` is on.

## 5. Moderation: three separate actions

| Action | Effect | Reversible | Service |
|---|---|---|---|
| **Revoke room access** (room ban) | Cannot create bookings. Own future bookings in the window are cancelled. Everything else still works: bands, events, directory, and being a participant. | Yes: restore. Expires at `ends_at`. | `revokeRoomAccess` / `restoreRoomAccess` |
| **Suspend membership** | Effective state `suspended`: the app shows the status screen and every protected operation fails. Own future bookings in the window are cancelled. | Yes: lift. Expires at `ends_at`. | `suspendMember` / `liftSuspension` |
| **Remove from club** | Status `removed`. Sessions deleted, future bookings cancelled, band memberships ended (a successor leader is promoted where needed), role reset to member, overrides cleared. | Reinstate (as plain member) | `removeMember` / `reinstateMember` |
| Warn | Recorded on the member's history; notifies them. | n/a | `warnMember` |

Every moderation action needs a reason. It is recorded with the admin, start and end, and is audited. Rank rules apply: no self-actions, you must outrank the target, and the last super admin is protected.

## 6. Events and RSVP

1. An admin creates a draft on `/admin/events`, then publishes it. All active members get one notification.
2. Members see it on `/events` as a gig-poster hero with a countdown.
3. On `/events/[slug]` they RSVP Going or Interested. Capacity is enforced under a row lock. Cancelling an RSVP frees the seat.
4. The admin manages the lineup and teams (members or bands, by role), and marks attendance after the start. That writes `performance` or `event_participation` activity for members, and band activity for whole bands.

## 7. Notifications

- Bell badge (unread count) in the shell; `/notifications` groups Today, This week and Earlier.
- Clicking a notification marks it read and navigates to its `href`. "Mark all read" is available.
- Notification triggers:
  - booking approved, declined, cancelled or modified, and booking reminders;
  - band invitations, join requests and their responses, member joined or removed, leadership changes;
  - event published or cancelled;
  - club and band announcements;
  - membership decisions; admin alerts.
- `/settings` controls per-category mutes, the push toggle (VAPID), sounds, haptics, theme, privacy, install and sign out.

## 8. Installing the app (PWA)

| Platform | How |
|---|---|
| Android / desktop Chrome / Edge | Install banner (after a short delay) or "Install app" in the sidebar or Settings. Both trigger the native `beforeinstallprompt`. |
| iOS Safari | The banner explains Share → **Add to Home Screen**. Push works only after installing (iOS 16.4+). |
| Shortcuts | Long-press the icon: Book the room, My bookings, Bands, Check in. |
| Offline | The app shell and visited pages load from cache. Booking always needs the server; `/offline` says nothing was booked. |
