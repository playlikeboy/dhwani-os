import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { clubKeys, keyMovements, notifications, emailDeliveryLogs, auditLogs } from "@/db/schema";
import {
  adminAddKeyNote,
  adminCorrectHolder,
  adminMarkMissing,
  adminMarkRecovered,
  adminOfflineHandover,
  claimKeys,
  confirmHandover,
  disputeHandover,
  getKeyStatus,
  getPrimaryKeyId,
  keyAdminQueues,
  listMovements,
  pendingConfirmationsFor,
  resolveKeyDispute,
  transferKeys,
} from "@/server/services/keys";
import { actorFor, closeDb, createUser, db, member, resetDb } from "../helpers";

let keyId: string;
beforeEach(async () => {
  await resetDb();
  keyId = (await getPrimaryKeyId(db))!;
});
afterAll(closeDb);

const status = () => getKeyStatus(db, keyId).then((s) => s!);

describe("key status", () => {
  it("starts with no holder — never invents one", async () => {
    const s = await status();
    expect(s.status).toBe("unknown");
    expect(s.holder).toBeNull();
    expect(s.isPrimary).toBe(true);
  });

  it("member assigns keys to themselves", async () => {
    const rahul = await member({ name: "Rahul" });
    await claimKeys(db, rahul, { keyId });
    const s = await status();
    expect(s.status).toBe("with_member");
    expect(s.holder?.name).toBe("Rahul");
    expect(s.holderSince).toBeInstanceOf(Date);
    expect(s.latest?.type).toBe("self_assigned");
    expect(s.latest?.recordedBy.id).toBe(rahul.userId);
    expect(s.latest?.confirmation).toBe("self_reported");
    await expect(claimKeys(db, rahul, { keyId })).rejects.toThrow(/already/);
  });

  it("pending / non-members cannot record key movements", async () => {
    const pending = await member({ status: "pending" });
    await expect(claimKeys(db, pending, { keyId })).rejects.toThrow();
    const rahul = await member();
    const outsider = await createUser({ status: "pending" });
    await expect(transferKeys(db, rahul, { keyId, toUserId: outsider })).rejects.toThrow(/active Dhwani member/);
  });

  it("member assigns keys to another member, recorder identity preserved, recipient must confirm", async () => {
    const rahul = await member({ name: "Rahul" });
    const priya = await member({ name: "Priya" });
    await claimKeys(db, rahul, { keyId });
    const { movementId } = await transferKeys(db, rahul, { keyId, toUserId: priya.userId, note: "after practice" });
    const s = await status();
    expect(s.holder?.id).toBe(priya.userId);
    expect(s.latest?.from?.id).toBe(rahul.userId);
    expect(s.latest?.recordedBy.id).toBe(rahul.userId);
    expect(s.latest?.confirmation).toBe("awaiting");
    expect(s.latest?.note).toBe("after practice");
    expect(s.previousHolder?.id).toBe(rahul.userId);

    const pending = await pendingConfirmationsFor(db, priya.userId);
    expect(pending.map((p) => p.movementId)).toEqual([movementId]);

    // Recipient notified in-app (critical) and by email (queued in the outbox)
    const notes = await db.select().from(notifications).where(eq(notifications.userId, priya.userId));
    expect(notes).toHaveLength(1);
    const mails = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.userId, priya.userId));
    expect(mails).toHaveLength(1);

    // Only the recipient may respond
    await expect(confirmHandover(db, rahul, { movementId })).rejects.toThrow(/Only the recipient/);
    await confirmHandover(db, priya, { movementId });
    expect((await status()).latest?.confirmation).toBe("confirmed");
    await expect(confirmHandover(db, priya, { movementId })).rejects.toThrow(/already/);
    expect(await pendingConfirmationsFor(db, priya.userId)).toHaveLength(0);
  });

  it("recipient disputes a handover → dispute opened, managers alerted, admin resolves", async () => {
    const admin = await member({ role: "admin" });
    const rahul = await member({ name: "Rahul" });
    const priya = await member({ name: "Priya" });
    const { movementId } = await transferKeys(db, rahul, { keyId, toUserId: priya.userId });
    const { disputeId } = await disputeHandover(db, priya, { movementId, reason: "I never got them, Rahul still has them" });
    const s = await status();
    expect(s.latest?.confirmation).toBe("disputed");
    expect(s.latest?.disputeReason).toMatch(/never got them/);
    expect(s.openDisputes).toBe(1);
    const adminNotes = await db.select().from(notifications).where(eq(notifications.userId, admin.userId));
    expect(adminNotes.some((n) => /disputed/.test(n.title))).toBe(true);

    await adminCorrectHolder(db, admin, { keyId, toUserId: rahul.userId, reason: "Rahul confirmed in person he still has them" });
    await resolveKeyDispute(db, admin, { disputeId, resolutionNote: "Corrected to Rahul" });
    const after = await status();
    expect(after.holder?.id).toBe(rahul.userId);
    expect(after.openDisputes).toBe(0);
    expect(after.latest?.type).toBe("admin_correction");
    expect(after.latest?.correctsMovementId).toBe(movementId);
    // The original (incorrect) record is still there
    const { items } = await listMovements(db, keyId);
    expect(items.map((i) => i.type)).toEqual(["admin_correction", "handover"]);
  });

  it("multiple transfers produce a correct newest-first chronological history", async () => {
    const [a, b, c] = [await member({ name: "A" }), await member({ name: "B" }), await member({ name: "C" })];
    await claimKeys(db, a, { keyId });
    const m1 = await transferKeys(db, a, { keyId, toUserId: b.userId });
    await confirmHandover(db, b, { movementId: m1.movementId });
    const m2 = await transferKeys(db, b, { keyId, toUserId: c.userId });
    await confirmHandover(db, c, { movementId: m2.movementId });
    const { items } = await listMovements(db, keyId);
    expect(items.map((i) => `${i.from?.name ?? "-"}>${i.to?.name}`)).toEqual(["B>C", "A>B", "->A"]);
    expect(items.map((i) => i.confirmation)).toEqual(["confirmed", "confirmed", "self_reported"]);
    for (let i = 1; i < items.length; i++) expect(items[i - 1]!.occurredAt >= items[i]!.occurredAt).toBe(true);
  });

  it("history paginates with a cursor", async () => {
    const people = await Promise.all(Array.from({ length: 5 }, (_, i) => member({ name: `P${i}` })));
    for (const p of people) await claimKeys(db, p, { keyId });
    const first = await listMovements(db, keyId, { limit: 2 });
    expect(first.items).toHaveLength(2);
    const second = await listMovements(db, keyId, { limit: 2, before: first.next! });
    const third = await listMovements(db, keyId, { limit: 2, before: second.next! });
    const all = [...first.items, ...second.items, ...third.items].map((i) => i.to?.name);
    expect(all).toEqual(["P4", "P3", "P2", "P1", "P0"]);
    expect(third.next).toBeNull();
  });

  it("an unconfirmed handover is superseded when the keys move again", async () => {
    const [a, b, c] = [await member(), await member(), await member()];
    const m1 = await transferKeys(db, a, { keyId, toUserId: b.userId });
    await claimKeys(db, c, { keyId });
    await expect(confirmHandover(db, b, { movementId: m1.movementId })).rejects.toThrow(/moved again/);
    const { items } = await listMovements(db, keyId);
    expect(items[1]!.confirmation).toBe("superseded");
  });

  it("stays consistent under concurrent updates", async () => {
    const people = await Promise.all(Array.from({ length: 8 }, () => member()));
    const results = await Promise.allSettled(people.map((p) => claimKeys(db, p, { keyId })));
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    const [k] = await db.select().from(clubKeys).where(eq(clubKeys.id, keyId));
    const { items } = await listMovements(db, keyId, { limit: 50 });
    expect(items).toHaveLength(8);
    expect(k!.version).toBe(8);
    // Current holder is exactly the latest movement's recipient
    expect(k!.currentHolderId).toBe(items[0]!.to!.id);
    expect(k!.lastMovementId).toBe(items[0]!.id);
    // Each movement's `from` is the previous movement's `to` — no lost updates
    for (let i = 0; i < items.length - 1; i++) expect(items[i]!.from?.id).toBe(items[i + 1]!.to?.id);
  });

  it("stale screens are rejected with expectedVersion", async () => {
    const [a, b] = [await member(), await member()];
    const v = (await status()).version;
    await claimKeys(db, a, { keyId, expectedVersion: v });
    await expect(claimKeys(db, b, { keyId, expectedVersion: v })).rejects.toThrow(/moment ago/);
  });

  it("missing → recovered, unknown states, and admin-only controls", async () => {
    const admin = await member({ role: "admin" });
    const rahul = await member();
    await claimKeys(db, rahul, { keyId });
    await expect(adminMarkMissing(db, rahul, { keyId, note: "lost them??" })).rejects.toThrow();
    await adminMarkMissing(db, admin, { keyId, note: "Not found after evening session" });
    let s = await status();
    expect(s.status).toBe("missing");
    expect(s.holder).toBeNull();
    await expect(adminMarkMissing(db, admin, { keyId, note: "again again" })).rejects.toThrow(/already/);
    // Missing alert reaches every active member, including by email
    const rahulNotes = await db.select().from(notifications).where(eq(notifications.userId, rahul.userId));
    expect(rahulNotes.some((n) => /missing/.test(n.title))).toBe(true);

    await adminMarkRecovered(db, admin, { keyId, toUserId: null, note: "Found at the guard desk" });
    s = await status();
    expect(s.status).toBe("unknown");
    expect(s.holder).toBeNull();

    await adminOfflineHandover(db, admin, { keyId, fromUserId: null, toUserId: rahul.userId, note: "Handed over at the gate" });
    s = await status();
    expect(s.holder?.id).toBe(rahul.userId);
    expect(s.latest?.confirmation).toBe("admin_recorded");

    await adminAddKeyNote(db, admin, { keyId, note: "Spare key with faculty advisor" });
    s = await status();
    expect(s.holder?.id).toBe(rahul.userId); // notes don't move keys
    expect(s.latest?.type).toBe("offline_handover");
  });

  it("history is immutable and every change is audited", async () => {
    const rahul = await member();
    await claimKeys(db, rahul, { keyId });
    await expect(db.execute(sql`DELETE FROM key_movements`)).rejects.toThrow();
    await expect(db.execute(sql`UPDATE key_movements SET note = 'x'`)).rejects.toThrow();
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, keyId));
    expect(logs.map((l) => l.action)).toContain("key.self_assigned");
  });

  it("admin queues list unconfirmed handovers and disputes", async () => {
    const [a, b] = [await member(), await member()];
    await transferKeys(db, a, { keyId, toUserId: b.userId });
    const q = await keyAdminQueues(db);
    expect(q.awaiting).toHaveLength(1);
    expect(q.awaiting[0]!.recipientId).toBe(b.userId);
    expect(q.disputes).toHaveLength(0);
  });

  it("a member's own actor id is the recorder, regardless of input", async () => {
    const [a, b] = [await member(), await member()];
    // Extra fields such as recordedBy are ignored by validation
    await transferKeys(db, a, { keyId, toUserId: b.userId, recordedBy: b.userId } as never);
    const [m] = await db.select().from(keyMovements);
    expect(m!.recordedBy).toBe(a.userId);
    void actorFor;
  });
});
