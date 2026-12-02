/**
 * Development seed — realistic DEMO data for Dhwani OS.
 *
 *   pnpm db:seed                 create demo data (no-op if it already exists)
 *   pnpm db:seed --reset-demo    remove every demo row, then create it again
 *   pnpm db:seed --reset-demo --only-reset   remove demo data and stop
 *
 * Everything created here is identifiable: demo accounts use @demo.dhwani.local emails and
 * `demo-…` ids, and rows carry is_demo = true wherever the table has that column. Real
 * members and their data are never touched.
 *
 * Refuses to run with NODE_ENV=production unless --force-demo is passed.
 * The run is reproducible: a seeded PRNG drives every "random" choice.
 */
import "dotenv/config";
import { hashPassword } from "better-auth/crypto";
import { like, sql } from "drizzle-orm";
import { db, pool, type Tx } from "../src/db";
import {
  accounts,
  announcements,
  auditLogs,
  bandMembers,
  bandMembershipHistory,
  bandOpenPositions,
  bands,
  bandActivities,
  bookingEvents,
  bookingParticipants,
  bookings,
  clubMemberships,
  equipment,
  equipmentMaintenance,
  equipmentRequests,
  eventParticipants,
  eventRegistrations,
  events,
  moderationActions,
  notificationPreferences,
  notifications,
  userProfiles,
  users,
} from "../src/db/schema";
import { mergeWindows, type WeeklyWindow } from "../src/lib/availability";
import type { ExperienceLevel, MusicalRole } from "../src/lib/constants";
import type { ClubRole } from "../src/lib/permissions";
import { addDays, fromLocal, localDateOf, weekdayOf } from "../src/lib/time";
import { ensureBaseline } from "../src/server/baseline";
import { recordBookingAttendance, recordEventActivity } from "../src/server/services/activity";
import { getSettings } from "../src/server/settings";

const args = new Set(process.argv.slice(2));
const DEMO_DOMAIN = "demo.dhwani.local";
const DEMO_PASSWORD = "dhwani-demo-2026";
/** equipment has no is_demo column, so demo items are tagged through their notes. */
const DEMO_NOTE = "[demo]";
const DAY = 86_400_000;
const MIN = 60_000;

/* ───────────────────────── Deterministic randomness ───────────────────────── */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261202);
const chance = (p: number) => rand() < p;
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
function sample<T>(list: readonly T[], n: number): T[] {
  const copy = [...list];
  const out: T[] = [];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]!);
  return out;
}
function weighted<T>(items: readonly T[], weight: (t: T) => number): T {
  const total = items.reduce((n, i) => n + weight(i), 0);
  let r = rand() * total;
  for (const i of items) {
    r -= weight(i);
    if (r <= 0) return i;
  }
  return items[items.length - 1]!;
}

/* ───────────────────────── Demo cast (fictional people) ───────────────────────── */

type Person = {
  key: string;
  name: string;
  role: MusicalRole;
  year: number;
  dept: string;
  genres: string[];
  instruments: string[];
  level: ExperienceLevel;
  club?: ClubRole;
  pending?: boolean;
  /** How often this person turns up — drives varied contribution graphs. */
  drive: number;
  bio?: string;
};

const CSE = "Computer Science & Engineering";
const ECE = "Electronics & Communication";
const EEE = "Electrical & Electronics";
const MECH = "Mechanical Engineering";
const AIML = "Artificial Intelligence & ML";

