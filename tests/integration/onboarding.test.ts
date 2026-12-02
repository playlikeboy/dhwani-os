import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditLogs, clubMemberships, notifications, userProfiles } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { completeOnboarding, syncBootstrapAdmin, updateProfile } from "@/server/services/membership";
import { updateSettingsSection } from "@/server/settings";
import { closeDb, createUser, db, member, resetDb } from "../helpers";

let roll = 0;
const profile = (over: Record<string, unknown> = {}) => ({
  fullName: "Asha Rao",
  displayName: "Asha",
  collegeEmail: "",
  rollNo: `BTECH/1${String(++roll).padStart(4, "0")}/24`,
  entryYear: 2024,
  academicYear: 2,
  department: "Computer Science & Engineering",
  primaryRole: "vocalist",
  secondaryRoles: ["vocalist", "guitarist"],
  instruments: ["Vocals"],
  genres: ["Rock", "Sufi"],
  bio: "",
  experienceLevel: "intermediate",
  ...over,
});

beforeEach(resetDb);
afterAll(closeDb);

describe("onboarding", () => {
  it("a fresh Google user is in the onboarding state and cannot do anything yet", async () => {
    const id = await createUser({ bare: true });
    const actor = await loadActor(db, id);
    expect(actor).toMatchObject({ state: "onboarding", hasProfile: false, isAdmin: false });
    expect(actor!.permissions.size).toBe(0);
  });

  it("creates a pending application and tells the approvers", async () => {
    const admin = await member({ role: "admin" });
    const plain = await member();
    const id = await createUser({ bare: true });
    const res = await completeOnboarding(db, id, profile());
    expect(res.status).toBe("pending");

    const actor = await loadActor(db, id);
    expect(actor).toMatchObject({ state: "pending", role: "member", hasProfile: true, isAdmin: false });

    const [p] = await db.select().from(userProfiles).where(eq(userProfiles.userId, id));
    expect(p).toMatchObject({ displayName: "Asha", entryYear: 2024, primaryRole: "vocalist" });
    // the primary role is never duplicated into secondary roles
    expect(p!.secondaryRoles).toEqual(["guitarist"]);

    const notes = await db.select().from(notifications);
    expect(notes.map((n) => n.userId)).toEqual([admin.userId]);
    expect(notes.some((n) => n.userId === plain.userId)).toBe(false);

    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, id));
    expect(logs.map((l) => l.action)).toContain("membership.applied");
  });

  it("auto-approves when the club does not require approval", async () => {
    const admin = await member({ role: "super_admin" });
    await updateSettingsSection(db, admin.userId, "membership", { requireApproval: false });
    const id = await createUser({ bare: true });
    expect((await completeOnboarding(db, id, profile())).status).toBe("active");
    expect((await loadActor(db, id))!.state).toBe("active");
    const [m] = await db.select().from(clubMemberships).where(eq(clubMemberships.userId, id));
    expect(m!.joinedAt).not.toBeNull();
  });

  it("rejects a second onboarding attempt", async () => {
    const id = await createUser({ bare: true });
    await completeOnboarding(db, id, profile());
    await expect(completeOnboarding(db, id, profile())).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("returns field errors for invalid input and writes nothing", async () => {
    const id = await createUser({ bare: true });
    await expect(completeOnboarding(db, id, profile({ fullName: "", genres: [], rollNo: "" }))).rejects.toMatchObject({
      code: "VALIDATION",
      fields: expect.objectContaining({ fullName: expect.any(String), genres: expect.any(String), rollNo: expect.any(String) }),
    });
    expect(await db.select().from(clubMemberships).where(eq(clubMemberships.userId, id))).toHaveLength(0);
    expect((await loadActor(db, id))!.state).toBe("onboarding");
  });

  it("rejects a duplicate roll number (case-insensitive) with a field error", async () => {
    const a = await createUser({ bare: true });
    const b = await createUser({ bare: true });
    await completeOnboarding(db, a, profile({ rollNo: "BTECH/10066/23" }));
    await expect(completeOnboarding(db, b, profile({ rollNo: "btech/10066/23" }))).rejects.toMatchObject({
      code: "VALIDATION",
      fields: { rollNo: expect.any(String) },
    });
    // the failed transaction left no half-created profile or membership behind
    expect(await db.select().from(userProfiles).where(eq(userProfiles.userId, b))).toHaveLength(0);
    expect(await db.select().from(clubMemberships).where(eq(clubMemberships.userId, b))).toHaveLength(0);
  });

  it("updateProfile also refuses someone else's roll number", async () => {
    const a = await createUser({ bare: true });
    const b = await createUser({ bare: true });
    await completeOnboarding(db, a, profile({ rollNo: "MCA/1/24" }));
    await completeOnboarding(db, b, profile({ rollNo: "MCA/2/24" }));
    await expect(updateProfile(db, b, profile({ rollNo: "MCA/1/24" }))).rejects.toMatchObject({
      code: "VALIDATION",
      fields: { rollNo: expect.any(String) },
    });
    await updateProfile(db, b, profile({ rollNo: "MCA/2/24", displayName: "Renamed" }));
    const [p] = await db.select().from(userProfiles).where(eq(userProfiles.userId, b));
    expect(p!.displayName).toBe("Renamed");
  });
});

describe("super admin bootstrap (SUPER_ADMIN_EMAILS=root@dhwani.test)", () => {
  it("a verified bootstrap email becomes an active super admin on onboarding", async () => {
    const id = await createUser({ bare: true, email: "root@dhwani.test", verified: true });
    expect((await completeOnboarding(db, id, profile())).status).toBe("active");
    const actor = await loadActor(db, id);
    expect(actor).toMatchObject({ state: "active", role: "super_admin", isAdmin: true });
    expect(actor!.permissions.has("roles.manage")).toBe(true);
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, id));
    expect(logs.map((l) => l.action)).toContain("membership.bootstrap_super_admin");
  });

  it("matches the email case-insensitively", async () => {
    const id = await createUser({ bare: true, email: "Root@Dhwani.Test", verified: true });
    await completeOnboarding(db, id, profile());
    expect((await loadActor(db, id))!.role).toBe("super_admin");
  });

  it("an UNVERIFIED bootstrap email is never promoted", async () => {
    const id = await createUser({ bare: true, email: "root@dhwani.test", verified: false });
    expect((await completeOnboarding(db, id, profile())).status).toBe("pending");
    await syncBootstrapAdmin(db, id);
    const actor = await loadActor(db, id);
    expect(actor).toMatchObject({ state: "pending", role: "member", isAdmin: false });
  });

  it("syncBootstrapAdmin promotes an existing verified member and is idempotent", async () => {
    const id = await createUser({ email: "root@dhwani.test", status: "pending", verified: true });
    expect((await loadActor(db, id))!.state).toBe("pending");
    await syncBootstrapAdmin(db, id);
    await syncBootstrapAdmin(db, id);
    expect(await loadActor(db, id)).toMatchObject({ state: "active", role: "super_admin" });
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, id));
    expect(logs.filter((l) => l.action === "membership.bootstrap_super_admin")).toHaveLength(1);
  });

  it("does nothing for other emails or users who have not onboarded", async () => {
    const other = await createUser({ status: "pending" });
    await syncBootstrapAdmin(db, other);
    expect(await loadActor(db, other)).toMatchObject({ state: "pending", role: "member" });
    const bare = await createUser({ bare: true, email: "root@dhwani.test" });
    await syncBootstrapAdmin(db, bare);
    expect((await loadActor(db, bare))!.state).toBe("onboarding");
  });
});
