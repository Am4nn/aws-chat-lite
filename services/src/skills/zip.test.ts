import { describe, expect, it } from "vitest";
import { zip } from "./testing/zip.js";
import { unzipSkill } from "./zip.js";

const text = (files: { path: string; bytes: Uint8Array }[]) => Object.fromEntries(files.map((f) => [f.path, Buffer.from(f.bytes).toString()]));

describe("unzipSkill", () => {
  it("reads stored and deflated files, without the folders' own entries", () => {
    const files = unzipSkill(zip([
      { name: "SKILL.md", data: "---\nname: x\n---\n" }, { name: "scripts/" }, { name: "scripts/run.py", data: "print(1)\n".repeat(50), deflate: true },
    ]));
    expect(text(files)).toEqual({ "SKILL.md": "---\nname: x\n---\n", "scripts/run.py": "print(1)\n".repeat(50) });
  });

  it("unwraps a zipped folder and drops the metadata macOS and Windows add", () => {
    const files = unzipSkill(zip([
      { name: "pr-review/SKILL.md", data: "s" }, { name: "pr-review/docs/a.md", data: "a" }, { name: "pr-review/.DS_Store", data: "?" },
      { name: "__MACOSX/pr-review/._SKILL.md", data: "?" }, { name: "pr-review/Thumbs.db", data: "?" },
    ]));
    expect(text(files)).toEqual({ "SKILL.md": "s", "docs/a.md": "a" });
  });

  it("keeps the paths as they are when the root holds more than one folder", () => {
    expect(Object.keys(text(unzipSkill(zip([{ name: "a/SKILL.md", data: "s" }, { name: "b/x.md", data: "x" }]))))).toEqual(["a/SKILL.md", "b/x.md"]);
  });

  it.each([
    ["isn't a zip", Buffer.from("just text"), "That file isn't a .zip."],
    ["holds a symlink", zip([{ name: "SKILL.md", data: "s" }, { name: "link", data: "/etc/passwd", mode: 0o120777 }]), "link is a symlink; a skill holds plain files only."],
    ["is encrypted", zip([{ name: "SKILL.md", data: "s", flags: 1 }]), "SKILL.md is encrypted; zip the skill without a password."],
    ["claims a file over 1 MB", zip([{ name: "SKILL.md", data: "s", declaredSize: 1_000_001 }]), "SKILL.md is over 1 MB."],
    ["unpacks to more than it claims", zip([{ name: "SKILL.md", data: "x".repeat(5000), deflate: true, declaredSize: 10 }]), "That file isn't a valid .zip."],
  ])("refuses a file that %s", (_, bytes, error) => expect(() => unzipSkill(bytes)).toThrow(error));

  it("refuses more than 5 MB unpacked or more than 100 files before unpacking any", () => {
    const heavy = Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.md`, data: "x", declaredSize: 900_000 }));
    expect(() => unzipSkill(zip(heavy))).toThrow("A skill holds 5 MB at most.");
    const many = Array.from({ length: 101 }, (_, i) => ({ name: `f${i}.md`, data: "x" }));
    expect(() => unzipSkill(zip(many))).toThrow("A skill holds 100 files at most.");
  });
});
