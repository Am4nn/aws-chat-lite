import { afterEach, describe, expect, it, vi } from "vitest";
import { DeleteCommand, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { draftsRepo } from "./drafts.js";

const s3 = vi.hoisted(() => ({ objects: {} as Record<string, string>, puts: [] as string[], reads: [] as string[] }));
const skills = vi.hoisted(() => ({ create: vi.fn(async (_u: unknown, _r: string, files: Record<string, string>) => ({ name: Object.keys(files)[0] })) }));
const room = vi.hoisted(() => ({ requireManager: vi.fn(async () => {}), audit: vi.fn(async (..._args: unknown[]) => ({})) }));
const github = vi.hoisted(() => ({ fetchFolder: vi.fn(async (..._args: unknown[]) => [{ path: "SKILL.md", bytes: new Uint8Array() }]) }));
vi.mock("./storage.js", async (real) => ({
  ...await real<typeof import("./storage.js")>(),
  findBytes: async (key: string) => (s3.reads.push(key), key in s3.objects ? new TextEncoder().encode(s3.objects[key]) : null),
  findText: async (key: string) => s3.objects[key] ?? null,
  putFiles: async (keyOf: (path: string) => string, files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) s3.objects[keyOf(path)] = text;
    s3.puts.push(...Object.keys(files).map(keyOf));
  },
}));
vi.mock("./zip.js", () => ({
  unzipSkill: (bytes: Uint8Array) => Object.entries(JSON.parse(Buffer.from(bytes).toString()) as Record<string, string>)
    .map(([path, text]) => ({ path, bytes: new TextEncoder().encode(text) })),
}));
vi.mock("./repo.js", () => ({
  requireManager: room.requireManager, skillsRepo: () => ({ createRoomSkill: skills.create }),
  noteSkill: (roomId: string, _user: unknown, detail: string) => room.audit(roomId, { detail }),
}));
vi.mock("./github-import.js", () => github);

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

afterEach(() => {
  vi.restoreAllMocks();
  s3.objects = {};
  s3.puts.length = 0;
  s3.reads.length = 0;
});

const ann = { userId: "u1", username: "ann" };
const UPLOAD = "0b4e6a52-6a8b-4c55-9d8e-8c1f2a3b4c5d";
const SKILL = "---\nname: pr-review\ndescription: Review a PR\n---\nRead the diff.";
const day = 86_400;

/** The table holds `draft` under any draft id; the send spy records every call. */
function fakeTable(draft?: Record<string, unknown>) {
  return vi.spyOn(docClient(), "send").mockImplementation((async (c: unknown) => {
    if (c instanceof GetCommand) return { Item: draft };
    if (c instanceof DeleteCommand) return { Attributes: draft };
    return {};
  }) as never);
}

const liveDraft = (o: Record<string, unknown> = {}) => ({
  pk: "SKILLDRAFT#d1", sk: "META", roomId: "r", name: "pr-review", description: "Review a PR", by: "bea", source: "zip",
  files: [{ path: "SKILL.md" }, { path: "a.md" }], ttl: Math.floor(Date.now() / 1000) + day, ...o,
});