const PEOPLE: Person[] = [
  { key: "admin", name: "Ishaan Verma", role: "guitarist", year: 4, dept: CSE, genres: ["Rock", "Blues", "Fusion"], instruments: ["Electric Guitar", "Acoustic Guitar"], level: "advanced", club: "admin", drive: 5, bio: "Demo admin. Runs soundcheck and the booking sheet." },
  { key: "moderator", name: "Meher Kapoor", role: "vocalist", year: 3, dept: ECE, genres: ["Sufi", "Bollywood", "Indie"], instruments: ["Vocals", "Harmonium"], level: "advanced", club: "moderator", drive: 4, bio: "Demo moderator. Keeps the jam room friendly." },
  { key: "aarav", name: "Aarav Sinha", role: "drummer", year: 3, dept: MECH, genres: ["Rock", "Metal", "Funk"], instruments: ["Drums", "Cajon"], level: "advanced", drive: 6, bio: "Metronome with opinions." },
  { key: "tanvi", name: "Tanvi Bhattacharya", role: "vocalist", year: 2, dept: "Biotechnology", genres: ["Hindustani Classical", "Fusion", "Ghazal"], instruments: ["Vocals", "Harmonium"], level: "advanced", drive: 6 },
  { key: "kabir", name: "Kabir Anand", role: "bassist", year: 4, dept: EEE, genres: ["Funk", "Jazz", "Rock"], instruments: ["Bass Guitar"], level: "advanced", drive: 5 },
  { key: "riya", name: "Riya Deshmukh", role: "keyboardist", year: 2, dept: CSE, genres: ["Pop", "Indie", "Lo-fi"], instruments: ["Keyboard", "Synth"], level: "intermediate", drive: 5 },
  { key: "dev", name: "Devansh Rathore", role: "guitarist", year: 3, dept: AIML, genres: ["Metal", "Rock", "Punk"], instruments: ["Electric Guitar"], level: "advanced", drive: 5 },
  { key: "ananya", name: "Ananya Iyer", role: "violinist", year: 3, dept: "Mathematics & Computing", genres: ["Carnatic", "Fusion", "Folk"], instruments: ["Violin"], level: "advanced", drive: 4 },
  { key: "zoya", name: "Zoya Mirza", role: "vocalist", year: 1, dept: "Architecture", genres: ["Indie", "Acoustic", "R&B"], instruments: ["Vocals", "Ukulele"], level: "intermediate", drive: 4 },
  { key: "pranav", name: "Pranav Kulkarni", role: "percussionist", year: 2, dept: "Chemical Engineering", genres: ["Hindustani Classical", "Fusion", "Folk"], instruments: ["Tabla", "Dholak", "Cajon"], level: "advanced", drive: 5 },
  { key: "sneha", name: "Sneha Pillai", role: "pianist", year: 4, dept: ECE, genres: ["Jazz", "Blues", "Pop"], instruments: ["Piano", "Keyboard"], level: "advanced", drive: 3 },
  { key: "arjun", name: "Arjun Mehta", role: "guitarist", year: 2, dept: CSE, genres: ["Indie", "Acoustic", "Bollywood"], instruments: ["Acoustic Guitar", "Ukulele"], level: "intermediate", drive: 4 },
  { key: "nikita", name: "Nikita Sahay", role: "producer", year: 3, dept: AIML, genres: ["Electronic", "Lo-fi", "Hip-Hop"], instruments: ["DAW / Production", "Synth"], level: "intermediate", drive: 4 },
  { key: "yash", name: "Yash Thakur", role: "drummer", year: 1, dept: "Civil Engineering", genres: ["Rock", "Punk", "Indie"], instruments: ["Drums"], level: "intermediate", drive: 4 },
  { key: "ira", name: "Ira Banerjee", role: "flautist", year: 2, dept: "Physics", genres: ["Hindustani Classical", "Fusion", "Folk"], instruments: ["Flute"], level: "advanced", drive: 3 },
  { key: "rohan", name: "Rohan Chatterjee", role: "bassist", year: 2, dept: MECH, genres: ["Metal", "Rock", "Funk"], instruments: ["Bass Guitar"], level: "intermediate", drive: 4 },
  { key: "saanvi", name: "Saanvi Reddy", role: "vocalist", year: 3, dept: "Pharmacy", genres: ["Bollywood", "Pop", "Sufi"], instruments: ["Vocals"], level: "intermediate", drive: 3 },
  { key: "aditya", name: "Aditya Ghosh", role: "sound_engineer", year: 4, dept: EEE, genres: ["Rock", "Electronic", "Fusion"], instruments: ["DAW / Production"], level: "advanced", drive: 3, bio: "If it hums, I can fix it." },
  { key: "mira", name: "Mira Fernandes", role: "keyboardist", year: 1, dept: CSE, genres: ["Jazz", "R&B", "Pop"], instruments: ["Keyboard", "Piano"], level: "intermediate", drive: 3 },
  { key: "vihaan", name: "Vihaan Joshi", role: "guitarist", year: 1, dept: ECE, genres: ["Blues", "Rock", "Indie"], instruments: ["Electric Guitar"], level: "beginner", drive: 3 },
  { key: "pooja", name: "Pooja Nair", role: "composer", year: 4, dept: "Mathematics & Computing", genres: ["Fusion", "Carnatic", "Acoustic"], instruments: ["Keyboard", "Vocals"], level: "advanced", drive: 2 },
  { key: "kunal", name: "Kunal Bose", role: "guitarist", year: 2, dept: "Production Engineering", genres: ["Hip-Hop", "Lo-fi", "Indie"], instruments: ["Electric Guitar", "DAW / Production"], level: "intermediate", drive: 3 },
  { key: "diya", name: "Diya Agarwal", role: "vocalist", year: 2, dept: "Management", genres: ["Pop", "R&B", "Indie"], instruments: ["Vocals"], level: "beginner", drive: 2 },
  { key: "samar", name: "Samar Qureshi", role: "percussionist", year: 3, dept: "Civil Engineering", genres: ["Sufi", "Folk", "Fusion"], instruments: ["Cajon", "Dholak"], level: "intermediate", drive: 3 },
  { key: "lavanya", name: "Lavanya Menon", role: "violinist", year: 1, dept: "Biotechnology", genres: ["Carnatic", "Indie", "Acoustic"], instruments: ["Violin"], level: "intermediate", drive: 2 },
  { key: "harsh", name: "Harsh Vardhan", role: "bassist", year: 1, dept: AIML, genres: ["Funk", "Pop", "Rock"], instruments: ["Bass Guitar", "Acoustic Guitar"], level: "beginner", drive: 2 },
  { key: "esha", name: "Esha Malhotra", role: "pianist", year: 5, dept: "Architecture", genres: ["Jazz", "Acoustic", "Ghazal"], instruments: ["Piano"], level: "advanced", drive: 1 },
  { key: "naman", name: "Naman Tripathi", role: "other", year: 6, dept: "Physics", genres: ["Folk", "Hindustani Classical"], instruments: ["Sitar"], level: "professional", drive: 1, bio: "Research scholar, sitar on weekends." },
  // Pending applicants
  { key: "applicant-ritika", name: "Ritika Saxena", role: "vocalist", year: 1, dept: CSE, genres: ["Bollywood", "Pop"], instruments: ["Vocals"], level: "beginner", pending: true, drive: 0 },
  { key: "applicant-om", name: "Om Prakash Jha", role: "drummer", year: 1, dept: MECH, genres: ["Rock", "Metal"], instruments: ["Drums"], level: "intermediate", pending: true, drive: 0 },
  { key: "applicant-fatima", name: "Fatima Sheikh", role: "guitarist", year: 2, dept: ECE, genres: ["Indie", "Acoustic"], instruments: ["Acoustic Guitar"], level: "intermediate", pending: true, drive: 0 },
];

type BandSeed = {
  name: string;
  slug: string;
  tagline: string;
  description: string;
  genre: string;
  genres: string[];
  color: string;
  rehearsal: string;
  members: Array<[key: string, instrument: MusicalRole]>;
  open: Array<[MusicalRole, string]>;
  pending?: boolean;
  drive: number;
};

