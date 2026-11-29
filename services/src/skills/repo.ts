import type { User } from "../lib/auth.js";
import type { RoomSkill, SkillFile, SkillVersion } from "./model.js";

/** Who a new version is by: the member who wrote it, or whoever a reviewed draft came from and who approved it. */
type Authorship = { createdBy?: string; approvedBy?: string; private?: boolean };

const unbuilt = (): never => { throw new Error("not implemented"); };

export function skillsRepo(): {
  listRoom(roomId: string): Promise<RoomSkill[]>;
  get(roomId: string, name: string): Promise<RoomSkill | null>;
  createRoomSkill(user: User, roomId: string, files: Record<string, string>, by?: Authorship): Promise<RoomSkill>;
  saveVersion(user: User, roomId: string, name: string, files: Record<string, string>, by?: Authorship): Promise<SkillVersion>;
  grantedTo(roomId: string, agentId: string): Promise<RoomSkill[]>;
  readFile(skillId: string, version: number, path: string): Promise<string | null>;
  versionFiles(skillId: string, version: number): Promise<SkillFile[]>;
} {
  return {
    listRoom: unbuilt, get: unbuilt, createRoomSkill: unbuilt, saveVersion: unbuilt, grantedTo: unbuilt, readFile: unbuilt, versionFiles: unbuilt,
  };
}
