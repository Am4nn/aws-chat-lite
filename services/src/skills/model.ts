import type { ToolKind } from "../threads/types.js";

export type SkillFile = { path: string; size: number; type: string; sha256: string };
/**
 * A room's view of one skill: its own, or an install of a global skill pinned at a version. `private`: the pinned
 * version was drafted in a thread holding private content.
 */
export type RoomSkill = { name: string; skillId: string; source: "room" | "global"; pinned: number; latest: number;
  description: string; requires: ToolKind[]; agents: string[]; private?: boolean };

/** A version's files are written once under their own prefix, so a reader holding a version always gets its bytes. */
export const skillObjectKey = (skillId: string, version: number, path: string) => `skills/${skillId}/v${version}/${path}`;
