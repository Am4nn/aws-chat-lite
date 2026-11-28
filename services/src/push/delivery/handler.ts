import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { roomMembers } from "../../rooms/membership.js";
import { docClient, queryAll, tableName } from "../../lib/db.js";
import { counterKey, roomKey, roomMetaKey, threadKey } from "../../lib/keys.js";
import { pushKeys } from "../keys.js";
import { noteFor } from "../notes.js";
import { pushRepo, type PushRepo } from "../repo.js";
import { fakeSender, liveSender, type PushSender } from "../send.js";
import type { PushJob } from "../types.js";

type Room = { name: string; archived: boolean; memberIds: string[] };
type Place = { name: string; thread?: number };

export type DeliveryDeps = {
  room(roomId: string): Promise<Room | undefined>;
  /** The chat or thread the job is about; undefined once it's gone. */
  place(job: PushJob): Promise<Place | undefined>;
  repo: Pick<PushRepo, "forUsers" | "remove" | "failed" | "delivered">;
  sender(): Promise<PushSender>;
};

const get = async (Key: Record<string, string>) =>
  (await docClient().send(new GetCommand({ TableName: tableName(), Key, ConsistentRead: true }))).Item;

/** Members are read at delivery, so someone removed after a mention was queued hears nothing. */
async function readRoom(roomId: string): Promise<Room | undefined> {
  const [meta, members] = await Promise.all([
    get(roomMetaKey(roomId)),
    roomMembers(roomId, { fields: ["userId"], consistent: true }),
  ]);
  return meta && { name: String(meta.name), archived: !!meta.archived, memberIds: members.map((m) => String(m.userId)) };
}

const threadName = async (roomId: string, number: number) => (await get(threadKey(roomId, number)))?.name as string | undefined;

/** A mention's or reply's chat id may be a thread's: the chat's counter says which, and holds the thread's number. */
async function readPlace(job: PushJob): Promise<Place | undefined> {
  if (job.kind === "run" || job.kind === "approval") {
    const name = await threadName(job.roomId, job.number);
    return name === undefined ? undefined : { name };
  }
  const counter = await get(counterKey(job.chatId));
  if (counter?.roomId !== job.roomId) return undefined;
  if (counter.kind === "thread") {
    const name = await threadName(job.roomId, Number(counter.number));
    return name === undefined ? undefined : { name, thread: Number(counter.number) };
  }
  const [chat] = await queryAll({
    KeyConditionExpression: "pk = :p AND begins_with(sk, :c)", FilterExpression: "chatId = :id",
    ExpressionAttributeValues: { ":p": roomKey(job.roomId), ":c": "CHAT#", ":id": job.chatId },
  });
  return chat && { name: String(chat.name) };
}

const liveDeps = (): DeliveryDeps => ({
  room: readRoom,
  place: readPlace,
  repo: pushRepo(),
  sender: async () => (process.env.PUSH_MODE === "live" ? liveSender(await pushKeys()) : fakeSender()),
});

/**
 * Tells the job's targets who are still members on each of their devices, and forgets the devices their push service
 * no longer knows or that failed five sends in a row. Never throws: the function is invoked with retries off, because
 * a late duplicate notification is worse than a missed one.
 */
export async function deliver(job: PushJob, deps: DeliveryDeps = liveDeps()): Promise<void> {
  try {
    const room = await deps.room(job.roomId);
    if (!room || room.archived) return;
    // An approval queued by an older deploy has no userIds, and is treated like one nobody can see.
    const targets = (job.userIds ?? []).filter((id) => room.memberIds.includes(id));
    // Any member may approve, so an approval with nobody to see it (a schedule's run that no person wrote in, or a
    // thread whose people all left) asks the whole room rather than waiting unseen until it expires.
    const userIds = job.kind === "approval" && !targets.length ? room.memberIds : targets;
    const subs = userIds.length ? await deps.repo.forUsers(userIds) : [];
    if (!subs.length) return;
    const place = await deps.place(job);
    if (!place) return;
    const note = noteFor(job, { room: room.name, ...place });
    const send = await deps.sender();
    await Promise.all(subs.map(async (s) => {
      const result = await send(s, note).catch((e) => void console.error("push send failed", e));
      if (result === "gone") await deps.repo.remove(s.userId, s.id);
      else if (result === "failed") await deps.repo.failed(s);
      else if (result === "ok") await deps.repo.delivered(s);
    }));
  } catch (e) {
    console.error("push delivery failed", job.kind, e);
  }
}

export const handler = (job: PushJob) => deliver(job);
