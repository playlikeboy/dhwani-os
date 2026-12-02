# Dhwani OS — Admin Guide

## 1. First super admin (bootstrap)

There is **no** setup endpoint and **no** default password. Pick one of the two methods below.

**A. Environment variable (recommended).**
1. Set `SUPER_ADMIN_EMAILS` on the server. It is comma-separated, e.g. `SUPER_ADMIN_EMAILS="sh20raj@gmail.com"`. That address is already listed in `.env.example`.
2. That person signs in with **Google** and completes onboarding. The account is created `active` with role `super_admin`, skipping approval.
3. This requires `users.email_verified = true`, i.e. Google verified the address. The dev-only password login can never claim it.
4. If the email is added later, the promotion happens on that user's next request (`syncBootstrapAdmin`).
5. Keep the list short. Removing an email from the list does **not** demote anyone; use the Roles page for that.

**B. CLI.** This needs `DATABASE_URL`, which is the security boundary.
```bash
pnpm admin:bootstrap someone@example.com                 # super_admin
pnpm admin:bootstrap someone@example.com --role admin
```
The user must already have signed in with a verified Google email and finished onboarding. The command writes an audit row and is idempotent.

## 2. Roles and admins

Open **Admin → Roles & admins** (`/admin/roles`, needs `roles.manage`).

| Role | Typical holder | Can grant |
|---|---|---|
| super_admin | President / tech lead | any role, the role→permission matrix |
| admin | Executive body | member ↔ moderator for people they outrank |
| moderator | Coordinators | — |
| member | Everyone else | — |

- Only a **super admin** can grant or revoke `admin` and `super_admin`. The last active super admin cannot be demoted or removed.
- Per-member overrides on the member page can grant, revoke or inherit a single permission. You cannot grant a permission you don't hold; super admins always have everything.
- Demoting someone to `member` clears their overrides.

## 3. Approving members and bands

**Members** (`/admin/members?status=pending`). Check the roll number, branch, batch badge (K24 etc.) and email. Then:
- **Approve** → the member is notified and can book immediately.
- **Reject** → a reason is required. A rejected applicant can be approved later.

Applicants can be auto-approved by switching off *Settings → Membership → New members need approval*. This is not recommended: only approved members should be able to book the room.

**Bands** (`/admin/bands`). Pending bands are listed first. Approve, or reject with a reason. Other actions:
- suspend (hidden from discovery, blocks join requests and band bookings);
- reactivate;
- archive (ends memberships, keeps history);
- change leader;
- add or remove members (bypasses the per-member band limit, not the band-size limit).

## 4. The room: schedule, limits, blocks, QR

**Weekly schedule** (`/admin/rooms`). Add windows per weekday in IST (`HH:MM–HH:MM`; `24:00` allowed). Adjacent windows merge.

Default schedule:
- Mon–Fri: 00:00–08:00 and 17:30–24:00.
- Sat–Sun: 00:00–24:00.

Changing the schedule does not cancel existing bookings. The save result lists bookings that now fall outside the new hours.

**Maintenance blocks.** Set a date/time range and a reason. Enable "cancel conflicting bookings" to cancel overlapping live bookings and notify their requesters. Otherwise the block is refused while conflicts exist.

**Check-in QR.**
1. Print the QR from the room card. It encodes `{NEXT_PUBLIC_APP_URL}/check-in?code=<secret>`.
2. Stick it inside the room.
3. **Rotate** the code if it leaks; old printouts stop working.
4. Never share the code in chat groups. Anyone with it can check in while they hold a booking.

**Limits.** Configure in *Settings → Booking rules*; see §8.

## 5. Bookings, attendance and no-shows

`/admin/bookings` provides:
- filter by status, date range and text;
- approve or decline pending bookings;
- cancel any booking before it ends;
- **modify** time, title or notes (re-validated; audited before and after);
- **create on behalf** of a member. *Override* skips duration, notice, advance and quota limits but never overlap, opening hours, blocks or eligibility.

Attendance, from the booking page:
- mark each participant present or absent;
- **Mark no-show** sets `no_show` and removes derived activity;
- **Mark completed**.

