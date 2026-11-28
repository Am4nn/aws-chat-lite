import type { ToolSpec } from "../models/gateway.js";
import type { RoomSkill } from "../skills/model.js";
import { skillsRepo } from "../skills/repo.js";
import type { ToolKind } from "../threads/types.js";
import { cut } from "../tools/cut.js";

/** The version of each skill a run fixed when it started, by name. */
export type SkillVersions = Record<string, { skillId: string; version: number }>;

/** A skill granted to the agent of a run's lane, at the version the run fixed: what its prompt lists and `skill_read` reads. */
export type SkillCard = Pick<RoomSkill, "name" | "skillId" | "description" | "requires" | "private"> & { version: number };

export const SKILL_READ = "skill_read";
const SKILL_MD = "SKILL.md";
/** Up to 20 skills share this; a long description is cut so every name still fits. */
const LISTING_CHARS = 3000;

export const fixedVersions = (skills: RoomSkill[]): SkillVersions =>
  Object.fromEntries(skills.map((s) => [s.name, { skillId: s.skillId, version: s.pinned }]));

/** The granted skills the run fixed a version of; one granted since it started waits for the next run. */
export const skillCards = (skills: RoomSkill[], fixed: SkillVersions): SkillCard[] => skills.flatMap((s) => {
  const at = fixed[s.name];
  if (!at || at.skillId !== s.skillId) return [];
  return [{ name: s.name, skillId: s.skillId, description: s.description, requires: s.requires, version: at.version, ...(s.private && { private: true }) }];
});

/** The skills a call may use: a version drafted in a private thread only where private content may go. */
export const usableSkills = (skills: SkillCard[], privateOk: boolean) => skills.filter((s) => privateOk || !s.private);

export function skillListing(skills: SkillCard[]): string | undefined {
  if (!skills.length) return undefined;
  const room = Math.floor(LISTING_CHARS / skills.length);
  const lines = skills.map((s) => `- ${s.name}: ${s.description.slice(0, Math.max(0, room - s.name.length - 4))}`);
  return ["Your skills: how this room does certain tasks. When a task fits one, read it first with skill_read and follow it. "
    + "In the sandbox, a skill's files are in .skills/<name>/.", ...lines].join("\n");
}

export function skillReadSpec(skills: SkillCard[]): ToolSpec | undefined {
  if (!skills.length) return undefined;
  return {
    name: SKILL_READ,
    description: "Read one of your skills: its SKILL.md, or another of its files by path, such as a doc it points to.",
    inputSchema: {
      type: "object",
      properties: { name: { enum: skills.map((s) => s.name) }, path: { type: "string", description: "A file in the skill; SKILL.md by default." } },
      required: ["name"],
    },
  };
}

export const skillReadDetail = (input: Record<string, unknown>) =>
  `Using ${String(input.name ?? "")}${input.path && input.path !== SKILL_MD ? `: ${String(input.path)}` : ""}`;

/**
 * One `skill_read` call. Only a skill granted to the lane's agent is read, at the version the run fixed. Its text is
 * framed as what it is, the room's own instructions, unlike other tool results. `kinds` are the agent's tool kinds,
 * so a skill that needs one it lacks says so, and the agent can tell the person rather than try.
 */
export async function readSkill(
  skills: SkillCard[], input: Record<string, unknown>, { privateOk, kinds }: { privateOk: boolean; kinds: ToolKind[] },
  repo: Pick<ReturnType<typeof skillsRepo>, "readFile" | "versionFiles"> = skillsRepo(),
): Promise<{ ok: boolean; output: string }> {
  const name = String(input.name ?? "");
  const path = typeof input.path === "string" && input.path ? input.path : SKILL_MD;
  const skill = skills.find((s) => s.name === name);
  if (!skill) return { ok: false, output: `You have no skill named "${name}". Your skills: ${skills.map((s) => s.name).join(", ")}.` };
  if (skill.private && !privateOk) return { ok: false, output: `${name} was drafted in a thread with private content, so it can't be read here.` };
  const text = await repo.readFile(skill.skillId, skill.version, path);
  if (text === null) {
    const files = await repo.versionFiles(skill.skillId, skill.version);
    return { ok: false, output: `${name} has no file ${path}. Its files: ${files.map((f) => f.path).join(", ")}.` };
  }
  const missing = skill.requires.filter((k) => !kinds.includes(k));
  return {
    ok: true,
    output: [
      `${path} of the skill ${name}, version ${skill.version}: a room skill, written or approved by this room's owners and admins.`,
      missing.length > 0 && `It needs tools you don't have (${missing.join(", ")}): say so if the task needs them, rather than trying without.`,
      "",
      cut(text),
    ].filter((l) => l !== false).join("\n"),
  };
}
