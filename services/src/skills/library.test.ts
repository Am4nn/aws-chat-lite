import { afterEach, describe, expect, it, vi } from "vitest";
import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { Conflict, NotFound, ValidationError } from "../lib/errors.js";
import { checkSkillName, libraryRepo, pickVersion } from "./library.js";

const versionFiles = vi.fn(async (_skillId: string, _version: number) => [{ path: "SKILL.md", size: 10, type: "text/markdown", sha256: "x" }]);
const readFile = vi.fn(async (..._args: unknown[]): Promise<string | null> => "text");
vi.mock("./repo.js", () => ({ skillsRepo: () => ({ versionFiles, readFile }) }));

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

afterEach(() => vi.restoreAllMocks());

const row = {
  pk: "GLOBALSKILLS", sk: "SKILL#pr-review", skillId: "g1", name: "pr-review", description: "Review a PR.", requires: [], scope: "global",
  latest: 2, createdBy: "aman", createdAt: "2026-11-01T00:00:00.000Z", from: { roomId: "r", skillId: "s1" },
  versions: [{ version: 1, createdBy: "aman", createdAt: "2026-11-01T00:00:00.000Z" }, { version: 2, createdBy: "aman", createdAt: "2026-11-02T00:00:00.000Z" }],
};
const input = { name: "pr-review", description: "Review a PR, better.", requires: [], createdBy: "ann", approvedBy: "boss",
  files: [{ path: "SKILL.md", size: 12, type: "text/markdown", sha256: "y" }] };

function fakeTable(opts: { leaseTaken?: boolean; nameTaken?: boolean; transactFails?: boolean } = {}) {
  return vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => {
    if (c instanceof GetCommand) return { Item: c.input.Key?.sk === "SKILL#pr-review" ? row : undefined };
    if (c instanceof QueryCommand) return { Items: [row] };
    if (c instanceof UpdateCommand && c.input.UpdateExpression?.startsWith("SET #writing") && opts.leaseTaken) {
      throw Object.assign(new Error("taken"), { name: "ConditionalCheckFailedException" });
    }
    if (c instanceof UpdateCommand) return { Attributes: row };
    if (c instanceof TransactWriteCommand && opts.nameTaken) {
      throw Object.assign(new Error("cancelled"), {
        name: "TransactionCanceledException", CancellationReasons: c.input.TransactItems!.map((_, i) => ({ Code: i === 0 ? "ConditionalCheckFailed" : "None" })),
      });
    }
    if (c instanceof TransactWriteCommand && opts.transactFails) throw new Error("throttled");
    return {};
  }) as never);
}

const sent = (send: ReturnType<typeof fakeTable>, type: new (...a: never[]) => unknown) => send.mock.calls.map(([c]) => c).filter((c) => c instanceof type) as any[];

describe("library catalog", () => {
  it("lists the catalog with one Query, without keys or bookkeeping", async () => {
    const send = fakeTable();
    const skills = await libraryRepo().list();
    expect(sent(send, QueryCommand)[0].input.ExpressionAttributeValues[":pk"]).toBe("GLOBALSKILLS");
    expect(skills).toEqual([expect.objectContaining({ name: "pr-review", latest: 2, versions: row.versions })]);
    expect(skills[0]).not.toHaveProperty("pk");
    expect(skills[0]).not.toHaveProperty("from");
  });

  it("an unknown name is a 404", async () => {
    fakeTable();
    await expect(libraryRepo().get("nope")).rejects.toThrow(NotFound);
  });

  it("files are the asked version's, or the latest", async () => {
    fakeTable();
    await libraryRepo().files("pr-review", "1");
    expect(versionFiles).toHaveBeenLastCalledWith("g1", 1);
    await libraryRepo().files("pr-review", undefined);
    expect(versionFiles).toHaveBeenLastCalledWith("g1", 2);
    await expect(libraryRepo().files("pr-review", "3")).rejects.toThrow(ValidationError);
  });

  it("reads one file of a version; a missing one is a 404", async () => {
    fakeTable();
    expect(await libraryRepo().file("pr-review", "2", "SKILL.md")).toBe("text");
    readFile.mockResolvedValueOnce(null);
    await expect(libraryRepo().file("pr-review", undefined, "nope.md")).rejects.toThrow(NotFound);
  });

  it("finds the library skill a room skill was shared as", async () => {
    fakeTable();
    expect((await libraryRepo().sharedFrom("s1"))?.name).toBe("pr-review");
    expect(await libraryRepo().sharedFrom("other")).toBeUndefined();
  });
});

