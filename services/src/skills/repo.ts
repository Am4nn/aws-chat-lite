import type { RoomSkill, SkillFile } from "./model.js";

const unbuilt = (): never => { throw new Error("not implemented"); };

export function skillsRepo(): {
  grantedTo(roomId: string, agentId: string): Promise<RoomSkill[]>;
  readFile(skillId: string, version: number, path: string): Promise<string | null>;
  versionFiles(skillId: string, version: number): Promise<SkillFile[]>;
} {
  return { grantedTo: unbuilt, readFile: unbuilt, versionFiles: unbuilt };
}
