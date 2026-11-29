import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { auditRepo } from "../audit/repo.js";
import { docClient, tableName } from "../lib/db.js";
import { Conflict, Forbidden, Gone } from "../lib/errors.js";
import { roomSkillKey, skillMetaKey, skillVersionKey } from "../lib/keys.js";
import { filesBucket, objects } from "../lib/s3.js";
import { sleep } from "../lib/sleep.js";
import { roomsRepo } from "../rooms/repo.js";
import { installsRepo } from "./installs.js";
import { libraryRepo, skillObjectKey } from "./library.js";
import { publishRepo } from "./publish.js";

// Runs against DynamoDB and S3 on Floci: npm run floci:up && npm run deploy:local, then npm -w services run test:int
const user = (name: string) => ({ userId: randomUUID(), username: name });
const boss = user("boss");
const put = (Item: Record<string, unknown>) => docClient().send(new PutCommand({ TableName: tableName(), Item }));

/** A room's own skill at version `version`, written as the room skills repo stores one. */
async function roomSkillVersion(roomId: string, name: string, skillId: string, version: number, files: Record<string, string>) {
  const manifest = Object.entries(files).map(([path, text]) => ({
    path, size: Buffer.byteLength(text), type: "text/markdown", sha256: createHash("sha256").update(text).digest("hex"),
  }));
  for (const [path, text] of Object.entries(files)) {
    await objects().send(new PutObjectCommand({ Bucket: filesBucket(), Key: skillObjectKey(skillId, version, path), Body: text, ContentType: "text/markdown" }));
  }
  const createdAt = new Date().toISOString();
  await put({ ...skillVersionKey(skillId, version), skillId, version, files: manifest, createdBy: "owner", createdAt });
  await put({ ...skillMetaKey(skillId), skillId, name, description: `${name}, by a room.`, requires: [], scope: "room", roomId, latest: version, createdBy: "owner", createdAt });
  await put({ ...roomSkillKey(roomId, name), skillId, source: "room", pinned: version });
}

async function room(label: string) {
  const [owner, member] = [user("owner"), user("member")];
  const rooms = roomsRepo();
  const { roomId } = await rooms.createRoom(owner, label);
  const { code } = await rooms.rotateInvite(roomId, owner.userId);
  await rooms.acceptInvite(code, member);
  return { owner, member, roomId };
}

describe("global skill library on Floci", () => {
  it("the deploy seeded the starter skills", async () => {
    const names = (await libraryRepo().list()).map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(["pr-review", "meeting-notes-to-tasks", "csv-summary"]));
    const pr = await libraryRepo().files("pr-review", undefined);
    expect(pr.files.map((f) => f.path)).toEqual(expect.arrayContaining(["SKILL.md", "checklist.md"]));
    expect(await libraryRepo().file("pr-review", undefined, "SKILL.md")).toMatch(/^---\r?\nname: pr-review\r?\n/);
  });

  it("a room shares a skill, an admin approves it under a new name, another room installs, updates and diffs it", async () => {
    const source = await room("Source");
    const skillId = randomUUID();
    await roomSkillVersion(source.roomId, "notes", skillId, 1, { "SKILL.md": "---\nname: notes\ndescription: Notes.\n---\nv1" });
    await expect(publishRepo().request(source.member, source.roomId, "notes")).rejects.toThrow(Forbidden);
    const first = await publishRepo().request(source.owner, source.roomId, "notes");
    expect((await publishRepo().list()).find((r) => r.requestId === first)).toMatchObject({ name: "notes", version: 1, by: "owner" });
    expect((await publishRepo().diff(first)).map((f) => [f.path, f.change])).toEqual([["SKILL.md", "added"]]);

    const libraryName = `notes-${randomUUID().slice(0, 8)}`;
    const v1 = await publishRepo().approve(boss, first, libraryName);
    expect(v1).toMatchObject({ name: libraryName, latest: 1, scope: "global" });
    await expect(publishRepo().approve(boss, first)).rejects.toThrow(Conflict);
    expect(await libraryRepo().file(libraryName, 1, "SKILL.md")).toMatch(/v1$/);

    await roomSkillVersion(source.roomId, "notes", skillId, 2, { "SKILL.md": "---\nname: notes\ndescription: Notes.\n---\nv2", "more.md": "more" });
    const second = await publishRepo().request(source.owner, source.roomId, "notes");
    expect((await publishRepo().list()).find((r) => r.requestId === second)?.globalLatest).toBe(1);
    expect((await publishRepo().diff(second)).map((f) => [f.path, f.change])).toEqual([["more.md", "added"], ["SKILL.md", "changed"]]);
    expect(await publishRepo().approve(boss, second, "ignored")).toMatchObject({ name: libraryName, latest: 2 });

    const target = await room("Target");
    await expect(installsRepo().install(target.member, target.roomId, { name: libraryName })).rejects.toThrow(Forbidden);
    const installed = await installsRepo().install(target.owner, target.roomId, { name: libraryName, version: 1, asName: "team-notes" });
    expect(installed).toMatchObject({ name: "team-notes", source: "global", pinned: 1, latest: 2, agents: [] });
    await expect(installsRepo().install(target.owner, target.roomId, { name: libraryName, asName: "team-notes" })).rejects.toThrow(Conflict);
    expect((await installsRepo().diff(target.member, target.roomId, "team-notes", undefined, undefined)).map((f) => f.path)).toEqual(["more.md", "SKILL.md"]);
    await installsRepo().update(target.owner, target.roomId, "team-notes", 2);
    const { Item } = await docClient().send(new GetCommand({ TableName: tableName(), Key: roomSkillKey(target.roomId, "team-notes"), ConsistentRead: true }));
    expect(Item).toMatchObject({ pinned: 2, source: "global" });

    const log = (await auditRepo().list(target.roomId)).entries.map((e) => e.detail);
    expect(log).toEqual([`updated team-notes from v1 to v2`, `installed ${libraryName} v1 from the library as team-notes`]);
    expect((await auditRepo().list(source.roomId)).entries.map((e) => e.detail)).toContain(`approved sharing notes v1 to the library as ${libraryName}`);

    await libraryRepo().deprecate(libraryName);
    await expect(installsRepo().install(target.owner, target.roomId, { name: libraryName, asName: "again" })).rejects.toThrow(Gone);
  });

  it("a rejection is logged with its reason and leaves the library alone", async () => {
    const source = await room("Rejected");
    await roomSkillVersion(source.roomId, "draft", randomUUID(), 1, { "SKILL.md": "---\nname: draft\ndescription: Draft.\n---\n" });
    const requestId = await publishRepo().request(source.owner, source.roomId, "draft");
    await publishRepo().reject(boss, requestId, "Too specific to one team.");
    expect((await publishRepo().list()).map((r) => r.requestId)).not.toContain(requestId);
    expect((await auditRepo().list(source.roomId)).entries[0]!.detail).toBe("declined sharing draft v1 to the library: Too specific to one team.");
  });

  it("two writers of the same library skill never share a version: one waits out the other's lease", async () => {
    const library = libraryRepo();
    const name = `race-${randomUUID().slice(0, 8)}`;
    const input = { name, description: "Race.", requires: [], files: [], createdBy: "test" };
    await library.create(input, async () => {});
    const slowFiles = () => sleep(1000);
    const results = await Promise.allSettled([library.addVersion(name, input, slowFiles), library.addVersion(name, input, slowFiles)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")?.reason).toBeInstanceOf(Conflict);
    expect((await library.get(name)).latest).toBe(2);
  });
});
