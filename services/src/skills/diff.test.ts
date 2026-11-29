import { describe, expect, it, vi } from "vitest";
import type { SkillFile } from "./model.js";
import { diffVersions } from "./diff.js";

const file = (path: string, sha256: string, size = 10): SkillFile => ({ path, size, type: "text/markdown", sha256 });
const versions: Record<string, SkillFile[]> = {
  "a:1": [file("SKILL.md", "1"), file("old.md", "o"), file("same.md", "s")],
  "b:2": [file("SKILL.md", "2"), file("new.md", "n"), file("same.md", "s"), file("big.md", "b", 200_000)],
  "c:1": Array.from({ length: 12 }, (_, i) => file(`part-${String(i).padStart(2, "0")}.md`, `${i}`, 90_000)),
};
const texts: Record<string, string> = {
  "skills/a/v1/SKILL.md": "old text", "skills/b/v2/SKILL.md": "new text", "skills/a/v1/old.md": "gone", "skills/b/v2/new.md": "hello",
};
vi.mock("./repo.js", () => ({
  skillsRepo: () => ({ versionFiles: async (skillId: string, version: number) => versions[`${skillId}:${version}`] ?? [] }),
}));
vi.mock("./storage.js", () => ({ findText: async (key: string) => texts[key] ?? "part" }));

describe("diffVersions", () => {
  it("lists added, removed and changed files by path, with their text, and marks a file too big to send as omitted", async () => {
    expect(await diffVersions({ skillId: "a", version: 1 }, { skillId: "b", version: 2 })).toEqual([
      { path: "big.md", change: "added", omitted: true },
      { path: "new.md", change: "added", after: "hello" },
      { path: "old.md", change: "removed", before: "gone" },
      { path: "SKILL.md", change: "changed", before: "old text", after: "new text" },
    ]);
  });

  it("with nothing before, every file is added; past the response's budget the rest are omitted, to load one by one", async () => {
    const files = await diffVersions(null, { skillId: "c", version: 1 });
    expect(files.map((f) => f.change)).toEqual(Array(12).fill("added"));
    expect(files.filter((f) => f.after).length).toBe(11);
    expect(files.at(-1)).toEqual({ path: "part-11.md", change: "added", omitted: true });
  });
});
