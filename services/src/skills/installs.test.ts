import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { Conflict, Forbidden, Gone, NotFound, ValidationError } from "../lib/errors.js";
import type { RoomSkill } from "./model.js";
import { installsRepo } from "./installs.js";

const repo = {
  get: vi.fn(async (_roomId: string, _name: string): Promise<RoomSkill | null> => null),
  listRoom: vi.fn(async (_roomId: string): Promise<RoomSkill[]> => []),
  setAgents: vi.fn(async (..._args: unknown[]) => {}),
};
vi.mock("./repo.js", () => ({ skillsRepo: () => repo }));
const diffVersions = vi.fn(async (..._args: unknown[]) => [{ path: "SKILL.md", change: "changed" }]);
vi.mock("./diff.js", () => ({ diffVersions: (...args: unknown[]) => diffVersions(...args) }));

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

const ann = { userId: "u1", username: "ann" };
const catalog = {
  pk: "GLOBALSKILLS", sk: "SKILL#pr-review", skillId: "g1", name: "pr-review", description: "Review a PR.", requires: ["github"],
  scope: "global", latest: 3, createdBy: "aman", createdAt: "2026-11-01T00:00:00.000Z", versions: [],
};
const installed: RoomSkill = { name: "review", skillId: "g1", source: "global", pinned: 1, latest: 3, description: "Review a PR.", requires: [], agents: [] };

function fakeTable(opts: { role?: string; deprecated?: boolean; nameTaken?: boolean } = {}) {
  return vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => {
    if (c instanceof GetCommand) {
      const sk = String(c.input.Key?.sk);
      if (sk.startsWith("MEMBER#")) return { Item: { role: opts.role ?? "admin" } };
      if (sk === "SKILL#pr-review") return { Item: { ...catalog, deprecated: opts.deprecated } };
      return {};
    }
    if (c instanceof TransactWriteCommand && opts.nameTaken) {
      throw Object.assign(new Error("cancelled"), {
        name: "TransactionCanceledException", CancellationReasons: c.input.TransactItems!.map((_, i) => ({ Code: i === 0 ? "ConditionalCheckFailed" : "None" })),
      });
    }
    return {};
  }) as never);
}

const transactions = (send: ReturnType<typeof fakeTable>) =>
  send.mock.calls.map(([c]) => c).filter((c) => c instanceof TransactWriteCommand).map((c: any) => c.input.TransactItems);

describe("install", () => {
  it("pins the chosen version under the room's name for it, logs it, then grants the ticked agents", async () => {
    const send = fakeTable();
    const skill = await installsRepo().install(ann, "r", { name: "pr-review", version: 2, asName: "review", agentIds: ["a1"] });
    const [[put, audit]] = transactions(send);
    expect(put.Put.Item).toEqual({ pk: "ROOM#r", sk: "SKILL#review", skillId: "g1", source: "global", pinned: 2 });
    expect(put.Put.ConditionExpression).toBe("attribute_not_exists(sk)");
    expect(audit.Put.Item).toMatchObject({ kind: "skill", actor: "ann", detail: "installed pr-review v2 from the library as review" });
    expect(repo.setAgents).toHaveBeenCalledWith(ann, "r", "review", ["a1"]);
    expect(skill).toEqual({ name: "review", skillId: "g1", source: "global", pinned: 2, latest: 3, description: "Review a PR.", requires: ["github"], agents: ["a1"] });
  });

  it("defaults to the latest version under its own name, and grants no agent unless ticked", async () => {
    const send = fakeTable();
    await installsRepo().install(ann, "r", { name: "pr-review" });
    expect(transactions(send)[0][1].Put.Item.detail).toBe("installed pr-review v3 from the library");
    expect(transactions(send)[0][0].Put.Item).toMatchObject({ sk: "SKILL#pr-review", pinned: 3 });
    expect(repo.setAgents).not.toHaveBeenCalled();
  });

  it("a name the room already uses asks for a local name", async () => {
    fakeTable({ nameTaken: true });
    await expect(installsRepo().install(ann, "r", { name: "pr-review" }))
      .rejects.toThrow(new Conflict("This room already has a skill called pr-review; install it under another name."));
  });

  it("refuses members, deprecated skills, a full room and bad input", async () => {
    fakeTable({ role: "member" });
    await expect(installsRepo().install(ann, "r", { name: "pr-review" })).rejects.toThrow(Forbidden);
    vi.restoreAllMocks();
    fakeTable({ deprecated: true });
    await expect(installsRepo().install(ann, "r", { name: "pr-review" })).rejects.toThrow(Gone);
    vi.restoreAllMocks();
    fakeTable();
    await expect(installsRepo().install(ann, "r", { name: "pr-review", agentIds: "a1" })).rejects.toThrow(ValidationError);
    await expect(installsRepo().install(ann, "r", { name: "pr-review", asName: "Bad Name" })).rejects.toThrow(ValidationError);
    repo.listRoom.mockResolvedValueOnce(Array(50).fill(installed));
    await expect(installsRepo().install(ann, "r", { name: "pr-review" })).rejects.toThrow("A room holds at most 50 skills.");
  });
});

describe("update", () => {
  it("re-pins an installed skill and logs it", async () => {
    const send = fakeTable();
    repo.get.mockResolvedValueOnce(installed);
    await installsRepo().update(ann, "r", "review", 3);
    const [[pin, audit]] = transactions(send);
    expect(pin.Update).toMatchObject({ Key: { pk: "ROOM#r", sk: "SKILL#review" }, ExpressionAttributeValues: { ":v": 3, ":id": "g1" } });
    expect(pin.Update.ConditionExpression).toBe("skillId = :id");
    expect(audit.Put.Item.detail).toBe("updated review from v1 to v3");
  });

  it("refuses the room's own skills, unknown names and versions", async () => {
    fakeTable();
    repo.get.mockResolvedValueOnce({ ...installed, source: "room" });
    await expect(installsRepo().update(ann, "r", "review", 2)).rejects.toThrow(ValidationError);
    await expect(installsRepo().update(ann, "r", "nope", 2)).rejects.toThrow(NotFound);
    repo.get.mockResolvedValueOnce(installed);
    await expect(installsRepo().update(ann, "r", "review", 9)).rejects.toThrow(ValidationError);
  });
});

describe("diff", () => {
  it("any member compares two versions of a room skill, from the pinned one to the latest by default", async () => {
    fakeTable({ role: "member" });
    repo.get.mockResolvedValue(installed);
    expect(await installsRepo().diff(ann, "r", "review", undefined, undefined)).toEqual([{ path: "SKILL.md", change: "changed" }]);
    expect(diffVersions).toHaveBeenLastCalledWith({ skillId: "g1", version: 1 }, { skillId: "g1", version: 3 });
    await installsRepo().diff(ann, "r", "review", "2", "1");
    expect(diffVersions).toHaveBeenLastCalledWith({ skillId: "g1", version: 2 }, { skillId: "g1", version: 1 });
  });
});
