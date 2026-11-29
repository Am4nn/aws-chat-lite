import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { Conflict, Forbidden, NotFound, ValidationError } from "../lib/errors.js";
import { objects } from "../lib/s3.js";
import { skillFile, type RoomSkill } from "./model.js";
import { publishRepo } from "./publish.js";

const SKILL_MD = "---\nname: pr-review\ndescription: Review a PR.\n---\nRead the diff.";
const own: RoomSkill = { name: "pr-review", skillId: "s1", source: "room", pinned: 2, latest: 2, description: "Review a PR.", requires: ["github"], agents: [] };
const repo = {
  get: vi.fn(async (_roomId: string, _name: string): Promise<RoomSkill | null> => own),
  readFile: vi.fn(async () => SKILL_MD),
  version: vi.fn(async (..._args: unknown[]): Promise<Record<string, unknown> | null> => ({ files })),
};
vi.mock("./repo.js", async (real) => ({ ...await real<object>(), skillsRepo: () => repo }));
const library = {
  sharedFrom: vi.fn(async (_skillId: string): Promise<any> => undefined),
  create: vi.fn(async (input: any, writeFiles: any, _also: any) => { await writeFiles("g-new", 1); return { name: input.name, latest: 1 }; }),
  addVersion: vi.fn(async (name: string, _input: any, writeFiles: any, _also: any) => { await writeFiles("g1", 4); return { name, latest: 4 }; }),
};
vi.mock("./library.js", async (original) => ({ ...await original<object>(), libraryRepo: () => library }));
const diffVersions = vi.fn(async (..._args: unknown[]) => []);
vi.mock("./diff.js", () => ({ diffVersions: (...args: unknown[]) => diffVersions(...args) }));

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1", FILES_BUCKET: "files" });

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

const ann = { userId: "u1", username: "ann" };
const boss = { userId: "u9", username: "boss" };
const files = [{ path: "SKILL.md", size: 10, type: "text/markdown", sha256: "x" }, { path: "docs/a b.md", size: 5, type: "text/markdown", sha256: "y" }];
const request = {
  pk: "PUBLISHREQ", sk: "2026-11-29T00:00:00.000Z#q1", requestId: "q1", roomId: "r", skillId: "s1", name: "pr-review", description: "Review a PR.",
  requires: ["github"], version: 2, by: "ann", createdAt: "2026-11-29T00:00:00.000Z", files, status: "pending",
};

function fakeTable(opts: { role?: string; decided?: boolean } = {}) {
  vi.spyOn(objects(), "send").mockResolvedValue({} as never);
  return vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => {
    if (c instanceof GetCommand) {
      const sk = String(c.input.Key?.sk);
      if (sk.startsWith("MEMBER#")) return { Item: { role: opts.role ?? "owner" } };
      return {};
    }
    if (c instanceof QueryCommand) return { Items: [{ ...request, status: opts.decided ? "approved" : "pending" }] };
    return {};
  }) as never);
}

const transactions = (send: ReturnType<typeof fakeTable>) =>
  send.mock.calls.map(([c]) => c).filter((c) => c instanceof TransactWriteCommand).map((c: any) => c.input.TransactItems);

describe("publish requests", () => {
  it("shares the version the room uses, not a newer one it rolled back from", async () => {
    const send = fakeTable();
    repo.get.mockResolvedValueOnce({ ...own, pinned: 1, latest: 3 });
    await publishRepo().request(ann, "r", "pr-review");
    expect(repo.version).toHaveBeenCalledWith("s1", 1);
    const [[put, audit]] = transactions(send);
    expect(put.Put.Item).toMatchObject({ version: 1 });
    expect(audit.Put.Item.detail).toBe("asked to share pr-review v1 to the library");
  });

  it("an owner asks to share the room skill's latest version; the request keeps its files, logged in the room", async () => {
    const send = fakeTable();
    const requestId = await publishRepo().request(ann, "r", "pr-review");
    const [[put, audit]] = transactions(send);
    expect(put.Put.Item).toMatchObject({ pk: "PUBLISHREQ", requestId, roomId: "r", skillId: "s1", name: "pr-review", version: 2, by: "ann", files, status: "pending" });
    expect(put.Put.Item.sk).toBe(`${put.Put.Item.createdAt}#${requestId}`);
    expect(audit.Put.Item).toMatchObject({ pk: "ROOM#r", kind: "skill", detail: "asked to share pr-review v2 to the library" });
  });

  it("refuses members, installed library skills, and versions drafted from private content", async () => {
    fakeTable({ role: "member" });
    await expect(publishRepo().request(ann, "r", "pr-review")).rejects.toThrow(Forbidden);
    vi.restoreAllMocks();
    fakeTable();
    repo.get.mockResolvedValueOnce({ ...own, source: "global" });
    await expect(publishRepo().request(ann, "r", "pr-review")).rejects.toThrow(ValidationError);
    repo.get.mockResolvedValueOnce(null);
    await expect(publishRepo().request(ann, "r", "nope")).rejects.toThrow(NotFound);
    repo.version.mockResolvedValueOnce({ files, private: true });
    await expect(publishRepo().request(ann, "r", "pr-review")).rejects.toThrow("This version was drafted from private content, so it can't be shared to the library.");
  });

  it("the queue lists pending requests, with the library version a repeat share would update", async () => {
    fakeTable();
    library.sharedFrom.mockResolvedValueOnce({ name: "pr-review", latest: 3 });
    const [listed] = await publishRepo().list();
    expect(listed).toEqual({
      requestId: "q1", roomId: "r", skillId: "s1", name: "pr-review", description: "Review a PR.", version: 2, by: "ann",
      createdAt: request.createdAt, files, globalName: "pr-review", globalLatest: 3,
    });
    vi.restoreAllMocks();
    fakeTable({ decided: true });
    expect(await publishRepo().list()).toEqual([]);
  });

  it("diffs against the library skill it would update, or against nothing", async () => {
    fakeTable();
    await publishRepo().diff("q1");
    expect(diffVersions).toHaveBeenLastCalledWith(null, { skillId: "s1", version: 2 });
    library.sharedFrom.mockResolvedValueOnce({ skillId: "g1", latest: 3 });
    await publishRepo().diff("q1");
    expect(diffVersions).toHaveBeenLastCalledWith({ skillId: "g1", version: 3 }, { skillId: "s1", version: 2 });
    await expect(publishRepo().diff("nope")).rejects.toThrow(NotFound);
  });
});

