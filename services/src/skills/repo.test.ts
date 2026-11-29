import { afterEach, describe, expect, it, vi } from "vitest";
import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { skillsRepo } from "./repo.js";

const stored = vi.hoisted(() => ({ puts: [] as string[], deletes: [] as string[], reads: [] as string[] }));
vi.mock("./storage.js", async (real) => ({
  ...await real<typeof import("./storage.js")>(),
  putFiles: async (keyOf: (path: string) => string, files: Record<string, string>) => void stored.puts.push(...Object.keys(files).map(keyOf)),
  findText: async (key: string) => (stored.reads.push(key), "---\nname: pr-review\ndescription: The old way\n---\n"),
  findBytes: async (key: string) => (key.endsWith("gone.md") ? null : new TextEncoder().encode(key)),
}));
vi.mock("../workspace/storage.js", () => ({ deleteObjects: async (keys: string[]) => void stored.deletes.push(...keys) }));
vi.mock("../audit/repo.js", () => ({ auditRepo: () => ({ record: async () => ({}) }) }));

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

afterEach(() => {
  vi.restoreAllMocks();
  stored.puts.length = 0;
  stored.deletes.length = 0;
  stored.reads.length = 0;
});

const ann = { userId: "u1", username: "ann" };
const SKILL = "---\nname: pr-review\ndescription: Review a PR\n---\nRead the diff.";
const roomSkill = { pk: "ROOM#r", sk: "SKILL#pr-review", name: "pr-review", skillId: "s1", source: "room", pinned: 2, description: "Review a PR", requires: [] };
const agent = (agentId: string, skills?: string[]) => ({
  pk: "ROOM#r", sk: `AGENT#${agentId}`, agentId, name: agentId, builtIn: false, ...(skills && { skills: new Set(skills) }),
});

type Fake = {
  role?: string; agents?: Record<string, unknown>[]; reserved?: number; cancelAt?: number; source?: string; files?: { path: string }[];
  grantSeq?: number; skillCount?: number;
};

/** Room `r`, where the caller has `role` and `pr-review` (s1) is at v2; a transaction fails at item `cancelAt`. */
function fakeTable({ role = "admin", agents = [agent("scout")], reserved = 3, cancelAt, source = "room", files = [], grantSeq, skillCount }: Fake = {}) {
  return vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => {
    if (c instanceof GetCommand) {
      const { sk } = c.input.Key as { sk: string };
      if (sk.startsWith("MEMBER#")) return { Item: { role } };
      if (sk === "SKILL#pr-review") return { Item: { ...roomSkill, source, ...(grantSeq !== undefined && { grantSeq }) } };
      if (sk === "VER#000001") return { Item: { skillId: "s1", version: 1, files } };
      if (sk === "META") return { Item: c.input.Key!.pk === "ROOM#r" ? { skillCount } : { skillId: "s1", latest: 2 } };
      return {};
    }
    if (c instanceof QueryCommand) return { Items: String(c.input.ExpressionAttributeValues?.[":a"]) === "AGENT#" ? agents : [] };
    if (c instanceof UpdateCommand && c.input.UpdateExpression?.startsWith("ADD reserved")) return { Attributes: { reserved } };
    if (c instanceof TransactWriteCommand && cancelAt !== undefined) {
      throw Object.assign(new Error("cancelled"), {
        name: "TransactionCanceledException",
        CancellationReasons: c.input.TransactItems!.map((_, i) => ({ Code: i === cancelAt ? "ConditionalCheckFailed" : "None" })),
      });
    }
    return {};
  }) as never);
}

const sent = <T>(send: ReturnType<typeof fakeTable>, type: new (...a: never[]) => T): T[] =>
  send.mock.calls.map(([c]) => c as unknown).filter((c) => c instanceof type) as T[];

