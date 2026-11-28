import { DeleteCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { conditionFailed, docClient, queryAll, tableName, withoutKeys } from "../lib/db.js";
import { subscriptionId } from "./endpoints.js";
import type { PushSubscriptionInput, StoredSubscription } from "./types.js";

const MAX_DEVICES = 10;
const MAX_FAILURES = 5;

export const userPk = (userId: string) => `USER#${userId}`;
const subscriptionKey = (userId: string, id: string) => ({ pk: userPk(userId), sk: `PUSH#${id}` });
const ownerKey = (id: string) => ({ pk: `PUSHENDPOINT#${id}`, sk: "OWNER" });

export type PushRepo = ReturnType<typeof pushRepo>;

/** A user's browser push subscriptions, one item per device in the user's own partition. */
export function pushRepo() {
  const db = docClient();
  const TableName = tableName();

  /** Read consistently, so a device saved a moment ago counts towards the limit. */
  async function ofUser(userId: string): Promise<StoredSubscription[]> {
    const items = await queryAll({
      KeyConditionExpression: "pk = :p AND begins_with(sk, :s)", ConsistentRead: true,
      ExpressionAttributeValues: { ":p": userPk(userId), ":s": "PUSH#" },
    });
    return items.map((i) => withoutKeys<StoredSubscription>(i));
  }

  /** Who a browser's endpoint belongs to goes with the user's device, unless another user has taken the browser over. */
  async function forgetOwner(userId: string, id: string) {
    try {
      await db.send(new DeleteCommand({ TableName, Key: ownerKey(id), ConditionExpression: "userId = :u", ExpressionAttributeValues: { ":u": userId } }));
    } catch (e) {
      if (!conditionFailed(e)) throw e;
    }
  }

  const remove = async (userId: string, id: string) => {
    await db.send(new DeleteCommand({ TableName, Key: subscriptionKey(userId, id) }));
    await forgetOwner(userId, id);
  };

  /**
   * Writes back, or deletes, a device as it was read. Every save refreshes `createdAt`, so the condition leaves alone a
   * device saved again since the read (its count starts over) or removed. Two deliveries failing at once can count as
   * one, which only puts the drop off by a send.
   */
  async function unlessChanged(sub: StoredSubscription, write: "put" | "delete") {
    const condition = { ConditionExpression: "createdAt = :read", ExpressionAttributeValues: { ":read": sub.createdAt } };
    const Key = subscriptionKey(sub.userId, sub.id);
    try {
      if (write === "put") await db.send(new PutCommand({ TableName, Item: { ...Key, ...sub }, ...condition }));
      else {
        await db.send(new DeleteCommand({ TableName, Key, ...condition }));
        await forgetOwner(sub.userId, sub.id);
      }
    } catch (e) {
      if (!conditionFailed(e)) throw e;
    }
  }

  return {
    /**
     * Keyed by the endpoint, so a browser that subscribes again overwrites its own item. Saving refreshes
     * `createdAt`, and past the limit the devices saved longest ago go: those are the ones no longer opened.
     */
    async save(userId: string, sub: PushSubscriptionInput): Promise<{ id: string }> {
      const id = subscriptionId(sub.endpoint);
      await db.send(new PutCommand({
        TableName, Item: { ...subscriptionKey(userId, id), id, userId, createdAt: new Date().toISOString(), ...sub },
      }));
      // A browser has one endpoint whoever signs in on it, so the user who held it before loses it: otherwise their
      // pushes would keep showing on a device that is now someone else's.
      const { Attributes } = await db.send(new PutCommand({
        TableName, Item: { ...ownerKey(id), userId }, ReturnValues: "ALL_OLD",
      }));
      if (Attributes?.userId && Attributes.userId !== userId) await remove(Attributes.userId as string, id);
      const oldestFirst = (await ofUser(userId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      await Promise.all(oldestFirst.slice(0, -MAX_DEVICES).map((s) => remove(userId, s.id)));
      return { id };
    },

    remove,

    /** A device whose sends keep failing is as good as gone, though its push service never said so. */
    async failed(sub: StoredSubscription): Promise<void> {
      const failures = (sub.failures ?? 0) + 1;
      await (failures >= MAX_FAILURES ? unlessChanged(sub, "delete") : unlessChanged({ ...sub, failures }, "put"));
    },

    async delivered({ failures, ...sub }: StoredSubscription): Promise<void> {
      if (failures) await unlessChanged(sub, "put");
    },

    async forUsers(userIds: string[]): Promise<StoredSubscription[]> {
      return (await Promise.all(userIds.map(ofUser))).flat();
    },
  };
}
