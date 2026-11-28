import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { unzipSkill } from "./zip.js";

type Entry = { name: string; data?: string | Buffer; deflate?: boolean; mode?: number; flags?: number; declaredSize?: number };

/** A minimal zip writer: local headers, data, the central directory and its end record, as the format lays them out. */
function zip(entries: Entry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.from(e.data ?? "");
    const data = e.deflate ? deflateRawSync(raw) : raw;
    const name = Buffer.from(e.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(e.flags ?? 0, 6);
    local.writeUInt16LE(e.deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(e.declaredSize ?? raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(e.flags ?? 0, 8);
    central.writeUInt16LE(e.deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(e.declaredSize ?? raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((e.mode ?? 0o100644) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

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
