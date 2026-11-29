import type { Agent, RoomSkill, SkillFile } from "@/lib/types";

export const roomSkill = (name: string, over: Partial<RoomSkill> = {}): RoomSkill => ({
  name, skillId: `s-${name}`, source: "room", pinned: 3, latest: 3, description: `What ${name} is for`, requires: [], agents: [], ...over,
});

export const skillFile = (path: string, type = "text/markdown"): SkillFile => ({ path, size: 1200, type, sha256: "x" });

export const roomAgent = (name: string, over: Partial<Agent> = {}): Agent => ({
  agentId: name, name, instructions: "", tools: ["web"], model: "room", builtIn: false,
  createdBy: "u1", createdByName: "aman", createdAt: "2026-11-11T10:00:00Z", updatedAt: "2026-11-11T10:00:00Z", ...over,
});
