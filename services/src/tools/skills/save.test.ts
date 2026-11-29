import { beforeEach, describe, expect, it, vi } from "vitest";
import { Conflict, ValidationError } from "../../lib/errors.js";
import type { RoomSkill } from "../../skills/model.js";
import type { ToolEnv } from "../types.js";
import { SKILL_SAVE } from "./save.js";

const fake = vi.hoisted(() => ({
  skills: [] as RoomSkill[], get: vi.fn(), createRoomSkill: vi.fn(), saveVersion: vi.fn(),
  saveAgentDraft: vi.fn(), agentDraftTexts: vi.fn(), dropAgentDraft: vi.fn(),
}));
vi.mock("../../skills/repo.js", () => ({
  skillsRepo: () => ({ get: fake.get, createRoomSkill: fake.createRoomSkill, saveVersion: fake.saveVersion }),
}));
vi.mock("../../skills/agent-drafts.js", () => ({
  saveAgentDraft: fake.saveAgentDraft, agentDraftTexts: fake.agentDraftTexts, dropAgentDraft: fake.dropAgentDraft,
}));
// The folder rules themselves are the skills model's: here a tree is valid with a SKILL.md naming the skill.
vi.mock("../../skills/model.js", async (actual) => ({
  ...await actual<object>(),
  validateTree: (files: { path: string; bytes: Uint8Array }[]) => {
    if (files.some((f) => f.path.includes(".."))) throw new ValidationError("Use a relative path.");
    if (!files.some((f) => f.path === "SKILL.md")) throw new ValidationError("A skill needs a SKILL.md at its root.");
    return Object.fromEntries(files.map((f) => [f.path, Buffer.from(f.bytes).toString()]));
  },
  parseSkillMd: (text: string) => ({ name: /name: (\S+)/.exec(text)![1], description: "Reviews PRs.", requires: [], body: "" }),
  skillFile: (path: string, text: string) => ({ path, size: text.length, type: "text/markdown", sha256: "h" }),
}));

const skillMd = (name: string) => `---\nname: ${name}\ndescription: Reviews PRs.\n---\nRead the diff.`;
const files = { "SKILL.md": skillMd("pr-review"), "checklist.md": "- tests" };
const manifest = [
  { path: "SKILL.md", size: files["SKILL.md"].length, type: "text/markdown", sha256: "h" },
  { path: "checklist.md", size: 7, type: "text/markdown", sha256: "h" },
];
const skill = (over: Partial<RoomSkill> = {}): RoomSkill => ({
  name: "pr-review", skillId: "k1", source: "room", pinned: 2, latest: 2, description: "Reviews PRs.", requires: [], agents: ["S"], ...over,
});
const env = {
  room: { roomId: "R", threadId: "T", threadNumber: 7, runId: "run7", agentId: "S", agentName: "scout", tainted: false, postCap: 10 },
} as ToolEnv;
const bea = { userId: "u-bea", username: "bea" };
const approved = { ...env, approver: bea };

beforeEach(() => {
  vi.clearAllMocks();
  fake.get.mockImplementation(async (_roomId: string, name: string) => (name === "pr-review" ? skill() : null));
  fake.saveAgentDraft.mockResolvedValue("d1");
  fake.agentDraftTexts.mockResolvedValue(files);
  fake.saveVersion.mockResolvedValue({ version: 3 });
  fake.createRoomSkill.mockImplementation(async () => skill({ name: "notes" }));
});

it("is a skills write that only owners and admins approve", () => {
  expect([SKILL_SAVE.spec.name, SKILL_SAVE.kind, SKILL_SAVE.write, SKILL_SAVE.managersApprove]).toEqual(["skill_save", "skills", true, true]);
});

describe("before anyone is asked", () => {
  it("lets a new skill or a new version of one of the agent's own skills through", async () => {
    expect(await SKILL_SAVE.check!({ name: "pr-review", files }, env)).toBeNull();
    expect(await SKILL_SAVE.check!({ name: "notes", files: { "SKILL.md": skillMd("notes") } }, env)).toBeNull();
  });

  it("refuses a folder the skill rules refuse, in their words", async () => {
    expect(await SKILL_SAVE.check!({ name: "pr-review", files: { "notes.md": "x" } }, env)).toBe("A skill needs a SKILL.md at its root.");
    expect(await SKILL_SAVE.check!({ name: "pr-review", files: { ...files, "../x": "y" } }, env)).toBe("Use a relative path.");
  });

  it.each([[undefined], [["SKILL.md"]], [{ "SKILL.md": 4 }]])("refuses files given as %j", async (bad) => {
    expect(await SKILL_SAVE.check!({ name: "pr-review", files: bad }, env)).toBe("files maps each file's path in the skill to its text, SKILL.md included.");
  });

  it("refuses a SKILL.md that names another skill", async () => {
    expect(await SKILL_SAVE.check!({ name: "pr-review", files: { "SKILL.md": skillMd("notes") } }, env))
      .toBe("SKILL.md names the skill notes, not pr-review: they must match.");
  });

  it("refuses a new version of a skill the agent wasn't given, or one installed from the library", async () => {
    fake.get.mockResolvedValue(skill({ agents: ["A1"] }));
    expect(await SKILL_SAVE.check!({ name: "pr-review", files }, env))
      .toBe("pr-review is a skill here that you weren't given, so you can't change it. Pick another name for a new skill.");
    fake.get.mockResolvedValue(skill({ source: "global" }));
    expect(await SKILL_SAVE.check!({ name: "pr-review", files }, env)).toBe("pr-review comes from the skill library, so it changes only there.");
  });
});

