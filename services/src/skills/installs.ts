import type { User } from "../lib/auth.js";
import { tableName, failedAt, transactWrite } from "../lib/db.js";
import { Conflict, Gone, NotFound, ValidationError } from "../lib/errors.js";
import { roomSkillKey } from "../lib/keys.js";
import { requireMember } from "../rooms/membership.js";
import { diffVersions, type FileChange } from "./diff.js";
import { checkSkillName, libraryRepo, pickVersion } from "./library.js";
import { SKILL_LIMITS, type RoomSkill } from "./model.js";
import { skillsRepo } from "./repo.js";
import { requireSkillManager, skillAudit } from "./room-writes.js";

/**
 * A room's installs of global skills. An install pins one version: the room changes only when an owner or admin
 * updates it, never because the library moved on.
 */
export function installsRepo() {
  const TableName = tableName();

  async function roomSkill(roomId: string, name: string): Promise<RoomSkill> {
    const skill = await skillsRepo().get(roomId, name);
    if (!skill) throw new NotFound(`This room has no skill called ${name}.`);
    return skill;
  }

  return {
    async install(user: User, roomId: string, body: { name?: unknown; version?: unknown; asName?: unknown; agentIds?: unknown }): Promise<RoomSkill> {
      await requireSkillManager(roomId, user.userId);
      const agentIds = body.agentIds ?? [];
      if (!Array.isArray(agentIds) || !agentIds.every((id) => typeof id === "string")) throw new ValidationError("agentIds must be a list of agent ids.");
      const skill = await libraryRepo().get(checkSkillName(body.name));
      if (skill.deprecated) throw new Gone(`${skill.name} is deprecated in the library; it can't be installed any more.`);
      const pinned = pickVersion(body.version, skill.latest);
      const name = checkSkillName(body.asName ?? skill.name);
      if ((await skillsRepo().listRoom(roomId)).length >= SKILL_LIMITS.perRoom) throw new ValidationError(`A room holds at most ${SKILL_LIMITS.perRoom} skills.`);
      try {
        await transactWrite([
          { Put: {
            TableName, Item: { ...roomSkillKey(roomId, name), skillId: skill.skillId, source: "global", pinned },
            ConditionExpression: "attribute_not_exists(sk)",
          } },
          skillAudit(roomId, user.username, `installed ${skill.name} v${pinned} from the library${name === skill.name ? "" : ` as ${name}`}`),
        ]);
      } catch (e) {
        if (failedAt(e, 0)) throw new Conflict(`This room already has a skill called ${name}; install it under another name.`);
        throw e;
      }
      if (agentIds.length) await skillsRepo().setAgents(user, roomId, name, agentIds);
      return {
        name, skillId: skill.skillId, source: "global", pinned, latest: skill.latest, description: skill.description, requires: skill.requires,
        agents: agentIds,
      };
    },

    /** Re-pins an installed global skill, to a newer version or back to an older one. */
    async update(user: User, roomId: string, name: string, version: unknown): Promise<void> {
      await requireSkillManager(roomId, user.userId);
      const skill = await roomSkill(roomId, name);
      if (skill.source !== "global") throw new ValidationError("Only a skill installed from the library is updated; roll your own skill back instead.");
      const pinned = pickVersion(version, skill.latest);
      await transactWrite([
        { Update: {
          TableName, Key: roomSkillKey(roomId, name), UpdateExpression: "SET pinned = :v", ConditionExpression: "skillId = :id",
          ExpressionAttributeValues: { ":v": pinned, ":id": skill.skillId },
        } },
        skillAudit(roomId, user.username, `updated ${name} from v${skill.pinned} to v${pinned}`),
      ]);
    },

    /** What changed between two versions of a room skill: by default from the pinned one to the latest. */
    async diff(user: User, roomId: string, name: string, from: unknown, to: unknown): Promise<FileChange[]> {
      await requireMember(roomId, user.userId);
      const skill = await roomSkill(roomId, name);
      return diffVersions(
        { skillId: skill.skillId, version: pickVersion(from ?? skill.pinned, skill.latest) },
        { skillId: skill.skillId, version: pickVersion(to, skill.latest) },
      );
    },
  };
}
