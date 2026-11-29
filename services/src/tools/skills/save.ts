import { Forbidden, NotFound, ValidationError } from "../../lib/errors.js";
import { agentDraftTexts, dropAgentDraft, saveAgentDraft } from "../../skills/agent-drafts.js";
import { parseSkillMd, skillFile, validateTree, type RoomSkill, type SkillFile } from "../../skills/model.js";
import { skillsRepo } from "../../skills/repo.js";
import { answer, refusal } from "../answer.js";
import type { Tool, ToolEnv } from "../types.js";

const BAD_FILES = "files maps each file's path in the skill to its text, SKILL.md included.";

/** The folder the model gave, checked by the rules every skill version meets, with its SKILL.md's description. */
function folder(input: Record<string, unknown>): { text: Record<string, string>; description: string } {
  const files = input.files;
  if (!files || typeof files !== "object" || Array.isArray(files) || !Object.values(files).every((t) => typeof t === "string")) {
    throw new ValidationError(BAD_FILES);
  }
  const text = validateTree(Object.entries(files as Record<string, string>).map(([path, t]) => ({ path, bytes: Buffer.from(t) })));
  const { name, description } = parseSkillMd(text["SKILL.md"]!);
  if (name !== input.name) throw new ValidationError(`SKILL.md names the skill ${name}, not ${String(input.name)}: they must match.`);
  return { text, description };
}

/** The room skill the draft would change, or null for a new one. An agent changes only a room skill it was given. */
async function target(name: string, env: ToolEnv): Promise<RoomSkill | null> {
  const skill = await skillsRepo().get(env.room.roomId, name);
  if (!skill) return null;
  if (skill.source !== "room") throw new ValidationError(`${name} comes from the skill library, so it changes only there.`);
  if (!skill.agents.includes(env.room.agentId)) {
    throw new Forbidden(`${name} is a skill here that you weren't given, so you can't change it. Pick another name for a new skill.`);
  }
  return skill;
}

/**
 * An agent drafts a room skill: a new one, or the next version of one it was given. A skill becomes the prompt of
 * every agent granted it, so the call always asks, and only an owner or admin may approve: the card shows every file
 * of a draft stored apart from the room's skills. The approved call saves that draft, by the agent and approved by the
 * member; a new skill reaches no agent until an owner or admin grants it. `base` is the version the draft builds on,
 * so a version saved while the card waited is never silently replaced.
 */
export const SKILL_SAVE: Tool = {
  spec: {
    name: "skill_save",
    description: "Draft a room skill: a new one, or a new version of one of your skills. Give every file of the skill, "
      + "SKILL.md included: its frontmatter has the name and a one-line description, then come the instructions. "
      + "An owner or admin reads the draft before any agent can use it.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "The skill's name, as SKILL.md gives it: a-z, 0-9 and dashes." },
        files: { type: "object", additionalProperties: { type: "string" }, description: "Each file's path in the skill, mapped to its text." },
        change: { type: "string", description: "What this version changes, for whoever reviews it." },
      },
      required: ["name", "files"],
    },
  },
  kind: "skills",
  write: true,
  managersApprove: true,
  detail: (input) => String(input.name ?? ""),
  // An approved call carries the draft its card showed, checked when it was drafted.
  check: (input, env) => refusal(async () => {
    if (!env.approver) folder(input);
    const skill = await target(String(input.name), env);
    if (env.approver && skill?.latest !== input.base) {
      return `${String(input.name)} changed while this waited for approval. Read it again and save your changes on top.`;
    }
    return null;
  }),
  ask: (input) => (input.base === undefined ? `Add the skill ${String(input.name)} to the room?` : `Save a new version of the skill ${String(input.name)}?`),
  pinned: async (input, env) => {
    const name = String(input.name);
    const { text, description } = folder(input);
    const skill = await target(name, env);
    const files = Object.entries(text).map(([path, t]) => skillFile(path, t));
    const { roomId, agentName, tainted } = env.room;
    const draftId = await saveAgentDraft({ roomId, name, description, by: `@${agentName}`, private: tainted }, text, files);
    return {
      name, ...(typeof input.change === "string" && input.change && { change: input.change }), draftId, files,
      ...(skill && { base: skill.latest }), ...(tainted && { private: true }),
    };
  },
  run: (input, env) => answer(async () => {
    if (!env.approver) throw new Forbidden("A skill needs an owner's or admin's approval.");
    const name = String(input.name);
    const draftId = String(input.draftId);
    const text = await agentDraftTexts(draftId, input.files as SkillFile[]);
    if (!text) throw new NotFound("That draft expired; save the skill again.");
    const by = { createdBy: `@${env.room.agentName}`, approvedBy: env.approver.username, ...(input.private === true && { private: true }) };
    const repo = skillsRepo();
    if (input.base === undefined) {
      await repo.createRoomSkill(env.approver, env.room.roomId, text, by);
      await dropAgentDraft(draftId);
      return `Added the skill ${name}. Only the agents an owner or admin gives it to can use it.`;
    }
    const { version } = await repo.saveVersion(env.approver, env.room.roomId, name, text, by, Number(input.base));
    await dropAgentDraft(draftId);
    return `Saved ${name} v${version}.`;
  }),
};