const BANDS: BandSeed[] = [
  { name: "Raat Ke Raag", slug: "raat-ke-raag", tagline: "Midnight ragas, amplified.", description: "A fusion outfit that bends Hindustani melodies around funk grooves. Usually found in the room after 10 pm.", genre: "Fusion", genres: ["Hindustani Classical", "Funk"], color: "#c6f432", rehearsal: "Tue & Fri nights, 10 pm onwards", members: [["tanvi", "vocalist"], ["pranav", "percussionist"], ["kabir", "bassist"], ["ananya", "violinist"], ["ira", "flautist"]], open: [["keyboardist", "Someone comfortable comping in odd meters."]], drive: 6 },
  { name: "Static Monsoon", slug: "static-monsoon", tagline: "Loud guitars, wet weather.", description: "Four-piece alt-rock band writing originals about hostel life and long train rides home.", genre: "Rock", genres: ["Indie", "Punk"], color: "#ff6b4a", rehearsal: "Mon / Wed / Sat evenings", members: [["admin", "guitarist"], ["aarav", "drummer"], ["rohan", "bassist"], ["zoya", "vocalist"]], open: [], drive: 6 },
  { name: "Chai & Distortion", slug: "chai-and-distortion", tagline: "Two sugars, drop D.", description: "Heavy riffs, heavier breakdowns. The reason the amp has a 'do not exceed' sticker.", genre: "Metal", genres: ["Rock", "Punk"], color: "#e4572e", rehearsal: "Thursday late night", members: [["dev", "guitarist"], ["yash", "drummer"], ["harsh", "bassist"]], open: [["vocalist", "Screams welcome, cleans appreciated."], ["guitarist", "Rhythm guitar for live sets."]], drive: 4 },
  { name: "Neeli Dhoop", slug: "neeli-dhoop", tagline: "Songs for slow Sundays.", description: "Acoustic indie collective — fingerstyle guitar, keys and three-part harmonies.", genre: "Indie", genres: ["Acoustic", "Pop"], color: "#7fb4ff", rehearsal: "Sunday mornings", members: [["arjun", "guitarist"], ["moderator", "vocalist"], ["riya", "keyboardist"], ["samar", "percussionist"], ["lavanya", "violinist"]], open: [["bassist", "Upright or electric, both fine."]], drive: 5 },
  { name: "Tapri Tapes", slug: "tapri-tapes", tagline: "Beats brewed at the tea stall.", description: "Lo-fi and hip-hop producers who sample campus sounds and occasionally let a guitarist in.", genre: "Lo-fi", genres: ["Hip-Hop", "Electronic"], color: "#b79cff", rehearsal: "Whenever the room is free after midnight", members: [["nikita", "producer"], ["kunal", "guitarist"], ["mira", "keyboardist"], ["diya", "vocalist"]], open: [["drummer", "Pocket player for live shows."]], drive: 3 },
  { name: "Third Bell", slug: "third-bell", tagline: "Blues after the last class.", description: "New blues trio waiting on approval. First gig: the canteen steps.", genre: "Blues", genres: ["Jazz", "Rock"], color: "#f2c14e", rehearsal: "To be decided", members: [["vihaan", "guitarist"], ["sneha", "pianist"], ["saanvi", "vocalist"]], open: [["drummer", "Brushes and shuffles."]], pending: true, drive: 0 },
];

const uid = (key: string) => `demo-${key}`;
const emailOf = (p: Person) => (p.key === "admin" || p.key === "moderator" ? p.key : p.name.toLowerCase().replace(/[^a-z]+/g, ".")) + `@${DEMO_DOMAIN}`;

/* ───────────────────────── Reset ───────────────────────── */

/**
 * Remove every demo row in FK-safe order.
 *
 * bookings, booking_events, audit_logs and moderation_actions are protected by triggers that
 * forbid DELETE (history is permanent in production). The owner of those tables may disable
 * its own triggers, so we switch exactly those four off for the duration of this transaction
 * and re-enable them before commit. This is deliberately NOT `SET session_replication_role =
 * replica`: that needs superuser (unavailable on Neon) and would also skip foreign-key
 * checks, hiding mistakes in the delete order.
 */
async function resetDemo(): Promise<number> {
  const guarded: Array<[table: string, trigger: string]> = [
    ["bookings", "bookings_no_delete"],
    ["booking_events", "booking_events_append_only"],
    ["audit_logs", "audit_logs_append_only"],
    ["moderation_actions", "moderation_actions_no_delete"],
  ];
  return db.transaction(async (tx) => {
    const demoUsers = (await tx.select({ id: users.id }).from(users).where(like(users.email, `%@${DEMO_DOMAIN}`))).map((u) => u.id);
    for (const [table, trigger] of guarded) await tx.execute(sql.raw(`ALTER TABLE "${table}" DISABLE TRIGGER "${trigger}"`));

    const U = demoUsers.length ? sql`(${sql.join(demoUsers.map((id) => sql`${id}`), sql`, `)})` : sql`(NULL)`;
    const K = sql`(SELECT id FROM bookings WHERE is_demo OR requested_by IN ${U} OR created_by IN ${U})`;
    const B = sql`(SELECT id FROM bands WHERE is_demo OR created_by IN ${U})`;
    const E = sql`(SELECT id FROM events WHERE is_demo OR created_by IN ${U})`;
    const Q = sql`(SELECT id FROM equipment WHERE notes LIKE ${`${DEMO_NOTE}%`})`;

    const statements = [
      sql`DELETE FROM notifications WHERE user_id IN ${U}`,
      sql`DELETE FROM equipment_requests WHERE user_id IN ${U} OR booking_id IN ${K} OR equipment_id IN ${Q}`,
      sql`DELETE FROM equipment_maintenance WHERE recorded_by IN ${U} OR equipment_id IN ${Q}`,
      sql`DELETE FROM equipment WHERE id IN ${Q}`,
      sql`DELETE FROM announcements WHERE author_id IN ${U} OR band_id IN ${B}`,
      sql`DELETE FROM member_activities WHERE user_id IN ${U} OR booking_id IN ${K} OR event_id IN ${E} OR band_id IN ${B}`,
      sql`DELETE FROM band_activities WHERE band_id IN ${B} OR booking_id IN ${K} OR event_id IN ${E}`,
      sql`DELETE FROM booking_attendance WHERE booking_id IN ${K} OR user_id IN ${U} OR recorded_by IN ${U}`,
      sql`DELETE FROM booking_participants WHERE booking_id IN ${K} OR user_id IN ${U}`,
      sql`DELETE FROM booking_events WHERE booking_id IN ${K} OR actor_id IN ${U}`,
      sql`UPDATE bookings SET decided_by = NULL WHERE decided_by IN ${U} AND id NOT IN ${K}`,
      sql`UPDATE bookings SET cancelled_by = NULL WHERE cancelled_by IN ${U} AND id NOT IN ${K}`,
      sql`DELETE FROM bookings WHERE id IN ${K} OR band_id IN ${B}`,
      sql`DELETE FROM event_participants WHERE event_id IN ${E} OR user_id IN ${U} OR band_id IN ${B} OR added_by IN ${U}`,
      sql`DELETE FROM event_registrations WHERE event_id IN ${E} OR user_id IN ${U}`,
      sql`DELETE FROM events WHERE id IN ${E}`,
      sql`DELETE FROM band_invitations WHERE band_id IN ${B} OR invitee_id IN ${U} OR inviter_id IN ${U}`,
      sql`DELETE FROM band_join_requests WHERE band_id IN ${B} OR user_id IN ${U}`,
      sql`UPDATE band_join_requests SET decided_by = NULL WHERE decided_by IN ${U}`,
      sql`DELETE FROM band_membership_history WHERE band_id IN ${B} OR user_id IN ${U}`,
      sql`UPDATE band_membership_history SET actor_id = NULL WHERE actor_id IN ${U}`,
      sql`DELETE FROM band_members WHERE band_id IN ${B} OR user_id IN ${U}`,
      sql`UPDATE bands SET decided_by = NULL WHERE decided_by IN ${U} AND id NOT IN ${B}`,
      sql`DELETE FROM bands WHERE id IN ${B}`,
      sql`DELETE FROM moderation_actions WHERE user_id IN ${U} OR created_by IN ${U}`,
      sql`UPDATE moderation_actions SET reversed_by = NULL WHERE reversed_by IN ${U}`,
      sql`DELETE FROM room_blocks WHERE created_by IN ${U}`,
      sql`DELETE FROM audit_logs WHERE actor_id IN ${U} OR entity_type = 'seed'`,
      sql`UPDATE club_memberships SET decided_by = NULL WHERE decided_by IN ${U}`,
      sql`UPDATE member_permissions SET granted_by = NULL WHERE granted_by IN ${U}`,
      sql`UPDATE club_settings SET updated_by = NULL WHERE updated_by IN ${U}`,
      sql`UPDATE equipment_requests SET decided_by = NULL WHERE decided_by IN ${U}`,
      sql`UPDATE member_activities SET verified_by = NULL WHERE verified_by IN ${U}`,
      // profiles, memberships, sessions, accounts, preferences, push subscriptions cascade.
      sql`DELETE FROM users WHERE id IN ${U}`,
    ];
    for (const s of statements) await tx.execute(s);

    for (const [table, trigger] of guarded) await tx.execute(sql.raw(`ALTER TABLE "${table}" ENABLE TRIGGER "${trigger}"`));
    return demoUsers.length;
  });
}

