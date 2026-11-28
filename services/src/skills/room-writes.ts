import { randomUUID } from "node:crypto";
import { auditItem } from "../audit/repo.js";
import { tableName, type TransactItem } from "../lib/db.js";
import { Forbidden } from "../lib/errors.js";
import { requireMember } from "../rooms/membership.js";

/** Only a room's owner and admins change its skills, and never in an archived room. */
export async function requireSkillManager(roomId: string, userId: string): Promise<void> {
  const role = await requireMember(roomId, userId, { writing: true });
  if (role === "member") throw new Forbidden("Only the room's owner and admins manage its skills.");
}

/** A line in the room's activity log, put in the same transaction as the change it records. */
export const skillAudit = (roomId: string, actor: string, detail: string): TransactItem => ({
  Put: { TableName: tableName(), Item: auditItem(roomId, { id: randomUUID(), at: new Date().toISOString(), actor, kind: "skill", detail }) },
});
