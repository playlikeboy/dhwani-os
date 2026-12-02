# Dhwani OS — Product Specification

> **Make music. Find your people. Own the stage.**
> The digital home of Dhwani, the Music Society of BIT Mesra (est. 1998).

## 1. Vision

Every club member gets a digital identity. Every band gets its own space. Every practice session is recorded. Every club operation runs from one application. Dhwani OS replaces WhatsApp polls, paper registers and spreadsheets for the music room, bands, events and gear.

Design direction: a premium music studio at night that also works as a social app. Charcoal and warm ivory surfaces, an acid-lime "signal" accent, sage and a restrained coral. The voice borrows from the club website's cassette and tape-deck identity (`// signal_flow: on`, "Side A · Track 01"). The UI uses tactile, sound-backed interactions.

## 2. Personas

| Persona | Goal | What they do in Dhwani OS |
|---|---|---|
| **Applicant** | Get into the club | Signs in with Google, completes the onboarding profile, waits on the pending screen. |
| **Member** | Practise, find bandmates, perform | Books the room, checks in, builds a streak, joins bands, RSVPs to events, requests gear. |
| **Band leader / co-leader** | Run a band | Manages members, invitations and join requests, open positions, band bookings and band announcements; transfers leadership. |
| **Moderator** | Keep the community healthy | Approves applicants, warns or suspends members, revokes room access, posts club announcements. |
| **Admin** | Run club operations | Everything a moderator does, plus bands, bookings, rooms, events, equipment, analytics, settings and the audit log. |
| **Super admin** | Own the platform | All permissions. Only super admins grant or revoke the `admin` / `super_admin` roles and edit the role→permission matrix. |

## 3. Modules and features

### 3.1 Identity, onboarding and membership
- Google OAuth sign-in (Better Auth). A successful login **does not** grant club access.
- Four-step onboarding wizard:
  1. Identity: full name, display name, Google photo, optional college email.
  2. College: roll number, branch, entry year, current year.
  3. Music: primary role, secondary roles, instruments, experience level.
  4. Taste: genres, bio, "open to joining a band".
- **Batch badge**: the entry year becomes a badge (`2024 → K24`). It is shown next to the member's name everywhere.
- **Roll number** is unique (case-insensitive) and **visible only to admins**.
- Membership states:

| State | Meaning |
|---|---|
| `onboarding` | No profile yet |
| `pending` | Awaiting approval |
| `active` | Approved |
| `suspended` | Active membership with an active suspension (derived) |
| `rejected` | Application refused |
| `removed` | Removed from the club |

- A **room ban** is separate from membership state. A banned member stays `active` but cannot book.
- Pending, suspended, rejected and removed users see a dedicated status screen. Every protected server operation re-checks state.

### 3.2 Member home
- Time-of-day greeting.
- Live room status (in session, free until, maintenance, closed).
- Next-session card with a live countdown and a quick-book button.
- Six stat cards: practice hours, sessions attended, current streak, active bands, upcoming reservations, events.
- Band inbox: invitations, requests to decide, own pending requests.
- Six-month contribution graph, upcoming sessions, recent activity.
- My bands, club and band announcements, upcoming events.
- A "first week" checklist for new members.

### 3.3 Music room booking
- Individual or band bookings. Fields: title, type, band, participants, start/end, purpose, notes, requested equipment.
- All times are Asia/Kolkata and stored as `timestamptz` instants.
- Default schedule:
  - Mon–Fri: 00:00–08:00 and 17:30–24:00.
  - Sat–Sun: all day.
  - Configurable per weekday from the admin console.
- A booking must fit inside availability on **every local day it touches**. This is how midnight-crossing sessions work, e.g. Fri 22:30 → Sat 02:00.
- Configurable limits:
  - Default, minimum and maximum duration; slot increment.
  - Daily and weekly limits per member.
  - Maximum advance days and minimum notice.
  - Cancellation cutoff; buffer between sessions.
  - Approval requirement; maximum participants; room capacity.
- Calendar views:
  - Week view with click-and-drag selection.
  - Day view with a swipeable day strip.
  - Month view with occupancy bars.
  - Agenda view.
  - My bookings: upcoming, past and cancelled.