Housekeeping runs automatically through cron (§9) and every time the admin overview loads:
- ended bookings with check-ins → `completed`;
- ended bookings without check-ins, after `noShowGraceMinutes` → `no_show`.

The overview flags **"Attendance not recorded"** for ended bookings still `confirmed`.

## 6. Moderation playbook

Three distinct tools. Pick the smallest one that solves the problem. Every action needs a reason and is audited.

| Situation | Action | Notes |
|---|---|---|
| Left the room messy / skipped bookings repeatedly | **Revoke room access** for N days | The member keeps band, event and directory access. Their own future bookings in the window are cancelled. |
| Serious conduct issue under review | **Suspend membership** for N days (or indefinitely) | Total lock-out with a status screen showing the reason and end date. Their own future bookings in the window are cancelled. |
| Left the club / graduated / expelled | **Remove from club** | Ends bands (a successor leader is auto-promoted), cancels future bookings, signs them out everywhere, resets role. Reversible via *Reinstate*. |
| First minor issue | **Warn** | Recorded in history; the member is notified. |

Reverse a ban or suspension from the member page or `/admin/moderation`; the reversal also needs a reason. Restrictions with an end date expire automatically. A second suspension or ban of the same type is refused while one is active; reverse the first one before issuing another.

## 7. Events, announcements, equipment

- **Events** (`/admin/events`):
  - draft → publish (notifies all active members once) → complete, or cancel (notifies registrants);
  - toggle registration; set capacity (cannot go below the current "going" count);
  - manage the lineup and teams (members or bands); mark attendance after the start.
- **Announcements** (`/admin/announcements`): club-wide, with normal or important priority, pin and archive. Band leaders post band announcements from their band page.
- **Equipment** (`/admin/equipment`):
  - add items; retire or restore (never deleted);
  - log maintenance (updates condition);
  - process requests: approve/reject → issue → return. Items marked `needs_repair` or `out_of_service` show up under unresolved issues.

## 8. Settings reference

*Admin → Club settings* (`settings.manage`). Each save is validated server-side and audited with before and after values.

### booking
| Key | Default | Meaning |
|---|---|---|
| defaultDurationMinutes | 60 | Default length of a new booking |
| slotIncrementMinutes | 30 | Grid / alignment: 15, 30 or 60 |
| minDurationMinutes | 30 | Shortest booking |
| maxDurationMinutes | 180 | Longest booking |
| dailyLimit | 2 | Bookings per member per IST day |
| weeklyLimit | 6 | Bookings per member per Mon–Sun week |
| maxAdvanceDays | 14 | How far ahead members can book |
| minNoticeMinutes | 30 | Minimum lead time |
| cancellationCutoffMinutes | 60 | Members can't cancel within this window (15-min grace after creating) |
| bufferMinutes | 0 | Gap enforced between sessions |
| requireApproval | false | New bookings start `pending` |
| maxParticipants | 12 | Per booking (room capacity also applies) |
| checkInEarlyMinutes | 15 | Check-in opens this early |
| noShowGraceMinutes | 60 | Unattended bookings become `no_show` this long after the end |

### club
| Key | Default |
|---|---|
| name | Dhwani |
| fullName | Dhwani — Music Society of BIT Mesra |
| tagline | Make music. Find your people. Own the stage. |
| academicYear | 2026-27 |
| academicYearStart | 2026-07-15 |
| semesterName | Odd Semester 2026 |
| semesterStart / semesterEnd | 2026-07-15 / 2026-12-15 |
| instagramUrl | https://www.instagram.com/dhwani.bitmesra |
| youtubeUrl | https://youtube.com/@dhwani-musicclubbitmesra4525 |

