import { describe, expect, it } from "vitest";
import { fileRows, lineDiff } from "./skillFiles";

describe("fileRows", () => {
  it("lists folders before their files, SKILL.md first, each indented by depth", () => {
    expect(fileRows(["scripts/run.py", "SKILL.md", "docs/a/b.md", "README.md", "docs/intro.md"])).toEqual([
      { kind: "file", path: "SKILL.md", name: "SKILL.md", depth: 0 },
      { kind: "folder", path: "docs", name: "docs", depth: 0 },
      { kind: "folder", path: "docs/a", name: "a", depth: 1 },
      { kind: "file", path: "docs/a/b.md", name: "b.md", depth: 2 },
      { kind: "file", path: "docs/intro.md", name: "intro.md", depth: 1 },
      { kind: "folder", path: "scripts", name: "scripts", depth: 0 },
      { kind: "file", path: "scripts/run.py", name: "run.py", depth: 1 },
      { kind: "file", path: "README.md", name: "README.md", depth: 0 },
    ]);
  });
});

describe("lineDiff", () => {
  it("keeps shared lines and marks what was taken out and put in", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "b" },
      { op: "add", text: "B" },
      { op: "same", text: "c" },
      { op: "add", text: "d" },
    ]);
  });
  it("treats a missing side as empty", () => {
    expect(lineDiff(undefined, "x")).toEqual([{ op: "add", text: "x" }]);
    expect(lineDiff("x", undefined)).toEqual([{ op: "del", text: "x" }]);
  });
  it("shows a file too long to match line by line as all out, then all in", () => {
    const big = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join("\n");
    const rows = lineDiff(big, `${big}\nmore`);
    expect(rows).toHaveLength(6001);
    expect(rows[0].op).toBe("del");
    expect(rows[6000]).toEqual({ op: "add", text: "more" });
  });
});
