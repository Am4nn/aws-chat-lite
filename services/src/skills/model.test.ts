import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseSkillMd, renameSkillMd, skillFile, skillObjectKey, validateTree } from "./model.js";

const md = (frontmatter: string, body = "Do the thing.") => `---\n${frontmatter}\n---\n${body}`;
const bytes = (text: string) => new TextEncoder().encode(text);
const tree = (files: Record<string, string | Uint8Array>) =>
  Object.entries(files).map(([path, v]) => ({ path, bytes: typeof v === "string" ? bytes(v) : v }));
const SKILL = md("name: pr-review\ndescription: Review a PR against our checklist");

describe("parseSkillMd", () => {
  it("reads the name, description, required tools and body", () => {
    expect(parseSkillMd(md("name: pr-review\ndescription: Review a PR\nrequires: [github, sandbox]", "# Steps\n1. Read it."))).toEqual({
      name: "pr-review", description: "Review a PR", requires: ["github", "sandbox"], body: "# Steps\n1. Read it.",
    });
  });

  it("accepts the open format's other keys, folded descriptions and CRLF line ends", () => {
    const text = "---\r\nname: notes\r\ndescription: >\r\n  Meeting notes\r\n  to tasks\r\nlicense: MIT\r\nmetadata:\r\n  version: 2\r\n---\r\nBody";
    expect(parseSkillMd(text)).toEqual({ name: "notes", description: "Meeting notes to tasks", requires: [], body: "Body" });
  });

  it.each([
    ["no frontmatter", "# Just a body", "SKILL.md must start with a --- block holding its name and description."],
    ["broken YAML", md("name: [x"), "SKILL.md's --- block isn't valid YAML."],
    ["a bad name", md("name: PR Review\ndescription: d"), "A skill's name uses a-z, 0-9 and dashes, up to 64 characters."],
    ["a long name", md(`name: ${"a".repeat(65)}\ndescription: d`), "A skill's name uses a-z, 0-9 and dashes, up to 64 characters."],
    ["no description", md("name: x"), "A skill's description is 1 to 300 characters."],
    ["a long description", md(`name: x\ndescription: ${"d".repeat(301)}`), "A skill's description is 1 to 300 characters."],
    ["an unknown tool", md("name: x\ndescription: d\nrequires: [teleport]"), "requires lists tools from: github, images, mcp, room_agents, room_post, room_read, sandbox, skills, web."],
  ])("refuses %s", (_, text, error) => expect(() => parseSkillMd(text)).toThrow(error));
});

describe("renameSkillMd", () => {
  it("changes only the frontmatter's name", () => {
    const renamed = renameSkillMd(md("name: pr-review\ndescription: d", "name: stays in the body"), "our-review");
    expect(parseSkillMd(renamed)).toMatchObject({ name: "our-review", description: "d", body: "name: stays in the body" });
  });
});

describe("validateTree", () => {
  it("returns the files as text, by path", () => {
    expect(validateTree(tree({ "SKILL.md": SKILL, "scripts/run.py": "print(1)" }))).toEqual({ "SKILL.md": SKILL, "scripts/run.py": "print(1)" });
  });

  it.each([
    ["no SKILL.md at the root", { "docs/SKILL.md": SKILL }, "A skill needs a SKILL.md at its root."],
    ["a parent path", { "SKILL.md": SKILL, "../x": "x" }, "Use a relative path"],
    ["an absolute path", { "SKILL.md": SKILL, "/etc/x": "x" }, "Use a relative path"],
    ["a file that isn't UTF-8 text", { "SKILL.md": SKILL, "logo.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47]) }, "Skills hold text files only, and logo.png isn't UTF-8 text."],
    ["a file over 1 MB", { "SKILL.md": SKILL, "big.txt": "x".repeat(1_000_001) }, "big.txt is over 1 MB."],
    ["a file and a folder with one name", { "SKILL.md": SKILL, docs: "x", "docs/a.md": "y" }, "docs/a.md clashes with docs"],
  ])("refuses %s", (_, files, error) => expect(() => validateTree(tree(files))).toThrow(error));

  it("refuses more than 100 files and more than 5 MB in all", () => {
    const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`f${i}.md`, "x"]));
    expect(() => validateTree(tree({ "SKILL.md": SKILL, ...many }))).toThrow("A skill holds 100 files at most.");
    const heavy = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`f${i}.md`, "x".repeat(900_000)]));
    expect(() => validateTree(tree({ "SKILL.md": SKILL, ...heavy }))).toThrow("A skill holds 5 MB at most.");
  });
});

describe("skillFile", () => {
  it("describes a file by size, type from its extension, and SHA-256", () => {
    expect(skillFile("scripts/run.py", "héllo")).toEqual({
      path: "scripts/run.py", size: 6, type: "text/x-python", sha256: createHash("sha256").update("héllo").digest("hex"),
    });
    expect(skillFile("SKILL.md", "x").type).toBe("text/markdown");
    expect(skillFile("LICENSE", "x").type).toBe("text/plain");
  });
});

describe("skillObjectKey", () => {
  it("keeps each version under a prefix of its own", () => expect(skillObjectKey("s1", 3, "docs/a.md")).toBe("skills/s1/v3/docs/a.md"));
});
