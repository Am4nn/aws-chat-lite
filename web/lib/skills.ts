import type { ToolKind } from "./types";

// Agent skills: mirrors services/src/skills/model.ts and the skills HTTP API.
export type SkillFile = { path: string; size: number; type: string; sha256: string };
export type SkillMeta = {
  skillId: string; name: string; description: string; requires: ToolKind[]; scope: "room" | "global";
  roomId?: string; latest: number; createdBy: string; createdAt: string; deprecated?: boolean;
};
export type SkillVersionInfo = { version: number; createdBy: string; createdAt: string };
/** A room's view of one skill: its own, or an install of a global skill pinned at a version. */
export type RoomSkill = {
  name: string; skillId: string; source: "room" | "global"; pinned: number; latest: number;
  description: string; requires: ToolKind[]; agents: string[];
};
/** A proposed version waiting for an owner's or admin's review, from the editor, a zip, GitHub or an agent. */
export type SkillDraft = { draftId: string; name: string; description: string; files: SkillFile[] };

// The global library.
export type LibrarySkill = SkillMeta & { versions: SkillVersionInfo[] };
/** One library skill at one version: its files, with every version it has. */
export type LibrarySkillDetail = { skill: SkillMeta; versions: SkillVersionInfo[]; files: SkillFile[] };
export type SkillDiffFile = { path: string; change: "added" | "removed" | "changed"; before?: string; after?: string };
/**
 * A room skill version sent to the library, waiting for an admin. `globalLatest` is set when it is a new version of a
 * global skill this room published before; without it, a catalog skill of the same name is a clash to rename.
 */
export type PublishRequest = {
  requestId: string; roomId: string; skillId: string; name: string; description: string; version: number;
  by: string; createdAt: string; files: SkillFile[]; globalLatest?: number;
};
