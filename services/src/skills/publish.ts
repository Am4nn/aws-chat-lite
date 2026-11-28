import { randomUUID } from "node:crypto";
import { CopyObjectCommand } from "@aws-sdk/client-s3";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import type { User } from "../lib/auth.js";
import { conditionFailed, docClient, queryAll, tableName, transactWrite, withoutKeys, type TransactItem } from "../lib/db.js";
import { Conflict, NotFound, ValidationError } from "../lib/errors.js";
import { PUBLISH_REQUESTS, publishRequestKey, skillVersionKey } from "../lib/keys.js";
import { filesBucket, objects } from "../lib/s3.js";
import type { ToolKind } from "../threads/types.js";
import { diffVersions, type FileChange } from "./diff.js";
import { checkSkillName, libraryRepo, skillObjectKey, type LibrarySkill } from "./library.js";
import type { SkillFile } from "./model.js";
import { skillsRepo } from "./repo.js";
import { requireSkillManager, skillAudit } from "./room-writes.js";

type PublishRequest = {
  requestId: string; roomId: string; skillId: string; name: string; description: string; requires: ToolKind[]; version: number;
  by: string; createdAt: string; files: SkillFile[]; status: "pending" | "approved" | "rejected";
};
/** A request as the admins' queue shows it; `globalLatest` is set when approving it adds a version to a library skill. */
export type QueuedRequest = Omit<PublishRequest, "requires" | "status"> & { globalLatest?: number };

const REASON_MAX = 300;
/** Decided requests stay a month for reference, then TTL clears them, so the queue's one partition stays small. */
const DECIDED_TTL_SECONDS = 30 * 24 * 3600;

/**
 * Sharing a room skill to the global library: a room's owner or admin asks, an app admin approves or rejects. The
 * request snapshots one immutable version, so what the admin reviews is exactly what gets copied.
 */
