import { randomUUID } from "node:crypto";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { agentsRepo } from "../agents/repo.js";
import { auditRepo } from "../audit/repo.js";
import type { User } from "../lib/auth.js";
import { bestEffort } from "../lib/best-effort.js";
import { batchGet, conditionFailed, docClient, failedAt, queryAll, tableName, transactWrite, withoutKeys, type TransactItem } from "../lib/db.js";
import { Conflict, Forbidden, NotFound, ValidationError } from "../lib/errors.js";
import { agentKey, roomKey, roomMetaKey, roomSkillKey, skillMetaKey, skillVersionKey } from "../lib/keys.js";
import { can } from "../rooms/access.js";
import { requireMember } from "../rooms/membership.js";
import type { Agent, ToolKind } from "../threads/types.js";
import { deleteObjects } from "../workspace/storage.js";
import { parseSkillMd, skillFile, skillObjectKey, SKILL_LIMITS, validateTree, type RoomSkill, type SkillMeta, type SkillVersion } from "./model.js";
import { markGrant } from "./grants.js";
import { findBytes, findText, putFiles } from "./storage.js";

/** A room's pointer to a skill: the version it uses, with that version's description so a listing needs no file read. */
type RoomSkillItem = Pick<RoomSkill, "name" | "skillId" | "source" | "pinned" | "description" | "requires" | "private"> & { grantSeq?: number };
/** Who a new version is by: the member who wrote it, or whoever a reviewed draft came from and who approved it. */
type Authorship = { createdBy?: string; approvedBy?: string; private?: boolean };

/** These are path segments of the room's skill routes, so a skill by one of these names couldn't be addressed. */
const RESERVED = new Set(["drafts", "uploads", "imports", "install"]);

/** Moves a room's pointer to a version, with that version's description and privacy. `private` is a reserved word. */
const pin = {
  UpdateExpression: "SET pinned = :v, description = :description, requires = :requires, #private = :private",
  ExpressionAttributeNames: { "#private": "private" },
};

const taken = (name: string) => new Conflict(`${name} is already a skill in this room.`);
const changed = (name: string) => new Conflict(`${name} just changed; try again.`);
const roomFull = () => new Conflict(`A room has at most ${SKILL_LIMITS.perRoom} skills.`);
const newer = (name: string) => new Conflict(`Someone saved a newer version of ${name}. Reload to see it.`);

/** The caller's role, when it lets them change the room's skills. */
export async function requireManager(roomId: string, user: User) {
  const role = await requireMember(roomId, user.userId, { writing: true });
  if (!can("manageSkills", role)) throw new Forbidden("Only the room's owner and admins can change its skills.");
}

/** A folder checked and decoded, its SKILL.md read, and its manifest. */
function folder(files: Record<string, string>) {
  const text = validateTree(Object.entries(files).map(([path, t]) => ({ path, bytes: Buffer.from(t) })));
  return { text, skill: parseSkillMd(text["SKILL.md"]!), manifest: Object.entries(text).map(([path, t]) => skillFile(path, t)) };
}

/** A line in the room's activity log for a change to its skills. */
export const noteSkill = (roomId: string, user: User, detail: string) =>
  auditRepo().record(roomId, { at: new Date().toISOString(), actor: user.username, kind: "skill", detail });

/** Objects of a deleted skill; nothing points at them any more, so losing this cleanup only costs storage. */
const discard = (keys: string[]) => bestEffort("deleting unused skill files", () => deleteObjects(keys));

/**
 * A save that lost a race after writing its files leaves them under a prefix nothing points at. They are logged, not
 * deleted: the run Lambda saves approved drafts, and it may not delete skill files. Every refusal that doesn't need a
 * race is checked before any file is written, so this is rare.
 */
const unused = (skillId: string, n: number) => console.error("skill files left unused by a save that lost a race", skillObjectKey(skillId, n, ""));

/**
 * Room skills, in the single table: each skill's META and immutable versions in its own partition, and the room's
 * pointer to each under the room, keyed by name so names are unique per room. A version's files live in S3 under the
 * version's own prefix. Grants are a string set of skill names on each agent's item. Reads check nothing, for the
 * run's use; every change checks that the caller owns or administers the room.
 */