describe("library versions", () => {
  it("a new skill writes its files first, then its name, meta, v1 and catalog row in one transaction", async () => {
    const send = fakeTable();
    const writeFiles = vi.fn(async (_skillId: string, _version: number) => {});
    const skill = await libraryRepo().create({ ...input, name: "notes" }, writeFiles);
    expect(writeFiles).toHaveBeenCalledWith(skill.skillId, 1);
    expect(writeFiles.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder.at(-1)!);
    const items = sent(send, TransactWriteCommand)[0].input.TransactItems;
    expect(items.map((i: any) => i.Put.Item.pk)).toEqual(["GLOBALSKILL#notes", `SKILL#${skill.skillId}`, `SKILL#${skill.skillId}`, "GLOBALSKILLS"]);
    expect(items[0].Put.ConditionExpression).toBe("attribute_not_exists(pk)");
    expect(items[2].Put.Item).toMatchObject({ sk: "VER#000001", version: 1, files: input.files, approvedBy: "boss" });
    expect(skill).toMatchObject({ name: "notes", scope: "global", latest: 1, versions: [expect.objectContaining({ version: 1 })] });
  });

  it("a taken name asks for another", async () => {
    fakeTable({ nameTaken: true });
    await expect(libraryRepo().create(input, async () => {})).rejects.toThrow(new Conflict("A library skill is already called pr-review; choose another name."));
  });

  it("the next version holds a short lease on the catalog row, so two writers never share a version's files", async () => {
    const send = fakeTable();
    const writeFiles = vi.fn(async () => {});
    const skill = await libraryRepo().addVersion("pr-review", input, writeFiles);
    expect(writeFiles).toHaveBeenCalledWith("g1", 3);
    const [lease] = sent(send, UpdateCommand);
    expect(lease.input.ConditionExpression).toBe("attribute_exists(pk) AND (attribute_not_exists(#writing) OR #writing < :now)");
    const [ver, meta, catalog] = sent(send, TransactWriteCommand)[0].input.TransactItems;
    expect(ver.Put.Item).toMatchObject({ sk: "VER#000003", version: 3 });
    expect(meta.Update.ConditionExpression).toBe("latest = :prev");
    expect(catalog.Update.UpdateExpression).toMatch(/REMOVE #writing$/);
    expect(skill).toMatchObject({ latest: 3, description: "Review a PR, better." });
    expect(skill.versions.map((v) => v.version)).toEqual([1, 2, 3]);
  });

  it("a lease someone else holds is a conflict", async () => {
    fakeTable({ leaseTaken: true });
    await expect(libraryRepo().addVersion("pr-review", input, async () => {})).rejects.toThrow(Conflict);
  });

  it("a failed save gives the lease back", async () => {
    const send = fakeTable({ transactFails: true });
    await expect(libraryRepo().addVersion("pr-review", input, async () => {})).rejects.toThrow("throttled");
    expect(sent(send, UpdateCommand).at(-1).input.UpdateExpression).toBe("REMOVE #writing");
  });

  it("deprecating marks the skill's meta and catalog row", async () => {
    const send = fakeTable();
    await libraryRepo().deprecate("pr-review");
    const items = sent(send, TransactWriteCommand)[0].input.TransactItems;
    expect(items.map((i: any) => i.Update.Key)).toEqual([{ pk: "SKILL#g1", sk: "META" }, { pk: "GLOBALSKILLS", sk: "SKILL#pr-review" }]);
    await expect(libraryRepo().deprecate("nope")).rejects.toThrow(NotFound);
  });
});

describe("pickVersion and checkSkillName", () => {
  it("defaults to the latest and refuses versions that don't exist", () => {
    expect(pickVersion(undefined, 4)).toBe(4);
    expect(pickVersion("2", 4)).toBe(2);
    expect(pickVersion(3, 4)).toBe(3);
    for (const bad of [0, 5, "x", 1.5]) expect(() => pickVersion(bad, 4)).toThrow(ValidationError);
  });

  it("names are lowercase words joined by hyphens, at most 64 characters", () => {
    expect(checkSkillName("pr-review-2")).toBe("pr-review-2");
    for (const bad of ["PR", "a--b", "-a", "a b", "", "a".repeat(65), 7]) expect(() => checkSkillName(bad)).toThrow(ValidationError);
  });
});