export function publishRepo() {
  const db = docClient();
  const TableName = tableName();

  async function requests(): Promise<PublishRequest[]> {
    const items = await queryAll({ KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": PUBLISH_REQUESTS }, ConsistentRead: true });
    return items.map((i) => withoutKeys<PublishRequest>(i));
  }

  async function find(requestId: string): Promise<PublishRequest> {
    const found = (await requests()).find((r) => r.requestId === requestId);
    if (!found) throw new NotFound("No such publish request.");
    return found;
  }

  async function pending(requestId: string): Promise<PublishRequest> {
    const found = await find(requestId);
    if (found.status !== "pending") throw new Conflict("That request was already decided.");
    return found;
  }

  /** Records the decision; its condition makes sure a request is decided once, however many admins click. */
  const decide = (r: PublishRequest, admin: User, status: PublishRequest["status"], detail: string, reason?: string): TransactItem[] => [
    { Update: {
      TableName, Key: publishRequestKey(r.createdAt, r.requestId), ConditionExpression: "#status = :pending",
      UpdateExpression: `SET #status = :status, decidedBy = :by, decidedAt = :at, #ttl = :ttl${reason ? ", reason = :reason" : ""}`,
      ExpressionAttributeNames: { "#status": "status", "#ttl": "ttl" },
      ExpressionAttributeValues: {
        ":pending": "pending", ":status": status, ":by": admin.username, ":at": new Date().toISOString(),
        ":ttl": Math.floor(Date.now() / 1000) + DECIDED_TTL_SECONDS, ...(reason && { ":reason": reason }),
      },
    } },
    skillAudit(r.roomId, admin.username, detail),
  ];

  async function decided<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      if (conditionFailed(e)) throw new Conflict("That request was already decided.");
      throw e;
    }
  }

  return {
    /** Asks to share the room skill's latest version. A version drafted from private content never leaves the room. */
    async request(user: User, roomId: string, name: string): Promise<string> {
      await requireSkillManager(roomId, user.userId);
      const skill = await skillsRepo().get(roomId, name);
      if (!skill) throw new NotFound(`This room has no skill called ${name}.`);
      if (skill.source !== "room") throw new ValidationError("This skill came from the library; only the room's own skills are shared.");
      const { Item: version } = await db.send(new GetCommand({ TableName, Key: skillVersionKey(skill.skillId, skill.latest) }));
      if (!version) throw new NotFound(`This room has no skill called ${name}.`);
      if (version.private) throw new ValidationError("This version was drafted from private content, so it can't be shared to the library.");
      const requestId = randomUUID();
      const createdAt = new Date().toISOString();
      const request: PublishRequest = {
        requestId, roomId, skillId: skill.skillId, name, description: skill.description, requires: skill.requires, version: skill.latest,
        by: user.username, createdAt, files: version.files, status: "pending",
      };
      await transactWrite([
        { Put: { TableName, Item: { ...publishRequestKey(createdAt, requestId), ...request } } },
        skillAudit(roomId, user.username, `asked to share ${name} v${skill.latest} to the library`),
      ]);
      return requestId;
    },

    /** The pending requests, oldest first. */
    async list(): Promise<QueuedRequest[]> {
      const queue = (await requests()).filter((r) => r.status === "pending");
      const library = libraryRepo();
      return Promise.all(queue.map(async ({ requires: _requires, status: _status, ...r }) => {
        const shared = await library.sharedFrom(r.skillId);
        return { ...r, ...(shared && { globalLatest: shared.latest }) };
      }));
    },

    async file(requestId: string, path: string): Promise<string> {
      const r = await find(requestId);
      const text = await skillsRepo().readFile(r.skillId, r.version, path);
      if (text === null) throw new NotFound("No such file in that version.");
      return text;
    },

    /** The requested version against the library version it would follow, or against nothing for a new skill. */
    async diff(requestId: string): Promise<FileChange[]> {
      const r = await find(requestId);
      const shared = await libraryRepo().sharedFrom(r.skillId);
      return diffVersions(shared ? { skillId: shared.skillId, version: shared.latest } : null, { skillId: r.skillId, version: r.version });
    },

    /**
     * Copies the version into the library: the next version of the skill this room skill was shared as before, or a
     * new skill, renamed with `asName` when its name is taken. The files are copied inside S3, never through the Lambda.
     */
    async approve(admin: User, requestId: string, asName?: unknown): Promise<LibrarySkill> {
      const r = await pending(requestId);
      const library = libraryRepo();
      const shared = await library.sharedFrom(r.skillId);
      const name = shared?.name ?? checkSkillName(asName ?? r.name);
      const Bucket = filesBucket();
      const copy = async (skillId: string, version: number) => {
        await Promise.all(r.files.map((f) => objects().send(new CopyObjectCommand({
          Bucket, Key: skillObjectKey(skillId, version, f.path),
          // CopySource is a URL path, so each segment of the key is encoded.
          CopySource: `${Bucket}/${skillObjectKey(r.skillId, r.version, f.path).split("/").map(encodeURIComponent).join("/")}`,
        }))));
      };
      const input = {
        name, description: r.description, requires: r.requires, files: r.files, createdBy: r.by, approvedBy: admin.username,
        from: { roomId: r.roomId, skillId: r.skillId },
      };
      const also = decide(r, admin, "approved", `approved sharing ${r.name} v${r.version} to the library as ${name}`);
      return decided(() => shared ? library.addVersion(name, input, copy, also) : library.create(input, copy, also));
    },

    async reject(admin: User, requestId: string, reason: unknown): Promise<void> {
      const text = typeof reason === "string" ? reason.trim() : "";
      if (!text || text.length > REASON_MAX) throw new ValidationError(`Give a reason of at most ${REASON_MAX} characters.`);
      const r = await pending(requestId);
      await decided(() => transactWrite(decide(r, admin, "rejected", `declined sharing ${r.name} v${r.version} to the library: ${text}`, text)));
    },
  };
}