describe("skills repo", () => {
  it("lets only the room's owner and admins change its skills", async () => {
    const send = fakeTable({ role: "member" });
    const refusal = "Only the room's owner and admins can change its skills.";
    await expect(skillsRepo().createRoomSkill(ann, "r", { "SKILL.md": SKILL })).rejects.toThrow(refusal);
    await expect(skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL })).rejects.toThrow(refusal);
    await expect(skillsRepo().setAgents(ann, "r", "pr-review", [])).rejects.toThrow(refusal);
    await expect(skillsRepo().remove(ann, "r", "pr-review")).rejects.toThrow(refusal);
    await expect(skillsRepo().rollback(ann, "r", "pr-review", 1)).rejects.toThrow(refusal);
    expect(sent(send, TransactWriteCommand)).toEqual([]);
    expect(stored.puts).toEqual([]);
  });

  it("writes a new skill's files as v1, then claims a slot and the name in one transaction", async () => {
    const send = fakeTable();
    const skill = await skillsRepo().createRoomSkill(ann, "r", { "SKILL.md": SKILL.replace("pr-review", "notes"), "docs/a.md": "a" });
    expect(skill).toMatchObject({ name: "notes", source: "room", pinned: 1, latest: 1, description: "Review a PR", requires: [], agents: [] });
    expect(stored.puts).toEqual([`skills/${skill.skillId}/v1/SKILL.md`, `skills/${skill.skillId}/v1/docs/a.md`]);
    const [items] = sent(send, TransactWriteCommand).map((t) => t.input.TransactItems!);
    expect(items!.map((i) => Object.keys(i)[0])).toEqual(["Update", "Put", "Put", "Put"]);
    expect(items![0]!.Update).toMatchObject({ Key: { pk: "ROOM#r", sk: "META" }, UpdateExpression: "ADD skillCount :one" });
    expect(items![1]!.Put).toMatchObject({ Item: { pk: "ROOM#r", sk: "SKILL#notes", pinned: 1 }, ConditionExpression: "attribute_not_exists(pk)" });
    expect(items![3]!.Put!.Item).toMatchObject({ sk: "VER#000001", createdBy: "ann", files: [{ path: "SKILL.md" }, { path: "docs/a.md" }] });
  });

  it("refuses a taken name or a full room before writing anything, and names the routes use", async () => {
    fakeTable();
    await expect(skillsRepo().createRoomSkill(ann, "r", { "SKILL.md": SKILL })).rejects.toThrow("pr-review is already a skill in this room.");
    fakeTable({ skillCount: 50 });
    await expect(skillsRepo().createRoomSkill(ann, "r", { "SKILL.md": SKILL.replace("pr-review", "notes") })).rejects.toThrow("A room has at most 50 skills.");
    expect(stored.puts).toEqual([]);
    await expect(skillsRepo().createRoomSkill(ann, "r", { "SKILL.md": SKILL.replace("pr-review", "uploads") })).rejects.toThrow("uploads is a reserved name");
  });

  it("reserves a version number before writing its files, so two saves never share a prefix", async () => {
    const send = fakeTable({ reserved: 3 });
    const version = await skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL }, { approvedBy: "bea" });
    expect(version).toMatchObject({ skillId: "s1", version: 3, createdBy: "ann", approvedBy: "bea" });
    expect(stored.puts).toEqual(["skills/s1/v3/SKILL.md"]);
    const [items] = sent(send, TransactWriteCommand).map((t) => t.input.TransactItems!);
    expect(items![0]!.Put).toMatchObject({ Item: { sk: "VER#000003" }, ConditionExpression: "attribute_not_exists(pk)" });
    expect(items![1]!.Update).toMatchObject({ Key: { pk: "SKILL#s1", sk: "META" }, ConditionExpression: "latest < :v" });
    expect(items![2]!.Update).toMatchObject({ Key: { pk: "ROOM#r", sk: "SKILL#pr-review" }, ExpressionAttributeValues: expect.objectContaining({ ":v": 3 }) });
  });

  it("marks the room's skill private while its pinned version was drafted from private content", async () => {
    const send = fakeTable();
    await skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL }, { private: true });
    const [items] = sent(send, TransactWriteCommand).map((t) => t.input.TransactItems!);
    expect(items![0]!.Put!.Item).toMatchObject({ private: true });
    expect(items![2]!.Update).toMatchObject({ ExpressionAttributeNames: { "#private": "private" }, ExpressionAttributeValues: expect.objectContaining({ ":private": true }) });
  });

  it("keeps a skill's name, and refuses a save that lost the race for the newest version", async () => {
    fakeTable();
    await expect(skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL.replace("pr-review", "other") }))
      .rejects.toThrow("SKILL.md must keep name: pr-review; a skill's name can't change.");
    fakeTable({ cancelAt: 1 });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL })).rejects.toThrow("pr-review just changed; try again.");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("unused"), "skills/s1/v3/");
  });

  it("never deletes the files of a save that lost a race, so the run Lambda needs no right to delete them", async () => {
    fakeTable({ cancelAt: 2 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(skillsRepo().createRoomSkill(ann, "r", { "SKILL.md": SKILL.replace("pr-review", "notes") })).rejects.toThrow();
    fakeTable({ cancelAt: 1 });
    await expect(skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL })).rejects.toThrow();
    expect(stored.deletes).toEqual([]);
  });

  it("saves over the version the editor started from, or tells who saved a newer one first", async () => {
    const send = fakeTable();
    await skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL }, {}, 2);
    const [items] = sent(send, TransactWriteCommand).map((t) => t.input.TransactItems!);
    expect(items![1]!.Update).toMatchObject({ ConditionExpression: "latest < :v AND latest = :base", ExpressionAttributeValues: expect.objectContaining({ ":base": 2 }) });
    const newer = "Someone saved a newer version of pr-review. Reload to see it.";
    stored.puts.length = 0;
    await expect(skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL }, {}, 1)).rejects.toThrow(newer);
    expect(stored.puts).toEqual([]);
    fakeTable({ cancelAt: 1 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(skillsRepo().saveVersion(ann, "r", "pr-review", { "SKILL.md": SKILL }, {}, 2)).rejects.toThrow(newer);
  });

  it("grants and revokes by changing only the agents whose switch moved, capped per agent, marking each grant", async () => {
    const send = fakeTable({ agents: [agent("scout"), agent("helper", ["pr-review"]), agent("idle")] });
    await skillsRepo().setAgents(ann, "r", "pr-review", ["scout"]);
    expect(sent(send, UpdateCommand).map((u) => [u.input.Key!.sk, u.input.UpdateExpression])).toEqual([["AGENT#helper", "DELETE skills :name"]]);
    const [grant] = sent(send, TransactWriteCommand).map((t) => t.input.TransactItems!);
    expect(grant!.map((i) => [i.Update!.Key!.sk, i.Update!.UpdateExpression])).toEqual([["AGENT#scout", "ADD skills :name"], ["SKILL#pr-review", "ADD grantSeq :one"]]);
    expect(grant![0]!.Update!.ConditionExpression).toContain("size(skills) < :max");
    fakeTable({ agents: [agent("scout")], cancelAt: 0 });
    await expect(skillsRepo().setAgents(ann, "r", "pr-review", ["scout"])).rejects.toThrow("@scout already has 20 skills, or was just deleted.");
    await expect(skillsRepo().setAgents(ann, "r", "pr-review", ["ghost"])).rejects.toThrow("No such agent in this room.");
  });

  it("a deleted skill loses its grants in the same transaction, which fails if a grant landed since they were read", async () => {
    const send = fakeTable({ agents: [agent("helper", ["pr-review"]), agent("idle")], grantSeq: 4 });
    await skillsRepo().remove(ann, "r", "pr-review");
    expect(sent(send, UpdateCommand)).toEqual([]);
    const [items] = sent(send, TransactWriteCommand).map((t) => t.input.TransactItems!);
    expect(items![0]!.Delete).toMatchObject({
      ConditionExpression: "skillId = :id AND grantSeq = :seq", ExpressionAttributeValues: { ":id": "s1", ":seq": 4 },
    });
    expect(items!.filter((i) => i.Update?.UpdateExpression === "DELETE skills :name").map((i) => i.Update!.Key!.sk)).toEqual(["AGENT#helper"]);
    fakeTable({ agents: [agent("helper", ["pr-review"])], cancelAt: 0 });
    await expect(skillsRepo().remove(ann, "r", "pr-review")).rejects.toThrow("pr-review just changed; try again.");
  });

  it("reads a version's files for the sandbox, skipping one deleted meanwhile with a log line", async () => {
    fakeTable({ files: [{ path: "SKILL.md" }, { path: "docs/gone.md" }] });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const files = await skillsRepo().versionBytes("s1", 1);
    expect(files.map((f) => f.path)).toEqual(["SKILL.md"]);
    expect(new TextDecoder().decode(files[0]!.bytes)).toBe("skills/s1/v1/SKILL.md");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("missing"), "skills/s1/v1/docs/gone.md");
  });

  it("reads only a file the version lists, so a path can never reach another key", async () => {
    fakeTable({ files: [{ path: "SKILL.md" }] });
    expect(await skillsRepo().readFile("s1", 1, "SKILL.md")).toContain("name: pr-review");
    for (const path of ["../../s2/v1/SKILL.md", "docs/a.md", ""]) expect(await skillsRepo().readFile("s1", 1, path)).toBeNull();
    expect(await skillsRepo().readFile("s1", 4, "SKILL.md")).toBeNull();
    expect(stored.reads).toEqual(["skills/s1/v1/SKILL.md"]);
  });

  it("rolls back by pinning an older version and taking its description", async () => {
    const send = fakeTable();
    await skillsRepo().rollback(ann, "r", "pr-review", 1);
    const [pin] = sent(send, UpdateCommand);
    expect(pin!.input).toMatchObject({ Key: { sk: "SKILL#pr-review" }, ExpressionAttributeValues: { ":v": 1, ":description": "The old way" } });
    await expect(skillsRepo().rollback(ann, "r", "pr-review", 7)).rejects.toThrow("No such version.");
  });

  it("installs a library version under the room's name for it, within the room's cap, with that version's description", async () => {
    const send = fakeTable();
    const skill = await skillsRepo().install(ann, "r", { name: "pr-review", skillId: "g1", latest: 3 }, 1, "team-review");
    expect(skill).toEqual({
      name: "team-review", skillId: "g1", source: "global", pinned: 1, latest: 3, description: "The old way", requires: [], agents: [],
    });
    const [items] = sent(send, TransactWriteCommand).map((t) => t.input.TransactItems!);
    expect(items!.map((i) => Object.keys(i)[0])).toEqual(["Update", "Put"]);
    expect(items![0]!.Update).toMatchObject({ Key: { pk: "ROOM#r", sk: "META" }, UpdateExpression: "ADD skillCount :one" });
    expect(items![1]!.Put).toMatchObject({
      Item: { pk: "ROOM#r", sk: "SKILL#team-review", skillId: "g1", source: "global", pinned: 1, private: false },
      ConditionExpression: "attribute_not_exists(pk)",
    });
    expect(stored.puts).toEqual([]);
  });

  it("grants the ticked agents in the install's own transaction, so a full agent leaves nothing installed", async () => {
    const send = fakeTable({ agents: [agent("scout"), agent("helper")] });
    const skill = await skillsRepo().install(ann, "r", { name: "pr-review", skillId: "g1", latest: 3 }, 1, "team-review", ["helper"]);
    expect(skill.agents).toEqual(["helper"]);
    const [items] = sent(send, TransactWriteCommand).map((t) => t.input.TransactItems!);
    expect(items![2]!.Update).toMatchObject({
      Key: { sk: "AGENT#helper" }, UpdateExpression: "ADD skills :name", ExpressionAttributeValues: expect.objectContaining({ ":name": new Set(["team-review"]) }),
    });
    fakeTable({ agents: [agent("scout"), agent("helper")], cancelAt: 2 });
    await expect(skillsRepo().install(ann, "r", { name: "pr-review", skillId: "g1", latest: 3 }, 1, "team-review", ["helper"]))
      .rejects.toThrow("@helper already has 20 skills, or was just deleted, so nothing was installed.");
    fakeTable();
    await expect(skillsRepo().install(ann, "r", { name: "pr-review", skillId: "g1", latest: 3 }, 1, "team-review", ["ghost"]))
      .rejects.toThrow("No such agent in this room.");
  });

  it("refuses an install under a taken or reserved name, into a full room, of a missing version, or by a member", async () => {
    const global = { name: "pr-review", skillId: "g1", latest: 3 };
    fakeTable({ cancelAt: 1 });
    await expect(skillsRepo().install(ann, "r", global, 1, "pr-review"))
      .rejects.toThrow("This room already has a skill called pr-review; install it under another name.");
    fakeTable({ cancelAt: 0 });
    await expect(skillsRepo().install(ann, "r", global, 1, "notes")).rejects.toThrow("A room has at most 50 skills.");
    fakeTable();
    await expect(skillsRepo().install(ann, "r", global, 1, "install")).rejects.toThrow("install is a reserved name");
    await expect(skillsRepo().install(ann, "r", global, 7, "notes")).rejects.toThrow("No such version.");
    fakeTable({ role: "member" });
    await expect(skillsRepo().install(ann, "r", global, 1, "notes")).rejects.toThrow("Only the room's owner and admins can change its skills.");
  });

  it("updates an installed skill by pinning another library version, and leaves the room's own skills to rollback", async () => {
    const send = fakeTable({ source: "global" });
    await skillsRepo().update(ann, "r", "pr-review", 1);
    const [pin] = sent(send, UpdateCommand);
    expect(pin!.input).toMatchObject({
      Key: { sk: "SKILL#pr-review" }, ConditionExpression: "skillId = :id", ExpressionAttributeValues: { ":v": 1, ":description": "The old way", ":id": "s1" },
    });
    await expect(skillsRepo().rollback(ann, "r", "pr-review", 1)).rejects.toThrow("updating it from the library");
    fakeTable();
    await expect(skillsRepo().update(ann, "r", "pr-review", 1)).rejects.toThrow("Only a skill installed from the library is updated");
  });
});
