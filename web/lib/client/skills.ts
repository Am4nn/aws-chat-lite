import type { SkillDraft, ToolKind } from "../types";
import { bff } from "./bff";
import { UserError } from "./errors";
import type { Tree } from "./skillTree";

/** Mirrors the server's caps, so a count reads "of 50" and a zip too big is refused before it uploads. */
export const SKILLS_PER_ROOM = 50;
const MAX_ZIP_BYTES = 5_000_000;

export const skillsApi = (roomId: string) => `/bff/api/rooms/${roomId}/skills`;
export const skillsHref = (roomId: string) => `/r/${roomId}/skills`;
// A skill's page sits under /skill, not /skills, so a skill named "new" never collides with the new-skill page.
export const skillHref = (roomId: string, name: string) => `/r/${roomId}/skill/${name}`;

/** What a new skill starts as: the frontmatter the server requires, and a body to replace. */
export const NEW_SKILL_MD = `---
name: my-skill
description: One line on when an agent should use this skill.
---

# My skill

The steps an agent should follow.
`;

/** SKILL.md's frontmatter, taken off the top so a preview shows it as data instead of rendering it as markdown. */
export function splitFrontmatter(text: string): { front: string; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  return m ? { front: m[1], body: text.slice(m[0].length) } : { front: "", body: text };
}

export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);

/** The server's rule for a skill's name, the open Agent Skills slug: runs of a-z and 0-9 joined by single dashes, up to 64. */
/** Why a skill carries the private mark. */
export const PRIVATE_SKILL = "Drafted in a thread with private content: models kept from private content don't get it.";

export const isSkillName = (name: string) => name.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name);

export const missingTools = (requires: ToolKind[], tools: ToolKind[]) => requires.filter((k) => !tools.includes(k));

/**
 * Unsaved editor changes, one per skill (or one new skill) per room. They are kept in localStorage so closing the tab
 * loses nothing; storage can be full or blocked (a private window), and a lost draft isn't worth an error.
 * `base` is the version the edits started from (0 for a new skill).
 */
type SkillEditDraft = Tree & { base: number };

const draftKey = (roomId: string, name: string | undefined) => `skill-draft:${roomId}:${name ?? "new"}`;

export function readSkillDraft(roomId: string, name: string | undefined): SkillEditDraft | null {
  try {
    const saved = localStorage.getItem(draftKey(roomId, name));
    return saved ? (JSON.parse(saved) as SkillEditDraft) : null;
  } catch {
    return null;
  }
}

export function saveSkillDraft(roomId: string, name: string | undefined, draft: SkillEditDraft | null) {
  try {
    if (draft) localStorage.setItem(draftKey(roomId, name), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(roomId, name));
  } catch {}
}

/**
 * Sends a skill's zip straight to S3 with a presigned POST, then has the server unpack and check it. What comes back
 * is a draft: nothing is usable until an owner or admin has looked through its files and approved it.
 */
export async function uploadSkillZip(roomId: string, file: File): Promise<SkillDraft> {
  if (!/\.zip$/i.test(file.name)) throw new UserError("Pick a .zip file.");
  if (file.size > MAX_ZIP_BYTES) throw new UserError(`${file.name} is over 5 MB.`);
  const form = await bff<{ url: string; fields: Record<string, string>; uploadId: string }>(`${skillsApi(roomId)}/uploads`, { body: {} });
  const body = new FormData();
  for (const [k, v] of Object.entries(form.fields)) body.append(k, v);
  body.append("file", file);
  const res = await fetch(form.url, { method: "POST", body });
  if (!res.ok) throw new UserError(`${file.name} didn't upload.`);
  return bff<SkillDraft>(`${skillsApi(roomId)}/uploads/${form.uploadId}`, { body: {} });
}