describe("admin decisions", () => {
  it("approving a first share copies the version into a new library skill, under a new name if asked", async () => {
    const send = fakeTable();
    const copy = vi.spyOn(objects(), "send").mockResolvedValue({} as never);
    const skill = await publishRepo().approve(boss, "q1", "pr-check");
    expect(skill).toEqual({ name: "pr-check", latest: 1 });
    const [input, , also] = library.create.mock.calls[0]!;
    const renamed = SKILL_MD.replace("name: pr-review", "name: pr-check");
    expect(input).toMatchObject({
      name: "pr-check", createdBy: "ann", approvedBy: "boss", from: { roomId: "r", skillId: "s1" }, files: [skillFile("SKILL.md", renamed), files[1]],
    });
    const [put, copied] = copy.mock.calls.map(([c]: any) => c);
    expect(put).toBeInstanceOf(PutObjectCommand);
    expect(put.input).toMatchObject({ Key: "skills/g-new/v1/SKILL.md", ContentType: "text/markdown" });
    expect(Buffer.from(put.input.Body).toString()).toBe(renamed);
    expect(copied).toBeInstanceOf(CopyObjectCommand);
    expect(copied.input).toMatchObject({ CopySource: "files/skills/s1/v2/docs/a%20b.md", Key: "skills/g-new/v1/docs/a b.md" });
    expect(also[0].Update).toMatchObject({ ConditionExpression: "#status = :pending", ExpressionAttributeValues: expect.objectContaining({ ":status": "approved" }) });
    expect(also[1].Put.Item).toMatchObject({ pk: "ROOM#r", actor: "boss", detail: "approved sharing pr-review v2 to the library as pr-check" });
    expect(transactions(send)).toEqual([]);
  });

  it("approving a repeat share adds the next version of the skill it was shared as", async () => {
    fakeTable();
    library.sharedFrom.mockResolvedValueOnce({ name: "reviewer", skillId: "g1", latest: 3 });
    expect(await publishRepo().approve(boss, "q1")).toEqual({ name: "reviewer", latest: 4 });
    expect(library.addVersion.mock.calls[0]![0]).toBe("reviewer");
    expect(library.addVersion.mock.calls[0]![1].files[0]).toEqual(skillFile("SKILL.md", SKILL_MD.replace("name: pr-review", "name: reviewer")));
  });

  it("copies every file as it is when the library name is the room's", async () => {
    fakeTable();
    const copy = vi.spyOn(objects(), "send").mockResolvedValue({} as never);
    await publishRepo().approve(boss, "q1");
    expect(copy.mock.calls.every(([c]) => c instanceof CopyObjectCommand)).toBe(true);
    expect(library.create.mock.calls[0]![0].files).toEqual(files);
    expect(repo.readFile).not.toHaveBeenCalled();
  });

  it("a decided request can't be decided again", async () => {
    fakeTable({ decided: true });
    await expect(publishRepo().approve(boss, "q1")).rejects.toThrow(new Conflict("That request was already decided."));
    await expect(publishRepo().reject(boss, "q1", "No.")).rejects.toThrow(Conflict);
  });

  it("rejecting needs a reason, which the room's log shows", async () => {
    const send = fakeTable();
    await expect(publishRepo().reject(boss, "q1", " ")).rejects.toThrow(ValidationError);
    await publishRepo().reject(boss, "q1", "Too specific to your team.");
    const [[decide, audit]] = transactions(send);
    expect(decide.Update.ExpressionAttributeValues).toMatchObject({ ":status": "rejected", ":reason": "Too specific to your team.", ":by": "boss" });
    expect(audit.Put.Item.detail).toBe("declined sharing pr-review v2 to the library: Too specific to your team.");
  });
});
