import type { ToolKind } from "../threads/types.js";

export type SkillScope = "room" | "global";
export type SkillFile = { path: string; size: number; type: string; sha256: string };
export type SkillMeta = { skillId: string; name: string; description: string; requires: ToolKind[]; scope: SkillScope;
  roomId?: string; latest: number; createdBy: string; createdAt: string; deprecated?: boolean };
export type SkillVersion = { skillId: string; version: number; files: SkillFile[]; createdBy: string; createdAt: string;
  approvedBy?: string; private?: boolean };
/** A room's view of one skill: its own, or an install of a global skill pinned at a version. */
export type RoomSkill = { name: string; skillId: string; source: "room" | "global"; pinned: number; latest: number;
  description: string; requires: ToolKind[]; agents: string[] /* agentIds granted */ };
export const SKILL_LIMITS = { files: 100, totalBytes: 5_000_000, fileBytes: 1_000_000, nameMax: 64, descriptionMax: 300,
  perRoom: 50, perAgent: 20 } as const;