- Booking detail: status timeline (`booking_events`), participants with attendance, check-in, cancellation, admin controls.
- Statuses: `pending`, `confirmed`, `cancelled`, `declined`, `completed`, `no_show`.
- Double booking is impossible at the database level (see ARCHITECTURE).

### 3.4 Attendance and the contribution graph
- **Check-in** needs the room's secret code, printed as a QR inside the room.
- The check-in window opens `checkInEarlyMinutes` before the start and closes at the end.
- Five wrong codes in 10 minutes lock check-in for that member.
- Admins can mark attendance, mark no-shows, or mark a booking completed.
- **Only verified activity counts**: attended sessions, event participation or performances, and admin-approved contributions. A reservation alone never lights a square. Cancelled or no-show bookings contribute nothing.
- GitHub-style graph (Monday-first weeks, five lime levels, `0 / 1 / 2 / 3–4 / 5+`).
- Tapping a cell shows the date, count, minutes and session details.
- Ranges: 3m, 6m, 1y, all.
- Stats: current streak (still alive if the last active day is today or yesterday, IST), longest streak, sessions, hours, most active month, monthly bars, recent history.

### 3.5 Bands
- Any active member can propose a band with name, genre(s), description, founders, leader, logo/colour and open positions.
- Bands are `pending` until approved when `bands.requireApproval` is on.
- Statuses: `pending`, `approved`, `rejected`, `suspended`, `archived`.
- Discovery page: search plus filters (genre, open role, recruiting only), sorted by most active, newest, biggest or A–Z.
- Cards show an activity indicator based on 30-day attended rehearsals.
- Band profile: cover, members with roles and instruments, open positions, stats, contribution graph, upcoming sessions, booking history and membership history (insiders only).
- Membership rules:
  - A member cannot be in a band twice. Duplicate pending requests or invitations are impossible (partial unique indexes).
  - When an invitation and a request cross, the second action accepts the first.
  - Leaving sets `left_at`; history and bookings are never deleted.
  - The last leader cannot leave while others remain. They must transfer leadership first, or disband if they are the only member.
  - A deferred DB trigger guarantees a band with members always has a leader.
  - Co-leaders can remove only plain members. Only the leader changes roles, transfers leadership or disbands.
- Limits: `maxBandsPerMember`, `maxMembersPerBand`.

### 3.6 Directory and "Find your bandmates"
- Directory lists active members with `members` visibility. Admins with `members.view` see everyone.
- Filters: role, instrument, genre, academic year, batch, band, open-to-band.
- Emails and roll numbers are never returned by directory endpoints.
- "Find your bandmates" ranks members by needed roles: primary role scores high, secondary role lower.
- It also weighs shared genres, the open-to-band flag and recent verified activity, and shows the reasons. Admins-only profiles are excluded. It is strictly about musical collaboration.

### 3.7 Analytics and leaderboards
- Period filters:
  - This week (Mon–Sun IST) and this month.
  - This semester and this academic year (from settings).
  - All time and a custom range.
- Club KPIs: active members, approved bands, bookings, completed sessions, practice hours, room utilisation, cancellation rate, no-show rate, event participation.
- Patterns: by weekday and by hour, a weekday×hour heatmap, 12-month trends.
- **Leaderboards reward verified activity only.**

| Score input | Weight |
|---|---|
| Attended session | +10 |
| Attended hour | +4 |
| Distinct active day (members) | +2 |
| Longest streak day in period (members) | +3 |
| Consistency 0–1, weeks with a rehearsal (bands) | ×40 |
| Event participation | +15 |
| Distinct collaborator (members) | +1 |
| No-show | **−12** |

- Booking count is displayed separately and never raises a score. Members with zero verified activity are omitted.
- Highlights: most active, most hours, highest attendance, most consistent, most collaborative, top member per role.
- Admin exports: CSV for bookings, members and activity. CSV cells are guarded against formula injection. A printable semester report is available.

