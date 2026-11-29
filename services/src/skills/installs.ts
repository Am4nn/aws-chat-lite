import type { User } from "../lib/auth.js";
import { Gone, NotFound, ValidationError } from "../lib/errors.js";
import { requireMember } from "../rooms/membership.js";
import { diffVersions, type FileChange } from "./diff.js";
import { libraryRepo, pickVersion } from "./library.js";
import { skillName, type RoomSkill } from "./model.js";
import { skillsRepo } from "./repo.js";

/**
 * A room's installs of global skills. An install pins one version: the room changes only when an owner or admin
 * updates it, never because the library moved on.
 */
export function installsRepo() {
  async function roomSkill(roomId: string, name: string): Promise<RoomSkill> {
    const skill = await skillsRepo().get(roomId, name);
    if (!skill) throw new NotFound(`This room has no skill called ${name}.`);
    return skill;
  }

  return {
    async install(user: User, roomId: string, body: { name?: unknown; version?: unknown; asName?: unknown; agentIds?: unknown }): Promise<RoomSkill> {
      const agentIds = body.agentIds ?? [];
      if (!Array.isArray(agentIds) || !agentIds.every((id) => typeof id === "string")) throw new ValidationError("agentIds must be a list of agent ids.");
      const skill = await libraryRepo().get(skillName(body.name));
      if (skill.deprecated) throw new Gone(`${skill.name} is deprecated in the library; it can't be installed any more.`);
      const name = body.asName === undefined ? skill.name : skillName(body.asName);
      const installed = await skillsRepo().install(user, roomId, skill, pickVersion(body.version, skill.latest), name);
      if (!agentIds.length) return installed;
      await skillsRepo().setAgents(user, roomId, name, agentIds);
      return { ...installed, agents: agentIds };
    },

    /** Re-pins an installed global skill, to a newer version or back to an older one. */
    async update(user: User, roomId: string, name: string, version: unknown): Promise<void> {
      const skill = await roomSkill(roomId, name);
      await skillsRepo().update(user, roomId, name, pickVersion(version, skill.latest));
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
