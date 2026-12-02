import { z } from "zod";

const note = z.string().trim().max(500).optional().transform((v) => (v ? v : undefined));

export const claimKeysSchema = z.object({ keyId: z.uuid(), note, expectedVersion: z.number().int().nonnegative().optional() });
export const transferKeysSchema = z.object({
  keyId: z.uuid(),
  toUserId: z.string().min(1),
  note,
  expectedVersion: z.number().int().nonnegative().optional(),
});
export const respondHandoverSchema = z.object({ movementId: z.uuid(), note });
export const disputeHandoverSchema = z.object({
  movementId: z.uuid(),
  reason: z.string().trim().min(5, "Tell the admins what actually happened").max(500),
});
export const adminCorrectSchema = z.object({
  keyId: z.uuid(),
  /** null = holder unknown */
  toUserId: z.string().min(1).nullable(),
  reason: z.string().trim().min(5, "Explain the correction").max(500),
  correctsMovementId: z.uuid().optional(),
});
export const adminOfflineHandoverSchema = z.object({
  keyId: z.uuid(),
  fromUserId: z.string().min(1).nullable(),
  toUserId: z.string().min(1),
  occurredAt: z.coerce.date().optional(),
  note,
});
export const adminKeyNoteSchema = z.object({ keyId: z.uuid(), note: z.string().trim().min(2).max(1000) });
export const adminMissingSchema = z.object({ keyId: z.uuid(), note: z.string().trim().min(5).max(500) });
export const adminRecoveredSchema = z.object({ keyId: z.uuid(), toUserId: z.string().min(1).nullable(), note });
export const resolveDisputeSchema = z.object({ disputeId: z.uuid(), resolutionNote: z.string().trim().min(5).max(500) });
export const createKeySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
});