export function skillsRepo() {
  const db = docClient();
  const TableName = tableName();

  async function roomItem(roomId: string, name: string) {
    const { Item } = await db.send(new GetCommand({ TableName, Key: roomSkillKey(roomId, name), ConsistentRead: true }));
    return Item && withoutKeys<RoomSkillItem>(Item);
  }

  async function found(roomId: string, name: string) {
    const item = await roomItem(roomId, name);
    if (!item) throw new NotFound("No such skill.");
    return item;
  }

  const view = (item: RoomSkillItem, latest: number, agents: Agent[]): RoomSkill => ({
    name: item.name, skillId: item.skillId, source: item.source, pinned: item.pinned, latest,
    description: item.description, requires: item.requires,
    agents: agents.filter((a) => a.skills?.includes(item.name)).map((a) => a.agentId), ...(item.private && { private: true }),
  });

  async function listRoom(roomId: string): Promise<RoomSkill[]> {
    const [items, agents] = await Promise.all([
      queryAll({
        KeyConditionExpression: "pk = :p AND begins_with(sk, :s)", ConsistentRead: true,
        ExpressionAttributeValues: { ":p": roomKey(roomId), ":s": "SKILL#" },
      }),
      agentsRepo().list(roomId),
    ]);
    const skills = items.map((i) => withoutKeys<RoomSkillItem>(i));
    const metas = await batchGet([...new Set(skills.map((s) => s.skillId))].map(skillMetaKey));
    const latest = new Map(metas.map((m) => [m.skillId as string, m.latest as number]));
    return skills.map((s) => view(s, latest.get(s.skillId) ?? s.pinned, agents));
  }

  async function version(skillId: string, n: number): Promise<SkillVersion | null> {
    const { Item } = await db.send(new GetCommand({ TableName, Key: skillVersionKey(skillId, n), ConsistentRead: true }));
    return Item ? withoutKeys<SkillVersion>(Item) : null;
  }

  async function versions(skillId: string): Promise<SkillVersion[]> {
    const items = await queryAll({
      KeyConditionExpression: "pk = :p AND begins_with(sk, :v)", ConsistentRead: true, ExpressionAttributeValues: { ":p": skillMetaKey(skillId).pk, ":v": "VER#" },
    });
    return items.map((i) => withoutKeys<SkillVersion>(i));
  }

  /** A grant goes to the agent's item; the built-in's item may not exist yet, and is then written with its id only. */
  const grantUpdate = (roomId: string, agent: Agent, name: string) => ({
    TableName, Key: agentKey(roomId, agent.agentId),
    UpdateExpression: agent.builtIn ? "ADD skills :name SET agentId = :id" : "ADD skills :name",
    ConditionExpression: `(attribute_not_exists(skills) OR size(skills) < :max)${agent.builtIn ? "" : " AND attribute_exists(pk) AND attribute_not_exists(deleted)"}`,
    ExpressionAttributeValues: { ":name": new Set([name]), ":max": SKILL_LIMITS.perAgent, ...(agent.builtIn && { ":id": agent.agentId }) },
  });
  const full = (agent: Agent) => `@${agent.name} already has ${SKILL_LIMITS.perAgent} skills, or was just deleted`;

  async function grant(roomId: string, agent: Agent, name: string) {
    try {
      await transactWrite([{ Update: grantUpdate(roomId, agent, name) }, markGrant(roomId, name)]);
    } catch (e) {
      if (failedAt(e, 0)) throw new Conflict(`${full(agent)}.`);
      if (conditionFailed(e)) throw changed(name);
      throw e;
    }
  }

  /** The room's agents, and those of them `agentIds` names, every one of which must be there. */
  async function agentsNamed(roomId: string, agentIds: string[]): Promise<{ agents: Agent[]; named: Agent[] }> {
    const agents = await agentsRepo().list(roomId);
    const named = agentIds.map((id) => agents.find((a) => a.agentId === id));
    if (!named.every((a) => a)) throw new ValidationError("No such agent in this room.");
    return { agents, named: named as Agent[] };
  }

  const revokeUpdate = (roomId: string, agent: Agent, name: string) => ({
    TableName, Key: agentKey(roomId, agent.agentId), UpdateExpression: "DELETE skills :name", ExpressionAttributeValues: { ":name": new Set([name]) },
  });
  const revoke = (roomId: string, agent: Agent, name: string) => db.send(new UpdateCommand(revokeUpdate(roomId, agent, name)));

  /**
   * Puts the room's pointer to a skill, in one transaction with a slot under the room's cap and whatever `also` writes;
   * `alsoFailed` is the refusal for an item of `also` whose condition failed.
   */
  async function addToRoom(roomId: string, item: RoomSkillItem, also: TransactItem[], nameTaken: Conflict, alsoFailed?: (i: number) => Conflict) {
    try {
      await transactWrite([
        {
          Update: {
            TableName, Key: roomMetaKey(roomId), UpdateExpression: "ADD skillCount :one",
            ConditionExpression: "attribute_exists(pk) AND (attribute_not_exists(skillCount) OR skillCount < :max)",
            ExpressionAttributeValues: { ":one": 1, ":max": SKILL_LIMITS.perRoom },
          },
        },
        { Put: { TableName, Item: { ...roomSkillKey(roomId, item.name), ...item }, ConditionExpression: "attribute_not_exists(pk)" } },
        ...also,
      ]);
    } catch (e) {
      if (failedAt(e, 0)) throw roomFull();
      if (failedAt(e, 1)) throw nameTaken;
      const failed = also.findIndex((_, i) => failedAt(e, i + 2));
      if (alsoFailed && failed >= 0) throw alsoFailed(failed);
      throw e;
    }
  }

  /** What the room's pointer copies from version n: its SKILL.md's description and tools, and its privacy. */
  async function pinnable(skillId: string, n: number) {
    const target = await version(skillId, n);
    const text = target && await findText(skillObjectKey(skillId, n, "SKILL.md"));
    if (!text) throw new NotFound("No such version.");
    const { description, requires } = parseSkillMd(text);
    return { description, requires, private: !!target.private };
  }

  /** Points the room's skill at version n, unless someone replaced the skill under that name meanwhile. */
  async function repin(roomId: string, item: RoomSkillItem, n: number) {
    const { description, requires, private: hidden } = await pinnable(item.skillId, n);
    try {
      await db.send(new UpdateCommand({
        TableName, Key: roomSkillKey(roomId, item.name), ...pin, ConditionExpression: "skillId = :id",
        ExpressionAttributeValues: { ":v": n, ":description": description, ":requires": requires, ":private": hidden, ":id": item.skillId },
      }));
    } catch (e) {
      if (conditionFailed(e)) throw changed(item.name);
      throw e;
    }
  }

  return {
    listRoom,
    version,
    versions,

    async get(roomId: string, name: string): Promise<RoomSkill | null> {
      const item = await roomItem(roomId, name);
      if (!item) return null;
      const [{ Item: meta }, agents] = await Promise.all([
        db.send(new GetCommand({ TableName, Key: skillMetaKey(item.skillId) })), agentsRepo().list(roomId),
      ]);
      return view(item, (meta?.latest as number | undefined) ?? item.pinned, agents);
    },

    /** Only the agents granted the skill use it, so a new skill starts with none. */
    async createRoomSkill(user: User, roomId: string, files: Record<string, string>, by: Authorship = {}): Promise<RoomSkill> {
      await requireManager(roomId, user);
      const { text, skill, manifest } = folder(files);
      const { name, description, requires } = skill;
      if (RESERVED.has(name)) throw new ValidationError(`${name} is a reserved name; pick another.`);
      if (await roomItem(roomId, name)) throw taken(name);
      const { Item: room } = await db.send(new GetCommand({ TableName, Key: roomMetaKey(roomId), ConsistentRead: true }));
      if (((room?.skillCount as number | undefined) ?? 0) >= SKILL_LIMITS.perRoom) throw roomFull();
      const skillId = randomUUID();
      const createdAt = new Date().toISOString();
      const createdBy = by.createdBy ?? user.username;
      const meta: SkillMeta = { skillId, name, description, requires, scope: "room", roomId, latest: 1, createdBy, createdAt };
      const first: SkillVersion = {
        skillId, version: 1, files: manifest, createdBy, createdAt, approvedBy: by.approvedBy, ...(by.private && { private: true }),
      };
      const item: RoomSkillItem = { name, skillId, source: "room", pinned: 1, description, requires, private: !!by.private };
      const keyOf = (path: string) => skillObjectKey(skillId, 1, path);
      await putFiles(keyOf, text, manifest);
      try {
        await addToRoom(roomId, item, [
          { Put: { TableName, Item: { ...skillMetaKey(skillId), ...meta, reserved: 1 } } },
          { Put: { TableName, Item: { ...skillVersionKey(skillId, 1), ...first } } },
        ], taken(name));
      } catch (e) {
        unused(skillId, 1);
        throw e;
      }
      await noteSkill(roomId, user, `created skill ${name}`);
      return view(item, 1, []);
    },

    /**
     * The number is reserved first with an atomic counter, then the files are written under it, then the version is
     * committed only if no newer one was committed meanwhile. Two saves at once never write the same prefix, and the
     * slower one is refused rather than silently replacing what the other just saved. `base` is the version an editor
     * started from: a save on top of an older one than the latest is refused, so nobody's version is lost unseen.
     */
    async saveVersion(
      user: User, roomId: string, name: string, files: Record<string, string>, by: Authorship = {}, base?: number,
    ): Promise<SkillVersion> {
      await requireManager(roomId, user);
      const item = await found(roomId, name);
      if (item.source !== "room") throw new ValidationError("An installed skill changes only by updating it from the library.");
      const { text, skill, manifest } = folder(files);
      if (skill.name !== name) throw new ValidationError(`SKILL.md must keep name: ${name}; a skill's name can't change.`);
      if (base !== undefined) {
        const { Item: meta } = await db.send(new GetCommand({ TableName, Key: skillMetaKey(item.skillId), ConsistentRead: true }));
        if (meta?.latest !== base) throw newer(name);
      }
      const { Attributes } = await db.send(new UpdateCommand({
        TableName, Key: skillMetaKey(item.skillId), UpdateExpression: "ADD reserved :one",
        ConditionExpression: "attribute_exists(pk) AND attribute_not_exists(deleted)", ExpressionAttributeValues: { ":one": 1 },
        ReturnValues: "UPDATED_NEW",
      }));
      const n = Attributes!.reserved as number;
      const saved: SkillVersion = {
        skillId: item.skillId, version: n, files: manifest, createdBy: by.createdBy ?? user.username, createdAt: new Date().toISOString(),
        approvedBy: by.approvedBy, ...(by.private && { private: true }),
      };
      const values = { ":v": n, ":description": skill.description, ":requires": skill.requires, ":private": !!by.private };
      const keyOf = (path: string) => skillObjectKey(item.skillId, n, path);
      await putFiles(keyOf, text, manifest);
      try {
        await transactWrite([
          { Put: { TableName, Item: { ...skillVersionKey(item.skillId, n), ...saved }, ConditionExpression: "attribute_not_exists(pk)" } },
          {
            Update: {
              TableName, Key: skillMetaKey(item.skillId), UpdateExpression: "SET latest = :v, description = :description, requires = :requires",
              ConditionExpression: base === undefined ? "latest < :v" : "latest < :v AND latest = :base",
              ExpressionAttributeValues: {
                ":v": n, ":description": skill.description, ":requires": skill.requires, ...(base !== undefined && { ":base": base }),
              },
            },
          },
          {
            Update: {
              TableName, Key: roomSkillKey(roomId, name), ...pin,
              ConditionExpression: "skillId = :id", ExpressionAttributeValues: { ...values, ":id": item.skillId },
            },
          },
        ]);
      } catch (e) {
        unused(item.skillId, n);
        if (base !== undefined && failedAt(e, 1)) throw newer(name);
        if (conditionFailed(e)) throw changed(name);
        throw e;
      }
      await noteSkill(roomId, user, `saved ${name} v${n}`);
      return saved;
    },

    /** Only a path the version's manifest lists is read, so no path given by a caller can build another object's key. */
    async readFile(skillId: string, n: number, path: string): Promise<string | null> {
      const files = (await version(skillId, n))?.files ?? [];
      return files.some((f) => f.path === path) ? findText(skillObjectKey(skillId, n, path)) : null;
    },

    versionFiles: async (skillId: string, n: number) => (await version(skillId, n))?.files ?? [],

    /**
     * A version's files with their bytes, one skill at a time in memory (5 MB at most). A file can go missing while a
     * run uses the version (its skill was deleted); it is left out and logged, so the rest still reach the sandbox.
     */
    async versionBytes(skillId: string, n: number): Promise<{ path: string; bytes: Uint8Array }[]> {
      const files = (await version(skillId, n))?.files ?? [];
      const read = await Promise.all(files.map(async (f) => ({ path: f.path, bytes: await findBytes(skillObjectKey(skillId, n, f.path)) })));
      return read.flatMap(({ path, bytes }) => {
        if (bytes) return [{ path, bytes }];
        console.error("a skill file is missing", skillObjectKey(skillId, n, path));
        return [];
      });
    },

    /** Writes only the agents whose switch moved. */
    async setAgents(user: User, roomId: string, name: string, agentIds: string[]): Promise<void> {
      await requireManager(roomId, user);
      await found(roomId, name);
      const { agents } = await agentsNamed(roomId, agentIds);
      const moved = agents.filter((a) => agentIds.includes(a.agentId) !== !!a.skills?.includes(name));
      for (const agent of moved) await (agentIds.includes(agent.agentId) ? grant(roomId, agent, name) : revoke(roomId, agent, name));
      if (moved.length) {
        const names = agents.filter((a) => agentIds.includes(a.agentId)).map((a) => `@${a.name}`);
        await noteSkill(roomId, user, `gave ${name} to ${names.join(", ") || "no agents"}`);
      }
    },

    async grantedTo(roomId: string, agentId: string): Promise<RoomSkill[]> {
      return (await listRoom(roomId)).filter((s) => s.agents.includes(agentId));
    },

    /**
     * Its grants go in the same transaction: they hold the name, and a skill made later under the same name must not
     * inherit them; the grant count it read with them (see `markGrant`) makes sure none landed since. An installed
     * skill's files belong to the library, so only the room's own skill is tombstoned and its files deleted.
     */
    async remove(user: User, roomId: string, name: string): Promise<void> {
      await requireManager(roomId, user);
      const item = await found(roomId, name);
      const holders = (await agentsRepo().list(roomId)).filter((a) => a.skills?.includes(name));
      const own = item.source === "room";
      try {
        await transactWrite([
          {
            Delete: {
              TableName, Key: roomSkillKey(roomId, name),
              ConditionExpression: `skillId = :id AND ${item.grantSeq === undefined ? "attribute_not_exists(grantSeq)" : "grantSeq = :seq"}`,
              ExpressionAttributeValues: { ":id": item.skillId, ...(item.grantSeq !== undefined && { ":seq": item.grantSeq }) },
            },
          },
          { Update: { TableName, Key: roomMetaKey(roomId), UpdateExpression: "ADD skillCount :minus", ExpressionAttributeValues: { ":minus": -1 } } },
          ...own ? [{
            Update: {
              TableName, Key: skillMetaKey(item.skillId), UpdateExpression: "SET deleted = :t", ExpressionAttributeValues: { ":t": true },
            },
          }] : [],
          ...holders.map((a) => ({ Update: revokeUpdate(roomId, a, name) })),
        ]);
      } catch (e) {
        if (conditionFailed(e)) throw changed(name);
        throw e;
      }
      if (own) {
        const keys = (await versions(item.skillId)).flatMap((v) => v.files.map((f) => skillObjectKey(item.skillId, v.version, f.path)));
        await discard(keys);
      }
      await noteSkill(roomId, user, `deleted skill ${name}`);
    },

    async rollback(user: User, roomId: string, name: string, n: number): Promise<void> {
      await requireManager(roomId, user);
      const item = await found(roomId, name);
      if (item.source !== "room") throw new ValidationError("An installed skill changes version by updating it from the library.");
      await repin(roomId, item, n);
      await noteSkill(roomId, user, `pinned ${name} to v${n}`);
    },

    /**
     * A library skill joins the room pinned at version n, under `asName` when the room already uses its own name, and
     * granted to `agentIds` in the same transaction, so an agent that can't take it leaves nothing half done. Its
     * files stay the library's; the room holds only the pointer, so a newer library version never changes it.
     */
    async install(
      user: User, roomId: string, global: Pick<SkillMeta, "name" | "skillId" | "latest">, n: number, asName = global.name, agentIds: string[] = [],
    ): Promise<RoomSkill> {
      await requireManager(roomId, user);
      if (RESERVED.has(asName)) throw new ValidationError(`${asName} is a reserved name; pick another.`);
      const { named } = await agentsNamed(roomId, [...new Set(agentIds)]);
      const item: RoomSkillItem = { name: asName, skillId: global.skillId, source: "global", pinned: n, ...await pinnable(global.skillId, n) };
      await addToRoom(
        roomId, item, named.map((a) => ({ Update: grantUpdate(roomId, a, asName) })),
        new Conflict(`This room already has a skill called ${asName}; install it under another name.`),
        (i) => new Conflict(`${full(named[i]!)}, so nothing was installed.`),
      );
      const given = named.length ? ` for ${named.map((a) => `@${a.name}`).join(", ")}` : "";
      await noteSkill(roomId, user, `installed ${global.name} v${n} from the library${asName === global.name ? "" : ` as ${asName}`}${given}`);
      return view(item, global.latest, named.map((a) => ({ ...a, skills: [asName] })));
    },

    /** Re-pins an installed skill to another library version, newer or older. */
    async update(user: User, roomId: string, name: string, n: number): Promise<void> {
      await requireManager(roomId, user);
      const item = await found(roomId, name);
      if (item.source !== "global") throw new ValidationError("Only a skill installed from the library is updated; roll your own skill back instead.");
      await repin(roomId, item, n);
      await noteSkill(roomId, user, `updated ${name} from v${item.pinned} to v${n}`);
    },
  };
}
