import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditLogs, bookings, notifications, roomAvailability, roomOpenOverrides } from "@/db/schema";
import { addDays, fromLocal, parseHm } from "@/lib/time";
import type { Actor } from "@/server/actor";
import { AppError, type ErrorCode } from "@/server/errors";
import { checkIn, createBooking, getSchedule } from "@/server/services/bookings";
import {
  cancelRoomBlock,
  createRoomBlock,
  getRoomAdmin,
  getRooms,
  listRoomBlocks,
  rotateCheckInCode,
  setWeeklyAvailability,
  updateRoom,
} from "@/server/services/rooms";
import { closeDb, db, defaultRoom, member, resetDb } from "../helpers";

const MON = "2027-01-04";
const TUE = addDays(MON, 1);
const at = (d: string, hm: string) => fromLocal(d, parseHm(hm));
const NOW = at(MON, "10:00");

async function expectErr(p: Promise<unknown>, code: ErrorCode, match?: RegExp) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (match) expect((e as AppError).message).toMatch(match);
    return;
  }
  throw new Error(`expected ${code} but the call succeeded`);
}

const book = (actor: Actor, date: string, start: string, end: string) =>
  createBooking(db, actor, { title: "Jam", type: "individual", startsAt: at(date, start), endsAt: at(date, end) }, NOW);

let admin: Actor;
let alice: Actor;
let roomId: string;

beforeEach(async () => {
  await resetDb();
  admin = await member({ role: "admin" });
  alice = await member({ name: "Alice" });
  roomId = (await defaultRoom()).id;
});
afterAll(closeDb);

describe("room configuration", () => {
  it("never exposes the check-in code to members", async () => {
    const list = await getRooms(db);
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty("checkInCode");
    expect(list[0]!.windows).toHaveLength(12);
    await expectErr(getRoomAdmin(db, alice, roomId), "FORBIDDEN");
    const full = await getRoomAdmin(db, admin, roomId);
    expect(full.checkInCode.length).toBeGreaterThan(8);
  });

  it("updates room details with an audit entry", async () => {
    await expectErr(updateRoom(db, alice, roomId, { capacity: 99 }), "FORBIDDEN");
    await expectErr(updateRoom(db, admin, roomId, { capacity: 0 }), "VALIDATION");
    const r = await updateRoom(db, admin, roomId, { name: "Jam Room", capacity: 8 });
    expect(r).toMatchObject({ name: "Jam Room", capacity: 8 });
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, "room.update"));
    expect(logs).toHaveLength(1);
  });

  it("rotating the code invalidates the old one", async () => {
    const old = (await getRoomAdmin(db, admin, roomId)).checkInCode;
    const b = await book(alice, MON, "18:00", "19:00");
    await expectErr(rotateCheckInCode(db, alice, roomId), "FORBIDDEN");
    const { checkInCode } = await rotateCheckInCode(db, admin, roomId);
    expect(checkInCode).not.toBe(old);
    await expectErr(checkIn(db, alice, b.id, old, at(MON, "18:05")), "VALIDATION");
    await expect(checkIn(db, alice, b.id, checkInCode, at(MON, "18:05"))).resolves.toBeTruthy();
  });
});