### 3.8 Events
- Types: performance, festival (e.g. NAAD), jam, audition, competition, workshop, rehearsal, meeting.
- Lifecycle: draft → published → completed or cancelled. Publishing notifies all active members once.
- RSVP is `going` / `interested` / `cancelled`. Capacity is enforced under a row lock, and registration can be closed.
- Teams and lineup: performer, organizer, volunteer and crew, either a member or a whole band.
- Marking attendance writes activity: performers get `performance`, everyone else gets `event_participation`.

### 3.9 Equipment
- Inventory fields: category, brand, quantity, condition (`new` … `out_of_service`), storage location, notes, image.
- Maintenance log; condition is updated from each entry.
- Retired items stay in the database (`is_active = false`).
- Member requests can be linked to one of the member's bookings. Availability = quantity − approved/issued quantity.
- Lifecycle: pending → approved/rejected → issued → returned. The member can cancel while the request is pending.

### 3.10 Community and notifications
- Club announcements need `announcements.manage`. Band announcements can be posted by that band's leader or co-leaders.
- Both support pinning, priority and archiving.
- In-app notification centre with categories: booking, band, event, announcement, reminder, membership, admin.
- Per-category preferences. `membership` and `admin` notices always deliver.
- `dedupe_key` prevents duplicate notices for the same fact.
- Booking reminders go out `reminderMinutesBefore` the start, once per booking.
- Optional Web Push (VAPID) through the service worker.

### 3.11 Admin console
Overview, Members, Bands, Bookings, Room & schedule, Events, Equipment, Announcements, Analytics, Moderation, Roles & admins, Audit log, Club settings. Navigation is separate from the member app. Pages are filtered by permission, and non-admins get a 404 rather than a hint that the console exists.

### 3.12 PWA and mobile
- Installable: manifest, maskable icons, app shortcuts (Book, Bookings, Bands, Check in).
- Custom install banner plus iOS "Add to Home Screen" instructions.
- Offline shell and an `/offline` page.
- Bottom navigation (Home · **Book** · Bands · Activity · Profile) with safe-area handling. Phones get bottom sheets, desktops get centred dialogs.
- Synthesised pentatonic click sounds and haptic ticks. Both can be muted.
- Dark and light themes; reduced-motion respected.

## 4. Key product decisions and assumptions

