import { tableName, type TransactItem } from "../lib/db.js";
import { roomSkillKey } from "../lib/keys.js";

/**
 * Grants are skill names on agents' items, so deleting a skill must take every grant with it, or a later skill of the
 * same name would inherit them. Each grant counts itself on the room's skill, in the grant's own transaction and only
 * while the skill is there; the delete holds the count it read with the grants as its condition, so a grant landing in
 * between fails the delete, to be tried again, instead of being left behind.
 */
export const markGrant = (roomId: string, name: string): TransactItem => ({
  Update: {
    TableName: tableName(), Key: roomSkillKey(roomId, name), UpdateExpression: "ADD grantSeq :one",
    ConditionExpression: "attribute_exists(pk)", ExpressionAttributeValues: { ":one": 1 },
  },
});
