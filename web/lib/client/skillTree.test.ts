import { describe, expect, it } from "vitest";
import { addFile, addFolder, checkPath, removePath, renamePath, sameTree, treeRows, type Tree } from "./skillTree";

const tree = (files: Record<string, string>, folders: string[] = []): Tree => ({ files, folders });

describe("treeRows", () => {
  it("lists SKILL.md first, then folders, then files, each folder's contents under it one level deeper", () => {
    const rows = treeRows(["scripts/run.py", "README.md", "SKILL.md", "docs/b.md", "docs/a.md", "docs/img/x.png"]);
    expect(rows.map((r) => [r.path, r.depth, r.folder])).toEqual([
      ["SKILL.md", 0, false],
      ["docs", 0, true],
      ["docs/img", 1, true],
      ["docs/img/x.png", 2, false],
      ["docs/a.md", 1, false],
      ["docs/b.md", 1, false],
      ["scripts", 0, true],
      ["scripts/run.py", 1, false],
      ["README.md", 0, false],
    ]);
    expect(rows[3].name).toBe("x.png");
  });

  it("shows an empty folder made in the editor", () => {
    expect(treeRows(["SKILL.md"], ["assets"]).map((r) => r.path)).toEqual(["SKILL.md", "assets"]);
  });
});

describe("checkPath", () => {
  const t = tree({ "SKILL.md": "", "docs/a.md": "" }, ["empty"]);
  it("takes a new relative path", () => expect(checkPath("docs/b.md", t)).toBeNull());
  it.each([
    ["", "Give it a name."],
    ["  ", "Give it a name."],
    ["/etc/x", "Use a path inside the skill, like docs/notes.md."],
    ["docs/../x", "Use a path inside the skill, like docs/notes.md."],
    ["docs//x", "Use a path inside the skill, like docs/notes.md."],
    ["docs\\x", "Use a path inside the skill, like docs/notes.md."],
    ["docs/", "Use a path inside the skill, like docs/notes.md."],
    ["docs/a.md", "That name is taken."],
    ["docs", "That name is taken."],
    ["empty", "That name is taken."],
    ["SKILL.md/x", "SKILL.md is a file, not a folder."],
  ])("refuses %j", (path, why) => expect(checkPath(path, t)).toBe(why));
  it("lets a rename keep its own name", () => expect(checkPath("docs/a.md", t, "docs/a.md")).toBeNull());
});

describe("tree changes", () => {
  it("adds an empty file and a folder", () => {
    expect(addFile(tree({ "SKILL.md": "x" }), "notes.md").files).toEqual({ "SKILL.md": "x", "notes.md": "" });
    expect(addFolder(tree({ "SKILL.md": "x" }), "docs").folders).toEqual(["docs"]);
  });

  it("drops an empty folder once a file lands in it", () => {
    expect(addFile(tree({}, ["docs"]), "docs/a.md").folders).toEqual([]);
  });

  it("renames a file, keeping its text", () => {
    expect(renamePath(tree({ "a.md": "hi" }), "a.md", "b.md").files).toEqual({ "b.md": "hi" });
  });

  it("renames a folder with everything in it", () => {
    const next = renamePath(tree({ "SKILL.md": "", "docs/a.md": "A", "docs/x/b.md": "B" }, ["docs/empty"]), "docs", "guide");
    expect(next.files).toEqual({ "SKILL.md": "", "guide/a.md": "A", "guide/x/b.md": "B" });
    expect(next.folders).toEqual(["guide/empty"]);
  });

  it("removes a file, or a folder with everything in it", () => {
    const t = tree({ "SKILL.md": "", "docs/a.md": "", "docs-old.md": "" }, ["docs/empty"]);
    expect(Object.keys(removePath(t, "docs/a.md").files)).toEqual(["SKILL.md", "docs-old.md"]);
    const gone = removePath(t, "docs");
    expect(Object.keys(gone.files)).toEqual(["SKILL.md", "docs-old.md"]);
    expect(gone.folders).toEqual([]);
  });
});

describe("sameTree", () => {
  it("compares files and folders, whatever order they were made in", () => {
    expect(sameTree(tree({ a: "1", b: "2" }, ["x", "y"]), tree({ b: "2", a: "1" }, ["y", "x"]))).toBe(true);
    expect(sameTree(tree({ a: "1" }), tree({ a: "2" }))).toBe(false);
    expect(sameTree(tree({ a: "1" }), tree({ a: "1", b: "" }))).toBe(false);
    expect(sameTree(tree({ a: "1" }), tree({ a: "1" }, ["x"]))).toBe(false);
  });
});