describe("weekly schedule", () => {
  it("replaces the schedule and changes what can be booked", async () => {
    await db.delete(roomOpenOverrides); // test the plain weekly windows, not the academic calendar
    await expectErr(book(alice, TUE, "10:00", "11:00"), "VALIDATION");
    const existing = await book(alice, MON, "18:00", "19:00");
    await expectErr(setWeeklyAvailability(db, alice, roomId, []), "FORBIDDEN");
    const res = await setWeeklyAvailability(
      db,
      admin,
      roomId,
      [
        { weekday: 2, startMinute: 540, endMinute: 780 },
        { weekday: 2, startMinute: 900, endMinute: 1440 },
      ],
      NOW,
    );
    expect(res.windows).toHaveLength(2);
    expect(res.bookingsOutsideNewHours).toEqual([existing.id]); // Monday is now closed
    await expect(book(alice, TUE, "10:00", "11:00")).resolves.toBeTruthy();
    await expectErr(book(alice, TUE, "13:00", "14:00"), "VALIDATION");
    const rows = await db.select().from(roomAvailability).where(eq(roomAvailability.roomId, roomId));
    expect(rows).toHaveLength(2);
    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, "room.set_availability"));
    expect((log!.metadata as { before: unknown[] }).before).toHaveLength(12);
  });

  it("rejects invalid or overlapping windows", async () => {
    await expectErr(setWeeklyAvailability(db, admin, roomId, [{ weekday: 7, startMinute: 0, endMinute: 60 }]), "VALIDATION");
    await expectErr(setWeeklyAvailability(db, admin, roomId, [{ weekday: 1, startMinute: 600, endMinute: 540 }]), "VALIDATION");
    await expectErr(setWeeklyAvailability(db, admin, roomId, [{ weekday: 1, startMinute: 0, endMinute: 1500 }]), "VALIDATION");
    await expectErr(
      setWeeklyAvailability(db, admin, roomId, [
        { weekday: 1, startMinute: 0, endMinute: 600 },
        { weekday: 1, startMinute: 540, endMinute: 900 },
      ]),
      "VALIDATION",
      /overlap/,
    );
    // Nothing changed.
    expect(await db.select().from(roomAvailability).where(eq(roomAvailability.roomId, roomId))).toHaveLength(12);
  });
});

describe("maintenance blocks", () => {
  it("creates a block that stops bookings and shows on the schedule", async () => {
    await expectErr(createRoomBlock(db, alice, { startsAt: at(MON, "18:00"), endsAt: at(MON, "20:00"), reason: "Amp repair" }, NOW), "FORBIDDEN");
    const { block } = await createRoomBlock(db, admin, { startsAt: at(MON, "18:00"), endsAt: at(MON, "20:00"), reason: "Amp repair" }, NOW);
    await expectErr(book(alice, MON, "19:30", "20:30"), "CONFLICT", /Amp repair/);
    const s = await getSchedule(db, alice, { from: at(MON, "00:00"), to: at(TUE, "00:00") });
    expect(s.blocks.map((b) => b.reason)).toEqual(["Amp repair"]);
    expect(await listRoomBlocks(db, alice, {}, NOW)).toHaveLength(1);

    await expectErr(cancelRoomBlock(db, alice, block.id), "FORBIDDEN");
    await cancelRoomBlock(db, admin, block.id, NOW);
    await expectErr(cancelRoomBlock(db, admin, block.id, NOW), "CONFLICT");
    await expect(book(alice, MON, "19:30", "20:30")).resolves.toBeTruthy();
    expect(await listRoomBlocks(db, alice, {}, NOW)).toHaveLength(0);
    expect(await listRoomBlocks(db, admin, { includeCancelled: true }, NOW)).toHaveLength(1);
    expect(await listRoomBlocks(db, alice, { includeCancelled: true }, NOW)).toHaveLength(0);
  });

  it("refuses to silently trample bookings, but can cancel them explicitly", async () => {
    const b = await book(alice, MON, "18:00", "19:00");
    const input = { startsAt: at(MON, "17:30"), endsAt: at(MON, "21:00"), reason: "Fest soundcheck" };
    await expectErr(createRoomBlock(db, admin, input, NOW), "CONFLICT", /1 booking overlap/);
    const res = await createRoomBlock(db, admin, { ...input, cancelConflicts: true }, NOW);
    expect(res.cancelledBookings).toEqual([b.id]);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, b.id));
    expect(row).toMatchObject({ status: "cancelled", cancelledBy: admin.userId, cancelReason: "Room blocked: Fest soundcheck" });
    const notes = await db.select().from(notifications).where(eq(notifications.userId, alice.userId));
    expect(notes.map((n) => n.title)).toContain("Booking cancelled");
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, "room.block_create"));
    expect(logs).toHaveLength(1);
  });

  it("validates the block window", async () => {
    await expectErr(createRoomBlock(db, admin, { startsAt: at(MON, "20:00"), endsAt: at(MON, "18:00"), reason: "x y" }, NOW), "VALIDATION");
    await expectErr(createRoomBlock(db, admin, { startsAt: at(MON, "06:00"), endsAt: at(MON, "07:00"), reason: "Past" }, NOW), "VALIDATION");
    await expectErr(createRoomBlock(db, admin, { startsAt: at(MON, "18:00"), endsAt: at(MON, "19:00"), reason: "" }, NOW), "VALIDATION");
  });
});
