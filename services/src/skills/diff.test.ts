import { describe, expect, it, vi } from "vitest";
import type { SkillFile } from "./model.js";
import { diffVersions } from "./diff.js";

const file = (path: string, sha256: string, size = 10, type = "text/markdown"): SkillFile => ({ path, size, type, sha256 });
const versions: Record<string, SkillFile[]> = {
  "a:1": [file("SKILL.md", "1"), file("old.md", "o"), file("logo.png", "p", 10, "image/png"), file("same.md", "s")],
  "b:2": [file("SKILL.md", "2"), file("new.md", "n"), file("logo.png", "q", 10, "image/png"), file("same.md", "s"), file("big.md", "b", 2_000_000)],
};
const texts: Record<string, string> = { "a:1:SKILL.md": "old text", "b:2:SKILL.md": "new text", "a:1:old.md": "gone", "b:2:new.md": "hello" };
vi.mock("./repo.js", () => ({
  skillsRepo: () => ({
    versionFiles: async (skillId: string, version: number) => versions[`${skillId}:${version}`] ?? [],
    readFile: async (skillId: string, version: number, path: string) => texts[`${skillId}:${version}:${path}`] ?? null,
  }),
}));

describe("diffVersions", () => {
  it("lists added, removed and changed files by path, with the text of small text files", async () => {
    expect(await diffVersions({ skillId: "a", version: 1 }, { skillId: "b", version: 2 })).toEqual([
      { path: "big.md", change: "added" },
      { path: "logo.png", change: "changed" },
      { path: "new.md", change: "added", after: "hello" },
      { path: "old.md", change: "removed", before: "gone" },
      { path: "SKILL.md", change: "changed", before: "old text", after: "new text" },
    ]);
  });

  it("with nothing before, every file is added", async () => {
    const files = await diffVersions(null, { skillId: "a", version: 1 });
    expect(files.map((f) => f.change)).toEqual(["added", "added", "added", "added"]);
  });
});