/* ───────────────────────── Seed ───────────────────────── */

type Slot = { start: Date; end: Date };

/** Non-overlapping session slots for one local day, generated left to right inside the open windows. */
function daySlots(date: string, windows: WeeklyWindow[], busyChance: number): Slot[] {
  const weekday = weekdayOf(date);
  const weekend = weekday === 0 || weekday === 6;
  const merged = mergeWindows(windows).get(weekday) ?? [];
  const out: Slot[] = [];
  for (const [open, close] of merged) {
    // People practise in the evening on weekdays and from late morning on weekends.
    let cursor = Math.max(open, weekend ? 600 : 1050);
    const stop = Math.min(close, 1410); // keep seeded sessions inside the day
    while (cursor < stop) {
      const duration = pick([60, 60, 90, 90, 120] as const);
      if (cursor + duration > stop) break;
      if (chance(busyChance)) out.push({ start: fromLocal(date, cursor), end: fromLocal(date, cursor + duration) });
      cursor += duration + pick([0, 30, 30, 60, 90] as const);
    }
  }
  return out;
}

async function seed() {
  const now = new Date();
  const today = localDateOf(now);
  const settings = await getSettings(db);
  const intakeYear = Number(settings.club.academicYearStart.slice(0, 4));
  const devLogin = process.env.ENABLE_DEV_LOGIN === "true" && process.env.NODE_ENV !== "production";
  const passwordHash = devLogin ? await hashPassword(DEMO_PASSWORD) : null;

  const [room] = await db.execute<{ id: string }>(sql`SELECT id FROM rooms WHERE is_active ORDER BY created_at LIMIT 1`).then((r) => r.rows);
  if (!room) throw new Error("No active room — baseline failed?");
  const windows = (
    await db.execute<{ weekday: number; start_minute: number; end_minute: number }>(
      sql`SELECT weekday, start_minute, end_minute FROM room_availability WHERE room_id = ${room.id}`,
    )
  ).rows.map((w) => ({ weekday: w.weekday, startMinute: w.start_minute, endMinute: w.end_minute }));

  const adminId = uid("admin");
  const moderatorId = uid("moderator");
  const active = PEOPLE.filter((p) => !p.pending);
  const person = new Map(PEOPLE.map((p) => [uid(p.key), p]));
  const counts = { bookings: 0, completed: 0, cancelled: 0, noShow: 0, upcoming: 0, attendance: 0, eventActivities: 0 };

  /* ── People ── */
  await db.transaction(async (tx) => {
    const joinedBase = now.getTime() - 170 * DAY;
    await tx.insert(users).values(
      PEOPLE.map((p, i) => ({
        id: uid(p.key),
        name: p.name,
        email: emailOf(p),
        emailVerified: true,
        createdAt: new Date(joinedBase + i * 3_600_000),
      })),
    );
    const programme = (year: number) => (year === 6 ? "MTECH" : year === 5 ? "IMSC" : "BTECH");
    await tx.insert(userProfiles).values(
      PEOPLE.map((p, i) => {
        const entryYear = intakeYear - (p.year - 1);
        return {
          userId: uid(p.key),
          fullName: p.name,
          displayName: p.name.split(" ")[0]!,
          collegeEmail: null,
          rollNo: `${programme(p.year)}/${10101 + i * 37}/${String(entryYear).slice(2)}`,
          entryYear,
          academicYear: p.year,
          department: p.dept,
          primaryRole: p.role,
          secondaryRoles: [] as MusicalRole[],
          instruments: p.instruments,
          genres: p.genres,
          bio: p.bio ?? null,
          experienceLevel: p.level,
          lookingForBand: !BANDS.some((b) => b.members.some(([k]) => k === p.key)) && !p.pending,
          isDemo: true,
          onboardedAt: new Date(joinedBase + i * 3_600_000),
        };
      }),
    );
    await tx.insert(clubMemberships).values(
      PEOPLE.map((p, i) => ({
        userId: uid(p.key),
        status: p.pending ? ("pending" as const) : ("active" as const),
        role: p.club ?? ("member" as const),
        appliedAt: p.pending ? new Date(now.getTime() - (i % 3 + 1) * DAY) : new Date(joinedBase + i * 3_600_000),
        decidedAt: p.pending ? null : new Date(joinedBase + i * 3_600_000 + DAY),
        decidedBy: p.pending || p.key === "admin" ? null : adminId,
        joinedAt: p.pending ? null : new Date(joinedBase + i * 3_600_000 + DAY),
      })),
    );
    await tx.insert(notificationPreferences).values(PEOPLE.map((p) => ({ userId: uid(p.key) })));
    if (passwordHash) {
      // Same shape Better Auth writes for email+password sign-up (providerId "credential").
      await tx.insert(accounts).values(
        PEOPLE.map((p) => ({ id: `demo-cred-${p.key}`, accountId: uid(p.key), providerId: "credential", userId: uid(p.key), password: passwordHash })),
      );
    }
  });

  /* ── Bands ── */
  const bandIds = new Map<string, string>();
  const bandCreated = new Date(now.getTime() - 160 * DAY);
  for (const b of BANDS) {
    await db.transaction(async (tx) => {
      const leader = uid(b.members[0]![0]);
      const [row] = await tx
        .insert(bands)
        .values({
          name: b.name,
          slug: b.slug,
          tagline: b.tagline,
          description: b.description,
          primaryGenre: b.genre,
          secondaryGenres: b.genres,
          accentColor: b.color,
          rehearsalInfo: b.rehearsal,
          status: b.pending ? "pending" : "approved",
          createdBy: leader,
          decidedBy: b.pending ? null : adminId,
          decidedAt: b.pending ? null : new Date(bandCreated.getTime() + DAY),
          isDemo: true,
          createdAt: b.pending ? new Date(now.getTime() - 2 * DAY) : bandCreated,
        })
        .returning({ id: bands.id });
      const bandId = row!.id;
      bandIds.set(b.slug, bandId);
      const joined = b.pending ? new Date(now.getTime() - 2 * DAY) : bandCreated;
      await tx.insert(bandMembers).values(
        b.members.map(([key, instrument], i) => ({ bandId, userId: uid(key), role: i === 0 ? ("leader" as const) : ("member" as const), instrument, joinedAt: joined })),
      );
      await tx.insert(bandMembershipHistory).values(
        b.members.map(([key], i) => ({ bandId, userId: uid(key), action: i === 0 ? "founded" : "joined", actorId: leader, createdAt: joined })),
      );
      if (b.open.length) await tx.insert(bandOpenPositions).values(b.open.map(([role, note]) => ({ bandId, role, note })));
    });
  }
  const approved = BANDS.filter((b) => !b.pending);

  /* ── Bookings ── */
  type Plan = { slot: Slot; band: BandSeed | null; requester: string; people: string[]; title: string; purpose: string };
  const plan = (slot: Slot): Plan => {
    if (chance(0.55)) {
      const band = weighted(approved, (b) => b.drive);
      return {
        slot,
        band,
        requester: uid(band.members[0]![0]),
        people: band.members.map(([k]) => uid(k)),
        title: `${band.name} — ${pick(["rehearsal", "set run-through", "new song", "tightening up", "jam"])}`,
        purpose: "Rehearsal",
      };
    }
    const requester = weighted(active, (p) => p.drive);
    const friends = chance(0.4) ? sample(active.filter((p) => p.key !== requester.key), int(1, 2)) : [];
    return {
      slot,
      band: null,
      requester: uid(requester.key),
      people: [uid(requester.key), ...friends.map((f) => uid(f.key))],
      title: pick(["Solo practice", "Scales & warm-ups", "Working on a cover", "Riff writing", "Vocal practice", "Recording a demo", "Rudiments"]),
      purpose: pick(["Practice", "Practice", "Jam", "Recording"]),
    };
  };

  async function insertBooking(tx: Tx, p: Plan, status: "confirmed" | "completed" | "cancelled" | "no_show" | "pending") {
    const created = new Date(p.slot.start.getTime() - int(1, 6) * DAY - int(0, 600) * MIN);
    const [row] = await tx
      .insert(bookings)
      .values({
        roomId: room!.id,
        title: p.title,
        type: p.band ? "band" : "individual",
        bandId: p.band ? bandIds.get(p.band.slug)! : null,
        requestedBy: p.requester,
        createdBy: p.requester,
        startsAt: p.slot.start,
        endsAt: p.slot.end,
        purpose: p.purpose,
        status,
        cancelledBy: status === "cancelled" ? p.requester : null,
        cancelledAt: status === "cancelled" ? new Date(p.slot.start.getTime() - int(3, 30) * 3_600_000) : null,
        cancelReason: status === "cancelled" ? pick(["Lab ran late", "Half the band has a quiz", "Not feeling well", "Clashes with a club meeting"]) : null,
        isDemo: true,
        createdAt: created < now ? created : now,
      })
      .returning();
    await tx.insert(bookingParticipants).values(p.people.map((userId) => ({ bookingId: row!.id, userId })));
    const trail: (typeof bookingEvents.$inferInsert)[] = [
      { bookingId: row!.id, actorId: p.requester, action: "created", toStatus: status === "pending" ? "pending" : "confirmed", createdAt: row!.createdAt },
    ];
    if (status === "cancelled") {
      trail.push({ bookingId: row!.id, actorId: p.requester, action: "cancelled", fromStatus: "confirmed", toStatus: "cancelled", reason: row!.cancelReason, createdAt: row!.cancelledAt! });
    }
    if (status === "completed" || status === "no_show") {
      trail.push({ bookingId: row!.id, actorId: adminId, action: status === "completed" ? "completed" : "marked_no_show", fromStatus: "confirmed", toStatus: status, createdAt: new Date(p.slot.end.getTime() + 30 * MIN) });
    }
    await tx.insert(bookingEvents).values(trail);
    counts.bookings++;
    return row!;
  }

  // ~5 months of history, generated one day at a time so slots can never collide.
  for (let back = 150; back >= 1; back--) {
    const date = addDays(today, -back);
    const weekday = weekdayOf(date);
    const slots = daySlots(date, windows, weekday === 0 || weekday === 6 ? 0.45 : 0.6).filter((s) => s.end < now);
    if (slots.length === 0) continue;
    await db.transaction(async (tx) => {
      for (const slot of slots) {
        const p = plan(slot);
        const roll = rand();
        const status = roll < 0.8 ? "completed" : roll < 0.91 ? "cancelled" : "no_show";
        const row = await insertBooking(tx, p, status);
        if (status === "cancelled") counts.cancelled++;
        else if (status === "no_show") counts.noShow++;
        else {
          counts.completed++;
          // Not everyone makes every session; the requester nearly always does.
          const present = p.people.filter((id, i) => (i === 0 ? chance(0.95) : chance(0.45 + 0.08 * (person.get(id)?.drive ?? 3))));
          if (present.length === 0) present.push(p.people[0]!);
          for (const userId of present) {
            // Through the real service: this is what writes member_activities / band_activities.
            await recordBookingAttendance(tx, row, userId, chance(0.7) ? "check_in" : "admin", chance(0.7) ? userId : adminId);
            counts.attendance++;
          }
          await tx.execute(sql`UPDATE booking_attendance SET checked_in_at = ${new Date(slot.start.getTime() + int(-5, 12) * MIN).toISOString()}::timestamptz WHERE booking_id = ${row.id}`);
        }
      }
    });
  }

  // The next ten days: confirmed sessions (and one awaiting approval). The DB exclusion
  // constraint guards these, and the per-day generator never produces overlaps anyway.
  const upcomingSlots: Slot[] = [];
  for (let ahead = 0; ahead <= 10 && upcomingSlots.length < 12; ahead++) {
    const candidates = daySlots(addDays(today, ahead), windows, 0.5).filter((s) => s.start.getTime() > now.getTime() + 90 * MIN);
    upcomingSlots.push(...candidates.slice(0, 2));
  }
  await db.transaction(async (tx) => {
    for (const [i, slot] of upcomingSlots.slice(0, 12).entries()) {
      await insertBooking(tx, plan(slot), i === 7 ? "pending" : "confirmed");
      counts.upcoming++;
    }
  });

  /* ── Events ── */
  const at = (dayOffset: number, minute: number) => fromLocal(addDays(today, dayOffset), minute);
  const EVENTS = [
    { slug: "auditions-2026", title: "Dhwani Auditions '26", type: "audition" as const, venue: "Music Room", start: at(-112, 17 * 60), end: at(-112, 21 * 60), color: "#f2c14e", description: "Open auditions for the new batch — vocals, strings, keys and percussion. Bring one prepared piece.", capacity: 80 },
    { slug: "live-jam-2026", title: "Live Jam", type: "performance" as const, venue: "IC Arena", start: at(-70, 18 * 60), end: at(-70, 22 * 60), color: "#ff6b4a", description: "The club's annual one-night showdown: every band, one stage, no backing tracks.", capacity: null },
    { slug: "mixing-workshop", title: "Workshop: Mixing a Live Band", type: "workshop" as const, venue: "Seminar Hall 2", start: at(-30, 15 * 60), end: at(-30, 17 * 60 + 30), color: "#7fb4ff", description: "Gain staging, monitor mixes and taming feedback, with the club's own desk. Hands-on.", capacity: 40 },
    { slug: "club-meeting-weekly", title: "Club Meeting: NAAD planning", type: "meeting" as const, venue: "Music Room", start: at(2, 18 * 60), end: at(2, 19 * 60), color: "#9aa58f", description: "Slot allocation, volunteer roles and the set order for NAAD. All members welcome.", capacity: null },
    { slug: "open-jam-night", title: "Open Jam Night", type: "jam" as const, venue: "Amphitheatre steps", start: at(5, 19 * 60), end: at(5, 22 * 60), color: "#c6f432", description: "Bring an instrument, call a tune. Twelve-bar blues until someone suggests something harder.", capacity: 60 },
    { slug: "naad-27", title: "NAAD '27", type: "festival" as const, venue: "BIT Mesra main stage", start: at(75, 10 * 60), end: at(77, 23 * 60), color: "#ff6b4a", description: "Three days of sonic architecture — the inter-college music festival hosted by Dhwani.", capacity: null },
  ];
  const eventIds = new Map<string, string>();
  await db.transaction(async (tx) => {
    for (const e of EVENTS) {
      const [row] = await tx
        .insert(events)
        .values({
          title: e.title,
          slug: e.slug,
          type: e.type,
          description: e.description,
          venue: e.venue,
          startsAt: e.start,
          endsAt: e.end,
          status: e.end < now ? "completed" : "published",
          registrationOpen: e.end > now,
          capacity: e.capacity,
          accentColor: e.color,
          createdBy: adminId,
          publishedAt: new Date(Math.min(now.getTime(), e.start.getTime() - 14 * DAY)),
          isDemo: true,
        })
        .returning({ id: events.id });
      eventIds.set(e.slug, row!.id);
      const going = sample(active, e.type === "meeting" ? 12 : int(10, 20));
      await tx.insert(eventRegistrations).values(
        going.map((p) => ({ eventId: row!.id, userId: uid(p.key), status: chance(0.85) ? ("going" as const) : ("interested" as const), registeredAt: new Date(Math.min(now.getTime(), e.start.getTime() - int(1, 10) * DAY)) })),
      );
      if (e.end >= now) continue;

      const minutes = Math.round((e.end.getTime() - e.start.getTime()) / MIN);
      const attendees = going.filter(() => chance(0.75));
      if (e.slug === "live-jam-2026") {
        // Bands performed; their members get a verified performance, the band gets an event activity.
        for (const b of approved.slice(0, 4)) {
          const bandId = bandIds.get(b.slug)!;
          await tx.insert(eventParticipants).values({ eventId: row!.id, bandId, role: "performer", attended: true, addedBy: adminId });
          await tx.insert(bandActivities).values({ bandId, type: "performance", occurredOn: localDateOf(e.start), occurredAt: e.start, durationMinutes: 45, attendees: b.members.length, eventId: row!.id, description: `Performed at ${e.title}` });
          for (const [key] of b.members) {
            await recordEventActivity(tx, { userId: uid(key), eventId: row!.id, type: "performance", occurredAt: e.start, durationMinutes: 45, description: `Performed at ${e.title} with ${b.name}`, bandId, verifiedBy: adminId });
            counts.eventActivities++;
          }
        }
        await tx.insert(eventParticipants).values([
          { eventId: row!.id, userId: uid("aditya"), role: "crew" as const, attended: true, addedBy: adminId },
          { eventId: row!.id, userId: moderatorId, role: "organizer" as const, attended: true, addedBy: adminId },
        ]);
      }
      const performers = new Set(e.slug === "live-jam-2026" ? approved.slice(0, 4).flatMap((b) => b.members.map(([k]) => uid(k))) : []);
      for (const p of attendees) {
        if (performers.has(uid(p.key))) continue;
        await recordEventActivity(tx, { userId: uid(p.key), eventId: row!.id, type: "event_participation", occurredAt: e.start, durationMinutes: Math.min(minutes, 180), description: `Attended ${e.title}`, verifiedBy: adminId });
        counts.eventActivities++;
      }
    }
  });

  /* ── Announcements, equipment, moderation, notifications ── */
  await db.transaction(async (tx) => {
    await tx.insert(announcements).values([
      { title: "NAAD '27 band slots open", body: "Registrations for club bands close in two weeks. Sets are 25 minutes including changeover — send your tentative setlist to the core team.", priority: "important", pinned: true, authorId: adminId, createdAt: new Date(now.getTime() - 2 * DAY) },
      { title: "New drum heads on the kit", body: "Snare and both toms have fresh heads. Please retune gently and log anything that feels off under Equipment.", authorId: moderatorId, createdAt: new Date(now.getTime() - 5 * DAY) },
      { title: "Check in when you practise", body: "Scan the QR by the door at the start of every session. Only checked-in sessions count towards your activity graph and the leaderboard.", authorId: adminId, createdAt: new Date(now.getTime() - 12 * DAY) },
      { title: "Room closed during end-sems?", body: "The room stays open through exams with the usual hours. Keep it down after midnight — the hostel next door is revising too.", authorId: moderatorId, createdAt: new Date(now.getTime() - 20 * DAY) },
    ]);
    await tx.insert(announcements).values({ title: "Setlist locked for the jam", body: "Opening with the new one, closing with the long one. Thursday rehearsal is a full run-through.", scope: "band", bandId: bandIds.get("static-monsoon")!, authorId: adminId, createdAt: new Date(now.getTime() - 3 * DAY) });

    const note = (text: string) => `${DEMO_NOTE} ${text}`;
    const gear = await tx
      .insert(equipment)
      .values([
        { name: "Yamaha Pacifica 112V", category: "guitar" as const, brand: "Yamaha", quantity: 1, condition: "good" as const, storageLocation: "Rack A", notes: note("Club electric. 10–46 strings.") },
        { name: "Cort AD810 Acoustic", category: "guitar" as const, brand: "Cort", quantity: 2, condition: "fair" as const, storageLocation: "Rack A", notes: note("One has a high action past the 9th fret.") },
        { name: "Ibanez GSR200 Bass", category: "bass" as const, brand: "Ibanez", quantity: 1, condition: "good" as const, storageLocation: "Rack A", notes: note("4-string, active EQ.") },
        { name: "Pearl Roadshow 5-piece Kit", category: "drums" as const, brand: "Pearl", quantity: 1, condition: "good" as const, storageLocation: "Room, back wall", notes: note("Hi-hat, crash, ride included.") },
        { name: "Snare Drum 14\"", category: "drums" as const, brand: "Pearl", quantity: 1, condition: "needs_repair" as const, storageLocation: "Room, back wall", notes: note("Strainer does not hold tension.") },
        { name: "Casio CT-X5000", category: "keyboard" as const, brand: "Casio", quantity: 1, condition: "good" as const, storageLocation: "Keys stand", notes: note("61 keys, with sustain pedal.") },
        { name: "Shure SM58", category: "microphone" as const, brand: "Shure", quantity: 4, condition: "good" as const, storageLocation: "Mic drawer", notes: note("Vocal mics. Wipe grilles after use.") },
        { name: "Shure SM57", category: "microphone" as const, brand: "Shure", quantity: 2, condition: "good" as const, storageLocation: "Mic drawer", notes: note("Snare / amp mics.") },
        { name: "Focusrite Scarlett 2i2", category: "audio_interface" as const, brand: "Focusrite", quantity: 1, condition: "new" as const, storageLocation: "Locked cabinet", notes: note("Ask an admin for the key.") },
        { name: "JBL EON 712 PA Speaker", category: "speaker" as const, brand: "JBL", quantity: 2, condition: "good" as const, storageLocation: "Room, front", notes: note("Powered. Never unplug while on.") },
        { name: "Marshall MG30 Guitar Amp", category: "amplifier" as const, brand: "Marshall", quantity: 1, condition: "good" as const, storageLocation: "Room, left", notes: note("Please keep master below 6.") },
        { name: "Laney RB2 Bass Amp", category: "amplifier" as const, brand: "Laney", quantity: 1, condition: "out_of_service" as const, storageLocation: "Store room", notes: note("Blown speaker — awaiting replacement.") },
        { name: "XLR Cable 5 m", category: "cable" as const, brand: null, quantity: 8, condition: "fair" as const, storageLocation: "Cable crate", notes: note("Two are crackly; marked with red tape.") },
        { name: "Instrument Cable 3 m", category: "cable" as const, brand: null, quantity: 6, condition: "good" as const, storageLocation: "Cable crate", notes: note("Coil over-under, please.") },
        { name: "Boom Mic Stand", category: "stand" as const, brand: null, quantity: 5, condition: "good" as const, storageLocation: "Room, corner", notes: note("One clutch is loose.") },
      ])
      .returning({ id: equipment.id, name: equipment.name });
    const gearId = (name: string) => gear.find((g) => g.name.startsWith(name))!.id;
    await tx.insert(equipmentMaintenance).values([
      { equipmentId: gearId("Pearl Roadshow"), description: "Replaced snare and tom heads, retuned the kit.", conditionAfter: "good", performedAt: new Date(now.getTime() - 6 * DAY), recordedBy: moderatorId },
      { equipmentId: gearId("Yamaha Pacifica"), description: "Restrung and set intonation.", conditionAfter: "good", performedAt: new Date(now.getTime() - 40 * DAY), recordedBy: adminId },
      { equipmentId: gearId("Laney RB2"), description: "Speaker cone torn during Live Jam load-out. Sent for quote.", conditionAfter: "out_of_service", performedAt: new Date(now.getTime() - 68 * DAY), recordedBy: adminId },
      { equipmentId: gearId("Snare Drum"), description: "Strainer slipping; needs a replacement throw-off.", conditionAfter: "needs_repair", performedAt: new Date(now.getTime() - 4 * DAY), recordedBy: uid("aarav") },
    ]);
    await tx.insert(equipmentRequests).values([
      { equipmentId: gearId("Focusrite"), userId: uid("nikita"), quantity: 1, status: "pending", note: "Recording vocals for the Tapri Tapes EP this weekend." },
      { equipmentId: gearId("Shure SM58"), userId: uid("tanvi"), quantity: 2, status: "pending", note: "Extra vocal mics for Friday's rehearsal." },
    ]);

    await tx.insert(moderationActions).values([
      { userId: uid("vihaan"), type: "warning", reason: "Left the amp on overnight after a late session.", startsAt: new Date(now.getTime() - 25 * DAY), createdBy: moderatorId, createdAt: new Date(now.getTime() - 25 * DAY) },
      { userId: uid("kunal"), type: "room_ban", reason: "Three no-shows in two weeks.", startsAt: new Date(now.getTime() - 45 * DAY), endsAt: new Date(now.getTime() - 31 * DAY), createdBy: adminId, createdAt: new Date(now.getTime() - 45 * DAY) },
    ]);

    await tx.insert(notifications).values([
      { userId: adminId, category: "admin", title: "3 membership applications waiting", body: "Ritika, Om Prakash and Fatima applied to join.", href: "/admin/members?status=pending", dedupeKey: "seed:pending-members" },
      { userId: adminId, category: "admin", title: "Band awaiting approval", body: "Third Bell submitted a band request.", href: "/admin/bands", dedupeKey: "seed:pending-band" },
      { userId: adminId, category: "admin", title: "Equipment needs attention", body: "Snare Drum 14\" was marked as needing repair.", href: "/admin/equipment", dedupeKey: "seed:equipment" },
      { userId: adminId, category: "band", title: "Rohan checked in", body: "Static Monsoon rehearsal attendance was recorded.", href: "/bands/static-monsoon", dedupeKey: "seed:band", readAt: new Date(now.getTime() - DAY) },
      { userId: adminId, category: "event", title: "Open Jam Night is published", body: "Members can RSVP now.", href: "/events", dedupeKey: "seed:event" },
    ]);

    await tx.insert(auditLogs).values([
      { actorId: adminId, action: "seed.demo_data", entityType: "seed", entityId: "demo", metadata: { members: PEOPLE.length, bands: BANDS.length, bookings: counts.bookings } },
      { actorId: adminId, action: "band.approve", entityType: "band", entityId: bandIds.get("static-monsoon")!, metadata: { demo: true } },
      { actorId: moderatorId, action: "moderation.warning", entityType: "user", entityId: uid("vihaan"), metadata: { demo: true } },
      { actorId: adminId, action: "event.publish", entityType: "event", entityId: eventIds.get("open-jam-night")!, metadata: { demo: true } },
    ]);
  });

  /* ── Summary ── */
  console.log("\n✓ Demo data created (all rows are marked as demo)\n");
  console.table({
    "members (active)": active.length,
    "applicants (pending)": PEOPLE.length - active.length,
    "bands (approved / pending)": `${approved.length} / ${BANDS.length - approved.length}`,
    "bookings total": counts.bookings,
    "  completed (attended)": counts.completed,
    "  cancelled": counts.cancelled,
    "  no-show": counts.noShow,
    "  upcoming": counts.upcoming,
    "attendance marks": counts.attendance,
    "event activities": counts.eventActivities,
    events: EVENTS.length,
  });
  if (devLogin) {
    console.log("Demo sign-in (development only — password login is disabled in production):");
    console.log(`  admin      admin@${DEMO_DOMAIN}`);
    console.log(`  moderator  moderator@${DEMO_DOMAIN}`);
    console.log(`  member     ${emailOf(PEOPLE[2]!)}`);
    console.log(`  pending    ${emailOf(PEOPLE.find((p) => p.pending)!)}`);
    console.log(`  password   ${DEMO_PASSWORD}\n`);
  } else {
    console.log("ENABLE_DEV_LOGIN is not \"true\": demo accounts were created without passwords and cannot sign in.\n");
  }
}

async function main() {
  if (process.env.NODE_ENV === "production" && !args.has("--force-demo")) {
    throw new Error("Refusing to seed demo data with NODE_ENV=production. Pass --force-demo if you really mean it.");
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  await ensureBaseline(db);

  const existing = await db.select({ id: users.id }).from(users).where(like(users.email, `%@${DEMO_DOMAIN}`)).limit(1);
  if (args.has("--reset-demo")) {
    const removed = await resetDemo();
    console.log(`✓ removed demo data (${removed} demo accounts)`);
    if (args.has("--only-reset")) return;
  } else if (existing.length > 0) {
    console.log("Demo data already present — nothing to do. Use --reset-demo to rebuild it.");
    return;
  }
  await seed();
}

main()
  .catch((err) => {
    console.error("\n✗ seed failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
