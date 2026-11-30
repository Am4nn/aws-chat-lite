import { randomUUID } from "node:crypto";
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { monthKey } from "../budget/model.js";
import { conditionFailed, docClient, tableName } from "../lib/db.js";
import { Conflict } from "../lib/errors.js";
import { countTowardsRate } from "../lib/rate.js";
import type { PlayState } from "./engine.js";

/** The month's spend on all games together, in millionths of a dollar. */
export const GAME_POOL_MICROS = 10_000_000;

const playKey = (userId: string, playId: string) => ({ pk: `PLAYER#${userId}`, sk: `PLAY#${playId}` });
const poolKey = (now: Date) => ({ pk: "GAME#budget", sk: `USAGE#${monthKey(now)}` });

/** Three new cases a day per player, so one player can't spend the shared pool. */
export const countTodaysPlay = (userId: string) =>
  countTowardsRate(`RATE#game#${userId}`, { windowSec: 86_400, max: 3, message: "That's 3 cases today. Come back tomorrow, constable." });

/**
 * Each player's plays, saved with a version so two tabs can't both advance one play, and the month's game budget,
 * one item per UTC month shared by every player. A play's id starts with its creation time in base 36, so the
 * newest play is the last in sort order.
 */
export function gameRepo() {
  const db = docClient();
  const TableName = tableName();

  return {
    async start(userId: string, state: PlayState, now: Date): Promise<string> {
      const playId = `${now.getTime().toString(36).padStart(9, "0")}-${randomUUID().slice(0, 8)}`;
      await db.send(new PutCommand({
        TableName, Item: { ...playKey(userId, playId), state, version: 1, costMicros: 0, startedAt: now.toISOString() },
        ConditionExpression: "attribute_not_exists(pk)",
      }));
      return playId;
    },

    async get(userId: string, playId: string) {
      const { Item } = await db.send(new GetCommand({ TableName, Key: playKey(userId, playId), ConsistentRead: true }));
      return Item ? { state: Item.state as PlayState, version: Item.version as number, costMicros: Item.costMicros as number } : null;
    },

    /** `version` is the one the caller read. finishedAt is stamped the first time the case is no longer open. */
    async save(userId: string, playId: string, state: PlayState, version: number, addCostMicros: number): Promise<void> {
      const finished = state.status !== "open";
      try {
        await db.send(new UpdateCommand({
          TableName, Key: playKey(userId, playId),
          UpdateExpression: `SET #s = :s, #v = :next${finished ? ", finishedAt = if_not_exists(finishedAt, :now)" : ""} ADD costMicros :c`,
          ConditionExpression: "#v = :v",
          ExpressionAttributeNames: { "#s": "state", "#v": "version" },
          ExpressionAttributeValues: { ":s": state, ":v": version, ":next": version + 1, ":c": addCostMicros, ...(finished && { ":now": new Date().toISOString() }) },
        }));
      } catch (e) {
        if (conditionFailed(e)) throw new Conflict("This case moved on in another tab. Reload to continue.");
        throw e;
      }
    },

    async poolSpent(now: Date): Promise<number> {
      const { Item } = await db.send(new GetCommand({ TableName, Key: poolKey(now), ConsistentRead: true }));
      return Number(Item?.costMicros ?? 0);
    },

    /** ADD is atomic, so plays finishing a call at once all count. */
    async spendPool(micros: number, now: Date): Promise<void> {
      await db.send(new UpdateCommand({
        TableName, Key: poolKey(now), UpdateExpression: "ADD costMicros :c", ExpressionAttributeValues: { ":c": micros },
      }));
    },

    async latest(userId: string): Promise<{ playId: string; state: PlayState } | null> {
      const { Items } = await db.send(new QueryCommand({
        TableName, KeyConditionExpression: "pk = :pk AND begins_with(sk, :p)",
        ExpressionAttributeValues: { ":pk": `PLAYER#${userId}`, ":p": "PLAY#" }, ScanIndexForward: false, Limit: 1,
      }));
      const item = Items?.[0];
      return item ? { playId: String(item.sk).slice("PLAY#".length), state: item.state as PlayState } : null;
    },
  };
}