describe("the approval card", () => {
  it("shows every file of a draft stored apart from the room's skills, and the version it builds on", async () => {
    const pinned = await SKILL_SAVE.pinned!({ name: "pr-review", files, change: "Adds a checklist." }, env);
    expect(fake.saveAgentDraft).toHaveBeenCalledWith(
      { roomId: "R", name: "pr-review", description: "Reviews PRs.", by: "@scout", private: false }, files, manifest,
    );
    expect(pinned).toEqual({ name: "pr-review", change: "Adds a checklist.", draftId: "d1", files: manifest, base: 2 });
    expect(SKILL_SAVE.ask!(pinned, env)).toBe("Save a new version of the skill pr-review?");
  });

  it("asks to add a new skill, and marks one from a thread holding private content", async () => {
    const pinned = await SKILL_SAVE.pinned!({ name: "notes", files: { "SKILL.md": skillMd("notes") } }, { ...env, room: { ...env.room, tainted: true } });
    expect(fake.saveAgentDraft.mock.calls[0][0]).toMatchObject({ private: true });
    expect(pinned).toMatchObject({ name: "notes", draftId: "d1", private: true });
    expect(pinned).not.toHaveProperty("base");
    expect(SKILL_SAVE.ask!(pinned, env)).toBe("Add the skill notes to the room?");
  });
});

describe("once approved", () => {
  const pinned = { name: "pr-review", draftId: "d1", files: manifest, base: 2 };

  it("saves the draft as a new version by the agent, approved by the member, and drops the draft", async () => {
    expect(await SKILL_SAVE.check!(pinned, approved)).toBeNull();
    expect(await SKILL_SAVE.run(pinned, approved)).toEqual({ ok: true, output: "Saved pr-review v3." });
    expect(fake.agentDraftTexts).toHaveBeenCalledWith("d1", manifest);
    expect(fake.saveVersion).toHaveBeenCalledWith(bea, "R", "pr-review", files, { createdBy: "@scout", approvedBy: "bea" });
    expect(fake.dropAgentDraft).toHaveBeenCalledWith("d1");
  });

  it("adds a new skill, private when its draft was, granted to no agent until an owner or admin chooses", async () => {
    const draft = { name: "notes", draftId: "d1", files: manifest, private: true };
    expect(await SKILL_SAVE.run(draft, approved)).toEqual({
      ok: true, output: "Added the skill notes. Only the agents an owner or admin gives it to can use it.",
    });
    expect(fake.createRoomSkill).toHaveBeenCalledWith(bea, "R", files, { createdBy: "@scout", approvedBy: "bea", private: true });
  });

  it("refuses a draft whose skill changed while the card waited, rather than undo the newer version", async () => {
    fake.get.mockResolvedValue(skill({ latest: 3 }));
    expect(await SKILL_SAVE.check!(pinned, approved)).toBe("pr-review changed while this waited for approval. Read it again and save your changes on top.");
    fake.get.mockResolvedValue(null);
    expect(await SKILL_SAVE.check!(pinned, approved)).toBe("pr-review changed while this waited for approval. Read it again and save your changes on top.");
  });

  it("tells the model when the draft expired or the name was taken meanwhile", async () => {
    fake.agentDraftTexts.mockResolvedValue(null);
    expect(await SKILL_SAVE.run(pinned, approved)).toEqual({ ok: false, output: "That draft expired; save the skill again." });
    fake.agentDraftTexts.mockResolvedValue(files);
    fake.createRoomSkill.mockRejectedValue(new Conflict("notes is already a skill in this room."));
    expect(await SKILL_SAVE.run({ name: "notes", draftId: "d1", files: manifest }, approved))
      .toEqual({ ok: false, output: "notes is already a skill in this room." });
    expect(fake.dropAgentDraft).not.toHaveBeenCalled();
  });
});