| Decision | Rationale |
|---|---|
| Activity comes only from verified attendance (check-in code or admin), event participation, or approved contributions | Stops stat inflation through fake reservations. |
| No-shows subtract from leaderboard scores; booking count is shown but never scored | Removes the incentive to spam bookings. |
| Timezone is Asia/Kolkata everywhere; conversion uses a fixed +05:30 offset | India has no DST since 1945. Formatting always passes `timeZone`. |
| Batch badge `K` + last two digits of the entry year | Matches BIT Mesra convention (K24). |
| Roll number is admin-only and unique | Used for verification; it is personal data. |
| A moderation action counts as active from `starts_at − 2 min` | `starts_at` defaults to the DB clock while the app compares with its own clock; this tolerance absorbs clock skew. |
| Members may cancel inside the cutoff during the first 15 minutes after creating a booking (if it hasn't started) | Otherwise a short-notice booking (min notice 30 < cutoff 60) could never be undone. |
| Bookings by an actor with `bookings.manage` are confirmed immediately | An admin creating a booking is the approval. |
| Admin `override` skips duration, notice, advance window and quotas | Overlap, opening hours, blocks, buffer and eligibility are **never** skipped. |
| Room-banned members can still be added as participants | A room ban restricts booking, not playing with your band. Suspended, pending, rejected and removed users can never be participants. |
| Only approved, active members can book, and every participant must be an active member | No outsiders in the room. |
| A suspension or room ban cancels the member's own future bookings in that window | The room is freed immediately. |
| Removal resets role to `member`, ends band memberships (promoting a successor where needed), cancels future bookings and deletes sessions | Removal is the strongest action; reinstatement starts clean. |
| Bookings, audit logs, booking events and moderation actions are never hard-deleted | Permanent history. Enforced by DB triggers. |
| Seed data is flagged | `is_demo = true`, `@demo.dhwani.local` emails, `demo-…` ids, and `[demo]` notes on equipment. `--reset-demo` removes only those rows. |
| First super admin comes from the `SUPER_ADMIN_EMAILS` env var and requires a provider-verified email | No secret setup endpoint and no hardcoded password. |
| Default theme is dark | Studio-at-night identity. Light theme fully supported. |

## Update — Keys, equipment, notifications, meetings, communications

### Key management (highest priority)
- **Always visible:** every page shows a key strip in the header: current holder, since when, a status dot and a link to `/keys`. If nobody has recorded the keys it reads "Holder not updated"; the app never guesses a holder. The strip turns amber when the viewer must confirm a handover, and red when the keys are reported missing.
- **`/keys`** shows a status card with the current holder, since when, who handed over, the previous holder and the last update. It has two actions:
  - **I have the keys** (with a confirm step).
  - **Transfer keys:** search for a member, add an optional note, review, then confirm.
  - Below them is a parcel-tracking-style timeline: newest first, grouped by day, with a "current status" step at the top and paging to older entries.
- **Who recorded it:** every movement stores the previous holder, new holder, the person who recorded it (always the signed-in user), the time, an optional note, and a confirmation state. Confirmation states are self-reported, awaiting, confirmed, disputed, superseded, or recorded by an admin.
- **Recipient confirmation:** when someone records a handover to another member, the recipient must confirm it or dispute it with a reason. Disputes alert everyone who can manage keys.
- **`/admin/keys`:** correct the holder, record an offline handover, mark keys missing or recovered, and add notes. It also lists unconfirmed handovers and disputes (with resolve), exports CSV, and can add more key sets (`club_keys` supports any number; one is primary).
- **History is permanent:** a database trigger blocks any UPDATE or DELETE on `key_movements`. Corrections are new rows that point at the record they correct.

### Equipment status & repairs
- **Status board:** each item shows one of four statuses: GREEN working, RED damaged/do not use, YELLOW under repair, GREY not verified. Each item has a detail page with photos, the open issue, a repair timeline, previous problems and status history.
- **Report an issue:** any active member can report a problem, including for gear that isn't in the inventory yet. Reports take up to 6 photos; the server checks the file contents, re-encodes them to WebP and strips location data.
- **Repair flow:** reported → acknowledged → in progress → waiting for parts → repaired → verified → closed. "Repaired" does **not** make an item green; only the separate *verify* step does.

### Notifications
- **Channels:**
  - **In-app:** a bell with an unread count.
  - **Push:** the browser permission prompt is soft and never shown on the first visit.
  - **Email:** sent through Cloudflare Email Service, falling back to Resend.
- **Email queue:** emails are queued in the same database transaction as the change that triggers them. A background job sends them after the response (`after()`) and again from cron. Each email has a unique dedupe key, failures are retried with backoff, and the admin email log at `/admin/email-log` lets admins retry failures.
- **Critical notices** always arrive even if the member muted that kind of notification: keys handed to you, keys missing, disputes, membership actions, urgent announcements and required meetings.

### Meetings
- **Admin meeting scheduler:** set the audience, agenda and an optional link, then publish. Publishing sends invitations in-app, by email and by push.
- **RSVP:** Going, Maybe or Not going.
- **Reminders:** configurable, 24 hours and 1 hour before by default. Rescheduling bumps the meeting version, which voids older reminders.
- **Calendar:** published meetings appear on the club calendar.

### Communications
- **`/admin/communications`** is a bulk email composer:
  - formatting is limited to safe Markdown, with a live preview of the branded email;
  - recipient groups: active members, all registered members, an academic year, band leaders, specific bands, the core team, or selected members;
  - an exact recipient count, a test email, scheduling, and a final confirmation with a warning for large sends.
- **Delivery:** each recipient gets their own copy. Admins see delivery history, can inspect failures, and can retry failed emails only.
- **Announcements:** can be normal, important or urgent, with start and expiry times, a target audience and optional acknowledgement. Important and urgent ones show as a banner on the dashboard. Alerts are sent exactly once.

### Sign-in
- **Methods:** Google, an **email one-time code** (Better Auth `emailOTP`), or email and password. Codes are 6 digits, stored hashed, expire after 10 minutes and allow 3 attempts. Passwords are always hashed.
- **Pre-hijack protection:** if someone registered a password for an email they never verified, that password is discarded the first time the real owner proves the inbox (by Google or by a code).