### membership · bands · visibility · activity · notifications
| Section.key | Default | Meaning |
|---|---|---|
| membership.requireApproval | true | New members wait for approval |
| bands.requireApproval | true | New bands wait for approval |
| bands.maxBandsPerMember | 5 | Active band memberships per member |
| bands.maxMembersPerBand | 12 | Band size limit |
| visibility.showBookerNames | true | Off → members see "Reserved" / "Member" |
| visibility.directoryEnabled | true | Musician directory on/off |
| activity.minCountedMinutes | 30 | Shorter attended sessions don't count |
| activity.countEvents | true | Event participation counts as activity |
| notifications.reminderMinutesBefore | 60 | Booking reminder lead time |
| notifications.notifyAdminsOnPending | true | Alert admins about pending items |

## 9. Cron

Schedule `GET /api/cron` every **5–15 minutes**:
```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron
```
It finalises ended bookings, creates booking reminders, and flushes the push queue. It returns JSON counts, and 401 without the right secret. Any scheduler works: system cron, Cloudflare Cron Trigger, GitHub Actions, Vercel Cron.

## 10. Web Push (optional)

1. `npx web-push generate-vapid-keys`
2. Set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:you@example.com`.
3. Rebuild, because the public key is inlined at build time.
4. Members enable push in */settings*. Notifications created in the last 30 minutes for opted-in members are pushed when cron runs. Without keys, push is skipped silently and in-app notifications still work.

## 11. Analytics, exports, reports

- `/admin/analytics`: period filter (week, month, semester, academic year, all time, custom). Shows KPIs, trends, heatmaps, leaderboards, and the "top booking band" separately from the attendance-based ranking.
- CSV exports: `/admin/analytics/export/bookings|members|activity` (`analytics.view`). The members export includes roll number and entry year.
- Semester report: `/admin/analytics/report`. Use *Print / Save as PDF*.

## 12. Audit log

`/admin/audit-logs` (`audit.view`) filters by entity, actor and text. Each row expands to its JSON metadata. Rows cannot be edited or deleted, even with direct SQL; a trigger prevents it.

## 13. Demo data

`pnpm db:seed` creates clearly marked demo data:
- `@demo.dhwani.local` accounts, `is_demo` rows, `[demo]` equipment notes;
- 28 members, 3 applicants, 6 bands, about 5 months of bookings, 6 events and more.

Notes:
- Demo password logins work only when `ENABLE_DEV_LOGIN=true` and outside production.
- `pnpm db:seed --reset-demo` removes and recreates only demo rows. Add `--only-reset` to stop after removal.
- The seed refuses to run in production unless `--force-demo` is passed. **Never seed a production database you care about.**

## Keys
`/admin/keys` (permission `keys.manage`, held by moderators and admins):
- **Correct holder:** sets who really has the keys, or "unknown". The wrong record stays in history and a correction is added that points at it.
- **Offline handover:** records a handover that happened outside the app. It shows as "Recorded by admin".
- **Mark missing / recovered:** marking missing alerts every active member, including by email.
- **Disputes:** correct the holder first, then resolve the dispute with a note.
- **Export CSV** downloads the full movement history.

## Equipment repairs
`/admin/equipment`:
- **Who can use it:** `equipment.repair` gives access to the Repair queue and All reports tabs. `equipment.manage` also gives the Inventory tab.
- **Order:** safety reports come first, then the oldest.
- **Steps:** acknowledge → in progress / waiting for parts → repaired → **verify working**. Only verification turns an item green.
- **Unlisted gear:** link the report to an existing item, or create the item from the report.

## Meetings
`/admin/meetings` (`meetings.manage`):
- **Publishing:** sends the invitations.
- **Rescheduling:** notifies everyone and replaces the reminders.
- **Reminder offsets:** set in Club settings → Meeting reminders.

## Communications
`/admin/communications` (`communications.send`):
- **Before you send:** always check the recipient count and send a test.
- **Retries:** "Retry failed" never re-sends to people who already received the email.
- **Delivery records:** every email the system sends, transactional or bulk, appears in `/admin/email-log`.

## Email provider
Set `EMAIL_FROM` plus either:
- **Cloudflare:** `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_API_TOKEN` (a token with Email Sending permission; the sending domain must be onboarded in Cloudflare Email Service), or
- **Resend:** `RESEND_API_KEY`.

Without either, emails are marked `skipped` in the log; nothing is silently lost.
