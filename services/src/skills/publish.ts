import { randomUUID } from "node:crypto";
import type { User } from "../lib/auth.js";
import { auditItem } from "../audit/repo.js";
import { conditionFailed, queryAll, tableName, transactWrite, withoutKeys, type TransactItem } from "../lib/db.js";
import { Conflict, NotFound, ValidationError } from "../lib/errors.js";
import { PUBLISH_REQUESTS, publishRequestKey } from "../lib/keys.js";
import { copyObject, putBytes } from "../workspace/storage.js";
import type { ToolKind } from "../threads/types.js";
import { diffVersions, type FileChange } from "./diff.js";
import { libraryRepo, type LibrarySkill } from "./library.js";
import { renameSkillMd, skillFile, skillName, skillObjectKey, type SkillFile } from "./model.js";
import { requireManager, skillsRepo } from "./repo.js";

type PublishRequest = {
  requestId: string; roomId: string; skillId: string; name: string; description: string; requires: ToolKind[]; version: number;
  by: string; createdAt: string; files: SkillFile[]; status: "pending" | "approved" | "rejected";
};
/**
 * A request as the admins' queue shows it. `globalName` and `globalLatest` name the library skill and version that
 * approving it adds a version to, when it does.
 */
type QueuedRequest = Omit<PublishRequest, "requires" | "status"> & { globalName?: string; globalLatest?: number };

const REASON_MAX = 300;
/** Decided requests stay a month for reference, then TTL clears them, so the queue's one partition stays small. */
const DECIDED_TTL_SECONDS = 30 * 24 * 3600;

/** A line in the room's activity log, put in the same transaction as the decision it records. */
const skillAudit = (roomId: string, actor: string, detail: string): TransactItem => ({
  Put: { TableName: tableName(), Item: auditItem(roomId, { id: randomUUID(), at: new Date().toISOString(), actor, kind: "skill", detail }) },
});

/**
 * Sharing a room skill to the global library: a room's owner or admin asks, an app admin approves or rejects. The
 * request snapshots one immutable version, so what the admin reviews is exactly what gets copied.
 */
export function publishRepo() {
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

  async function renamedSkillMd(r: PublishRequest, name: string): Promise<string> {
    const text = await skillsRepo().readFile(r.skillId, r.version, "SKILL.md");
    if (text === null) throw new NotFound("That version's SKILL.md is gone.");
    return renameSkillMd(text, name);
  }

  async function decided<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      if (conditionFailed(e)) throw new Conflict("That request was already decided.");
      throw e;
    }
  }

  return {
    /**
     * Asks to share the version the room uses, which a rollback can put behind the latest. A version drafted from
     * private content never leaves the room.
     */
    async request(user: User, roomId: string, name: string): Promise<string> {
      await requireManager(roomId, user);
      const skill = await skillsRepo().get(roomId, name);
      if (!skill) throw new NotFound(`This room has no skill called ${name}.`);
      if (skill.source !== "room") throw new ValidationError("This skill came from the library; only the room's own skills are shared.");
      const version = await skillsRepo().version(skill.skillId, skill.pinned);
      if (!version) throw new NotFound(`This room has no skill called ${name}.`);
      if (version.private) throw new ValidationError("This version was drafted from private content, so it can't be shared to the library.");
      const requestId = randomUUID();
      const createdAt = new Date().toISOString();
      const request: PublishRequest = {
        requestId, roomId, skillId: skill.skillId, name, description: skill.description, requires: skill.requires, version: skill.pinned,
        by: user.username, createdAt, files: version.files, status: "pending",
      };
      await transactWrite([
        { Put: { TableName, Item: { ...publishRequestKey(createdAt, requestId), ...request } } },
        skillAudit(roomId, user.username, `asked to share ${name} v${skill.pinned} to the library`),
      ]);
      return requestId;
    },

    /** The pending requests, oldest first. */
    async list(): Promise<QueuedRequest[]> {
      const queue = (await requests()).filter((r) => r.status === "pending");
      const library = libraryRepo();
      return Promise.all(queue.map(async ({ requires: _requires, status: _status, ...r }) => {
        const shared = await library.sharedFrom(r.skillId);
        return { ...r, ...(shared && { globalName: shared.name, globalLatest: shared.latest }) };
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
     * new skill, renamed with `asName` when its name is taken. The files are copied inside S3, never through the Lambda,
     * except SKILL.md under a library name other than the room's: it is rewritten to carry that name, as every version's
     * SKILL.md names its own skill.
     */
    async approve(admin: User, requestId: string, asName?: unknown): Promise<LibrarySkill> {
      const r = await pending(requestId);
      const library = libraryRepo();
      const shared = await library.sharedFrom(r.skillId);
      const name = shared?.name ?? skillName(asName ?? r.name);
      const renamed = name === r.name ? null : await renamedSkillMd(r, name);
      const files = r.files.map((f) => (renamed && f.path === "SKILL.md" ? skillFile(f.path, renamed) : f));
      const copy = async (skillId: string, version: number) => {
        await Promise.all(files.map((f) => (renamed && f.path === "SKILL.md"
          ? putBytes(skillObjectKey(skillId, version, f.path), Buffer.from(renamed), f.type)
          : copyObject(skillObjectKey(r.skillId, r.version, f.path), skillObjectKey(skillId, version, f.path)))));
      };
      const input = {
        name, description: r.description, requires: r.requires, files, createdBy: r.by, approvedBy: admin.username,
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
