import { createHash } from "node:crypto";
import { parse, YAMLParseError } from "yaml";
import { KINDS } from "../agents/model.js";
import { ValidationError } from "../lib/errors.js";
import type { ToolKind } from "../threads/types.js";
import { pathClash, workspacePath } from "../workspace/paths.js";

export type SkillScope = "room" | "global";
export type SkillFile = { path: string; size: number; type: string; sha256: string };
export type SkillMeta = {
  skillId: string; name: string; description: string; requires: ToolKind[]; scope: SkillScope;
  roomId?: string; latest: number; createdBy: string; createdAt: string; deprecated?: boolean;
};
export type SkillVersion = {
  skillId: string; version: number; files: SkillFile[]; createdBy: string; createdAt: string; approvedBy?: string; private?: boolean;
};
/** A room's view of one skill: its own, or an install of a global skill pinned at a version. */
export type RoomSkill = {
  name: string; skillId: string; source: "room" | "global"; pinned: number; latest: number;
  description: string; requires: ToolKind[]; agents: string[];
  /** The pinned version was drafted from a thread holding private content. */
  private?: boolean;
};
export const SKILL_LIMITS = {
  files: 100, totalBytes: 5_000_000, fileBytes: 1_000_000, nameMax: 64, descriptionMax: 300, perRoom: 50, perAgent: 20,
} as const;

/** A version's files are written once under their own prefix and never overwritten, so a version can't change. */
export const skillObjectKey = (skillId: string, version: number, path: string) => `skills/${skillId}/v${version}/${path}`;

/** The same slug rule as the open Agent Skills format, so public skills import unchanged. */
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const TYPES: Record<string, string> = {
  md: "text/markdown", txt: "text/plain", py: "text/x-python", js: "text/javascript", mjs: "text/javascript",
  sh: "text/x-shellscript", json: "application/json", yaml: "text/yaml", yml: "text/yaml", csv: "text/csv", html: "text/html",
};
const utf8 = new TextDecoder("utf-8", { fatal: true });

export function skillName(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > SKILL_LIMITS.nameMax || !NAME.test(raw)) {
    throw new ValidationError("A skill's name uses a-z, 0-9 and dashes, up to 64 characters.");
  }
  return raw;
}

/** The name, description and required tools from SKILL.md's frontmatter, and the instructions after it. */
export function parseSkillMd(text: string): { name: string; description: string; requires: ToolKind[]; body: string } {
  const match = FRONTMATTER.exec(text);
  if (!match) throw new ValidationError("SKILL.md must start with a --- block holding its name and description.");
  let front: unknown;
  try {
    front = parse(match[1]!);
  } catch (e) {
    if (e instanceof YAMLParseError) throw new ValidationError("SKILL.md's --- block isn't valid YAML.");
    throw e;
  }
  const { name, description, requires = [] } = (front ?? {}) as Record<string, unknown>;
  const summary = typeof description === "string" ? description.trim() : "";
  if (!summary || summary.length > SKILL_LIMITS.descriptionMax) throw new ValidationError("A skill's description is 1 to 300 characters.");
  if (!Array.isArray(requires) || !requires.every((k) => KINDS.includes(k))) {
    throw new ValidationError(`requires lists tools from: ${KINDS.join(", ")}.`);
  }
  return { name: skillName(name), description: summary, requires: KINDS.filter((k) => requires.includes(k)), body: text.slice(match[0].length) };
}

/** SKILL.md under another name, for a skill that joins a room or the library whose skills already use its own. */
export function renameSkillMd(text: string, name: string): string {
  const match = FRONTMATTER.exec(text);
  if (!match) return text;
  const [front] = match;
  return front.replace(/^name:.*$/m, `name: ${name}`) + text.slice(front.length);
}

/**
 * A skill folder, checked against the limits and decoded. Skills are text only, so every version can be read by the
 * agents and edited in the browser without losing a file.
 */
export function validateTree(files: { path: string; bytes: Uint8Array }[]): Record<string, string> {
  if (files.length > SKILL_LIMITS.files) throw new ValidationError(`A skill holds ${SKILL_LIMITS.files} files at most.`);
  if (files.reduce((n, f) => n + f.bytes.length, 0) > SKILL_LIMITS.totalBytes) throw new ValidationError("A skill holds 5 MB at most.");
  const text: Record<string, string> = {};
  for (const { path, bytes } of files) {
    workspacePath(path);
    if (bytes.length > SKILL_LIMITS.fileBytes) throw new ValidationError(`${path} is over 1 MB.`);
    const clash = pathClash(Object.keys(text), path);
    if (clash) throw new ValidationError(`${path} clashes with ${clash}: a file and a folder can't share a name.`);
    try {
      text[path] = utf8.decode(bytes);
    } catch {
      throw new ValidationError(`Skills hold text files only, and ${path} isn't UTF-8 text.`);
    }
  }
  if (!("SKILL.md" in text)) throw new ValidationError("A skill needs a SKILL.md at its root.");
  return text;
}

/** A file's line in a version's manifest. */
export function skillFile(path: string, text: string): SkillFile {
  const bytes = Buffer.from(text);
  const ext = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1).toLowerCase() : "";
  return { path, size: bytes.length, type: TYPES[ext] ?? "text/plain", sha256: createHash("sha256").update(bytes).digest("hex") };
}
