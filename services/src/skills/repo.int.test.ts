import { randomUUID } from "node:crypto";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { describe, expect, it } from "vitest";
import { agentsRepo } from "../agents/repo.js";
import { auditRepo } from "../audit/repo.js";
import { docClient, tableName } from "../lib/db.js";
import { roomMetaKey } from "../lib/keys.js";
import { roomsRepo } from "../rooms/repo.js";
import { skillsRepo } from "./repo.js";

// Runs against DynamoDB and S3 on Floci: npm run floci:up && npm run deploy:local, then npm -w services run test:int.
const user = (name: string) => ({ userId: randomUUID(), username: name });
const skillMd = (name: string, description = "Review a PR against our checklist") => `---\nname: ${name}\ndescription: ${description}\n---\nRead the diff.`;

async function room() {
  const owner = user("owner");
  const member = user("bea");
  const rooms = roomsRepo();
  const { roomId } = await rooms.createRoom(owner, "Skills");
  await rooms.acceptInvite((await rooms.rotateInvite(roomId, owner.userId)).code, member);
  const scout = await agentsRepo().create(owner, roomId, { name: "scout", instructions: "", tools: ["web"], model: "room" });
  return { owner, member, roomId, scout };
}

describe("room skills on Floci", () => {
  it("creates a skill, saves versions with their own files, and rolls back by pinning", async () => {
    const { owner, roomId } = await room();
    const repo = skillsRepo();
    const created = await repo.createRoomSkill(owner, roomId, { "SKILL.md": skillMd("pr-review"), "checklist.md": "1. Tests" });
    expect(created).toMatchObject({ name: "pr-review", source: "room", pinned: 1, latest: 1, agents: [] });
    const v2 = await repo.saveVersion(owner, roomId, "pr-review", { "SKILL.md": skillMd("pr-review", "Review with care") });
    expect(v2).toMatchObject({ version: 2, createdBy: "owner", files: [expect.objectContaining({ path: "SKILL.md" })] });

    expect(await repo.get(roomId, "pr-review")).toMatchObject({ pinned: 2, latest: 2, description: "Review with care" });
    expect(await repo.readFile(created.skillId, 1, "checklist.md")).toBe("1. Tests");
    expect(await repo.readFile(created.skillId, 2, "checklist.md")).toBeNull();
    expect((await repo.versionFiles(created.skillId, 1)).map((f) => f.path)).toEqual(["SKILL.md", "checklist.md"]);
    expect((await repo.versions(created.skillId)).map((v) => v.version)).toEqual([1, 2]);

    await repo.rollback(owner, roomId, "pr-review", 1);
    expect(await repo.listRoom(roomId)).toEqual([expect.objectContaining({ name: "pr-review", pinned: 1, latest: 2, description: "Review a PR against our checklist" })]);
    const { entries } = await auditRepo().list(roomId);
    expect(entries.filter((e) => e.kind === "skill").map((e) => e.detail).sort())
      .toEqual(["created skill pr-review", "pinned pr-review to v1", "saved pr-review v2"]);
  });

  it("lets only owners and admins change skills, while every member reads them", async () => {
    const { owner, member, roomId } = await room();
    const repo = skillsRepo();
    await expect(repo.createRoomSkill(member, roomId, { "SKILL.md": skillMd("notes") })).rejects.toThrow("Only the room's owner and admins can change its skills.");
    await repo.createRoomSkill(owner, roomId, { "SKILL.md": skillMd("notes") });
    await expect(repo.saveVersion(member, roomId, "notes", { "SKILL.md": skillMd("notes") })).rejects.toThrow("Only the room's owner and admins");
    await expect(repo.createRoomSkill(user("stranger"), roomId, { "SKILL.md": skillMd("x") })).rejects.toThrow("Room not found.");
  });

  it("keeps names unique in the room, even for two creates at once", async () => {
    const { owner, roomId } = await room();
    const repo = skillsRepo();
    const results = await Promise.allSettled([
      repo.createRoomSkill(owner, roomId, { "SKILL.md": skillMd("notes") }), repo.createRoomSkill(owner, roomId, { "SKILL.md": skillMd("notes") }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await repo.listRoom(roomId)).toHaveLength(1);
  });

  it("refuses a 51st skill", async () => {
    const { owner, roomId } = await room();
    await docClient().send(new UpdateCommand({
      TableName: tableName(), Key: roomMetaKey(roomId), UpdateExpression: "SET skillCount = :n", ExpressionAttributeValues: { ":n": 50 },
    }));
    await expect(skillsRepo().createRoomSkill(owner, roomId, { "SKILL.md": skillMd("notes") })).rejects.toThrow("A room has at most 50 skills.");
  });

  it("grants to agents, the built-in included, and a delete takes the grants and the files with it", async () => {
    const { owner, roomId, scout } = await room();
    const repo = skillsRepo();
    const { skillId } = await repo.createRoomSkill(owner, roomId, { "SKILL.md": skillMd("pr-review") });
    await repo.setAgents(owner, roomId, "pr-review", [scout.agentId, "agent"]);
    expect((await repo.get(roomId, "pr-review"))!.agents.sort()).toEqual(["agent", scout.agentId].sort());
    expect((await repo.grantedTo(roomId, scout.agentId)).map((s) => s.name)).toEqual(["pr-review"]);
    expect((await agentsRepo().list(roomId)).find((a) => a.builtIn)).toMatchObject({ name: "agent", skills: ["pr-review"] });

    await repo.setAgents(owner, roomId, "pr-review", ["agent"]);
    expect(await repo.grantedTo(roomId, scout.agentId)).toEqual([]);

    await repo.remove(owner, roomId, "pr-review");
    expect(await repo.listRoom(roomId)).toEqual([]);
    expect(await repo.readFile(skillId, 1, "SKILL.md")).toBeNull();
    expect((await agentsRepo().byId(roomId, "agent"))?.skills ?? []).toEqual([]);
    await repo.createRoomSkill(owner, roomId, { "SKILL.md": skillMd("pr-review") });
    expect((await repo.get(roomId, "pr-review"))!.agents).toEqual([]);
  });
});
