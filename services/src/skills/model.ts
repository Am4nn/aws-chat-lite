import type { ToolKind } from "../threads/types.js";

export type SkillFile = { path: string; size: number; type: string; sha256: string };
export type SkillVersion = {
  skillId: string; version: number; files: SkillFile[]; createdBy: string; createdAt: string; approvedBy?: string; private?: boolean;
};
/**
 * A room's view of one skill: its own, or an install of a global skill pinned at a version. `private`: the pinned
 * version was drafted in a thread holding private content.
 */
export type RoomSkill = { name: string; skillId: string; source: "room" | "global"; pinned: number; latest: number;
  description: string; requires: ToolKind[]; agents: string[]; private?: boolean };
export const SKILL_LIMITS = {
  files: 100, totalBytes: 5_000_000, fileBytes: 1_000_000, nameMax: 64, descriptionMax: 300, perRoom: 50, perAgent: 20,
} as const;

/** A version's files are written once under their own prefix, so a reader holding a version always gets its bytes. */
export const skillObjectKey = (skillId: string, version: number, path: string) => `skills/${skillId}/v${version}/${path}`;
export const draftObjectKey = (draftId: string, path: string) => `skill-drafts/${draftId}/${path}`;

const unbuilt = (): never => { throw new Error("not implemented"); };

export const parseSkillMd: (text: string) => { name: string; description: string; requires: ToolKind[]; body: string } = unbuilt;
export const validateTree: (files: { path: string; bytes: Uint8Array }[]) => Record<string, string> = unbuilt;
export const skillFile: (path: string, text: string) => SkillFile = unbuilt;
