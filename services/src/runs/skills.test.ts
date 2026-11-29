import { describe, expect, it } from "vitest";
import type { RoomSkill } from "../skills/model.js";
import { fixedVersions, readSkill, skillCards, skillReadDetail, skillReadSpec, usableSkills, type SkillCard } from "./skills.js";

const roomSkill = (name: string, o: Partial<RoomSkill> = {}): RoomSkill => ({
  name, skillId: `id-${name}`, source: "room", pinned: 2, latest: 3, description: `About ${name}`, requires: [], agents: ["a1"], ...o,
});
const card = (name: string, o: Partial<SkillCard> = {}): SkillCard => ({
  name, skillId: `id-${name}`, version: 2, description: `About ${name}`, requires: [], ...o,
});

/** A repo holding one version's files. */
function repo(files: Record<string, string>) {
  const reads: [string, number, string][] = [];
  return {
    reads,
    readFile: async (skillId: string, version: number, path: string) => {
      reads.push([skillId, version, path]);
      return files[path] ?? null;
    },
    versionFiles: async () => Object.keys(files).map((path) => ({ path, size: 1, type: "text/plain", sha256: "x" })),
  };
}

const rights = { privateOk: true, kinds: [] };

describe("fixed versions", () => {
  it("fixes each granted skill at the version the room pins, with that version's description, tools and privacy", () => {
    expect(fixedVersions([roomSkill("pr-review"), roomSkill("notes", { pinned: 5, private: true, requires: ["sandbox"] })])).toEqual({
      "pr-review": { skillId: "id-pr-review", version: 2, description: "About pr-review", requires: [] },
      notes: { skillId: "id-notes", version: 5, description: "About notes", requires: ["sandbox"], private: true },
    });
  });

  it("lists only skills the run fixed, as the fixed version describes them, even after the room moved on", () => {
    const fixed = { "pr-review": { skillId: "id-pr-review", version: 1, description: "The old way", requires: [], private: true } };
    const cards = skillCards([roomSkill("pr-review", { pinned: 4, description: "The new way" }), roomSkill("late"), roomSkill("notes")], fixed);
    expect(cards).toEqual([{ name: "pr-review", skillId: "id-pr-review", version: 1, description: "The old way", requires: [], private: true }]);
  });

  it("drops a name that now belongs to another skill", () => {
    const fixed = {
      "pr-review": { skillId: "old", version: 1, description: "x", requires: [] }, notes: { skillId: "id-notes", version: 2, description: "y", requires: [] },
    };
    expect(skillCards([roomSkill("pr-review"), roomSkill("notes", { private: true })], fixed).map((c) => [c.name, c.private]))
      .toEqual([["notes", undefined]]);
  });

  it("keeps private skills from calls that may not see private content", () => {
    const skills = [card("open"), card("hidden", { private: true })];
    expect(usableSkills(skills, true)).toEqual(skills);
    expect(usableSkills(skills, false).map((s) => s.name)).toEqual(["open"]);
  });
});

describe("skill_read", () => {
  it("is offered only with skills, naming them", () => {
    expect(skillReadSpec([])).toBeUndefined();
    const spec = skillReadSpec([card("pr-review"), card("notes")])!;
    expect(spec.name).toBe("skill_read");
    expect((spec.inputSchema as any).properties.name.enum).toEqual(["pr-review", "notes"]);
  });

  it("shows which skill a step uses, and the file when it isn't SKILL.md", () => {
    expect(skillReadDetail({ name: "pr-review" })).toBe("Using pr-review");
    expect(skillReadDetail({ name: "pr-review", path: "SKILL.md" })).toBe("Using pr-review");
    expect(skillReadDetail({ name: "pr-review", path: "docs/checklist.md" })).toBe("Using pr-review: docs/checklist.md");
  });

  it("reads SKILL.md at the fixed version by default, framed as the room's reviewed skill", async () => {
    const r = repo({ "SKILL.md": "Check tests first." });
    const result = await readSkill([card("pr-review")], { name: "pr-review" }, rights, r);
    expect(r.reads).toEqual([["id-pr-review", 2, "SKILL.md"]]);
    expect(result).toEqual({
      ok: true,
      output: "SKILL.md of the skill pr-review, version 2: a room skill, written or approved by this room's owners and admins.\n\nCheck tests first.",
    });
  });

  it("shows SKILL.md under the room's name for the skill, which an install can give it", async () => {
    const text = ["---", "name: pr-review", "description: Review a PR", "---", "Check tests first."].join("\n");
    const result = await readSkill([card("team-review")], { name: "team-review" }, rights, repo({ "SKILL.md": text }));
    expect(result.output).toContain(text.replace("name: pr-review", "name: team-review"));
  });

  it("reads another file of the skill by path", async () => {
    const r = repo({ "SKILL.md": "x", "docs/checklist.md": "1. Tests" });
    const result = await readSkill([card("pr-review")], { name: "pr-review", path: "docs/checklist.md" }, rights, r);
    expect(result.output).toContain("docs/checklist.md of the skill pr-review");
    expect(result.output.endsWith("1. Tests")).toBe(true);
  });

  it("names the files a skill has when the path isn't one of them", async () => {
    const result = await readSkill([card("pr-review")], { name: "pr-review", path: "nope.md" }, rights, repo({ "SKILL.md": "x", "a.md": "y" }));
    expect(result).toEqual({ ok: false, output: "pr-review has no file nope.md. Its files: SKILL.md, a.md." });
  });

  it("refuses a skill the agent wasn't granted, without reading it", async () => {
    const r = repo({ "SKILL.md": "x" });
    const result = await readSkill([card("pr-review")], { name: "secret" }, rights, r);
    expect(result).toEqual({ ok: false, output: 'You have no skill named "secret". Your skills: pr-review.' });
    expect(r.reads).toEqual([]);
  });

  it("refuses a private version where private content may not go", async () => {
    const r = repo({ "SKILL.md": "x" });
    const result = await readSkill([card("hidden", { private: true })], { name: "hidden" }, { privateOk: false, kinds: [] }, r);
    expect(result).toEqual({ ok: false, output: "hidden was drafted in a thread with private content, so it can't be read here." });
    expect(r.reads).toEqual([]);
  });

  it("says which tools the skill needs that the agent doesn't have", async () => {
    const skills = [card("deploy", { requires: ["sandbox", "github"] })];
    const result = await readSkill(skills, { name: "deploy" }, { privateOk: true, kinds: ["github"] }, repo({ "SKILL.md": "Run it." }));
    expect(result.output).toContain("It needs tools you don't have (sandbox): say so if the task needs them, rather than trying without.");
    const equipped = await readSkill(skills, { name: "deploy" }, { privateOk: true, kinds: ["sandbox", "github"] }, repo({ "SKILL.md": "Run it." }));
    expect(equipped.output).not.toContain("needs tools");
  });

  it("cuts a very long file like any tool's output", async () => {
    const result = await readSkill([card("big")], { name: "big" }, rights, repo({ "SKILL.md": "y".repeat(30_000) }));
    expect(result.output.endsWith("…(cut)")).toBe(true);
  });
});