describe("skill drafts", () => {
  it("unpacks the caller's own upload into a 30-day draft and describes it", async () => {
    s3.objects[`staging/skills/r/u1/${UPLOAD}.zip`] = JSON.stringify({ "SKILL.md": SKILL, "docs/a.md": "a" });
    const send = fakeTable();
    const draft = await draftsRepo().fromUpload(ann, "r", UPLOAD);
    expect(draft).toMatchObject({ name: "pr-review", description: "Review a PR", files: [{ path: "SKILL.md" }, { path: "docs/a.md", size: 1 }] });
    expect(s3.puts).toEqual([`skill-drafts/${draft.draftId}/SKILL.md`, `skill-drafts/${draft.draftId}/docs/a.md`]);
    const put = send.mock.calls.map(([c]) => c).find((c) => c instanceof PutCommand) as PutCommand;
    expect(put.input.Item).toMatchObject({ pk: `SKILLDRAFT#${draft.draftId}`, roomId: "r", by: "ann", source: "zip" });
    expect(put.input.Item!.ttl).toBeGreaterThan(Date.now() / 1000 + 29 * day);
  });

  it("imports a GitHub folder as a draft, fetching nothing for someone who may not manage the room's skills", async () => {
    github.fetchFolder.mockResolvedValueOnce([{ path: "SKILL.md", bytes: new TextEncoder().encode(SKILL) }]);
    const send = fakeTable();
    const draft = await draftsRepo().fromGitHub(ann, "r", "https://github.com/acme/skills/tree/main/pr-review");
    expect(draft).toMatchObject({ name: "pr-review", files: [{ path: "SKILL.md" }] });
    expect(github.fetchFolder).toHaveBeenCalledWith("https://github.com/acme/skills/tree/main/pr-review");
    const put = send.mock.calls.map(([c]) => c).find((c) => c instanceof PutCommand) as PutCommand;
    expect(put.input.Item).toMatchObject({ roomId: "r", by: "ann", source: "github" });

    github.fetchFolder.mockClear();
    room.requireManager.mockRejectedValueOnce(new Error("Only the room's owner and admins can change its skills."));
    await expect(draftsRepo().fromGitHub(ann, "r", "https://github.com/acme/skills/tree/main/pr-review")).rejects.toThrow("Only the room's owner");
    expect(github.fetchFolder).not.toHaveBeenCalled();
  });

  it("logs where an approved draft came from", async () => {
    s3.objects["skill-drafts/d1/SKILL.md"] = SKILL;
    s3.objects["skill-drafts/d1/a.md"] = "a";
    fakeTable(liveDraft({ source: "github" }));
    await draftsRepo().approve(ann, "r", "d1");
    expect(room.audit).toHaveBeenLastCalledWith("r", expect.objectContaining({ detail: "approved the SKILL.md draft from GitHub" }));
  });

  it("refuses an upload id that isn't one, an upload that isn't there, and a folder that breaks the rules", async () => {
    fakeTable();
    await expect(draftsRepo().fromUpload(ann, "r", "../../x")).rejects.toThrow("That upload isn't there; try again.");
    await expect(draftsRepo().fromUpload(ann, "r", UPLOAD)).rejects.toThrow("That upload isn't there; try again.");
    s3.objects[`staging/skills/r/u1/${UPLOAD}.zip`] = JSON.stringify({ "README.md": "no skill here" });
    await expect(draftsRepo().fromUpload(ann, "r", UPLOAD)).rejects.toThrow("A skill needs a SKILL.md at its root.");
  });

  it("approves a draft as a new skill by its author, under another name when asked, and then forgets it", async () => {
    s3.objects["skill-drafts/d1/SKILL.md"] = SKILL;
    s3.objects["skill-drafts/d1/a.md"] = "a";
    const send = fakeTable(liveDraft());
    await draftsRepo().approve(ann, "r", "d1", "our-review");
    const [, roomId, files, by] = skills.create.mock.calls[0]! as unknown as [unknown, string, Record<string, string>, unknown];
    expect(roomId).toBe("r");
    expect(files["SKILL.md"]).toContain("name: our-review");
    expect(files["a.md"]).toBe("a");
    expect(by).toEqual({ createdBy: "bea", approvedBy: "ann" });
    expect(send.mock.calls.some(([c]) => c instanceof DeleteCommand)).toBe(true);
  });

  it("treats a draft of another room, or past its expiry, as gone", async () => {
    fakeTable(liveDraft({ roomId: "other" }));
    await expect(draftsRepo().readFile(ann, "r", "d1", "SKILL.md")).rejects.toThrow("That draft is gone; upload the skill again.");
    fakeTable(liveDraft({ ttl: Math.floor(Date.now() / 1000) - 1 }));
    await expect(draftsRepo().approve(ann, "r", "d1")).rejects.toThrow("That draft is gone; upload the skill again.");
  });

  it("shows an agent's draft for its approval card, but leaves deciding it to that card", async () => {
    s3.objects["skill-drafts/d1/a.md"] = "a";
    fakeTable(liveDraft({ source: "agent", by: "@scout" }));
    expect(await draftsRepo().readFile(ann, "r", "d1", "a.md")).toBe("a");
    const onTheCard = "An agent's draft is approved or denied on its thread's card.";
    await expect(draftsRepo().approve(ann, "r", "d1")).rejects.toThrow(onTheCard);
    await expect(draftsRepo().discard(ann, "r", "d1")).rejects.toThrow(onTheCard);
    expect(skills.create).not.toHaveBeenCalled();
  });

  it("reads only the draft's own files", async () => {
    s3.objects["skill-drafts/d1/a.md"] = "a";
    fakeTable(liveDraft());
    expect(await draftsRepo().readFile(ann, "r", "d1", "a.md")).toBe("a");
    await expect(draftsRepo().readFile(ann, "r", "d1", "../d2/SKILL.md")).rejects.toThrow("No such file.");
  });
});
