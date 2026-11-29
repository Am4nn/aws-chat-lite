import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { requiredEnv } from "../lib/env.js";
import { NotFound } from "../lib/errors.js";
import { filesBucket, objects } from "../lib/s3.js";
import { libraryRepo, skillObjectKey, type GlobalVersionInput, type LibrarySkill } from "./library.js";
import type { SkillFile } from "./model.js";
import { parseSkillMd, skillsRepo } from "./repo.js";

/** Who the library shows as the author of the skills that ship with the app. */
const STARTER_AUTHOR = "chat-lite";
const TYPES: Record<string, string> = { ".md": "text/markdown", ".py": "text/x-python", ".json": "application/json" };

function readFolder(root: string): { file: SkillFile; bytes: Buffer }[] {
  return readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => {
    const bytes = readFileSync(join(e.parentPath, e.name));
    const path = relative(root, join(e.parentPath, e.name)).split(sep).join("/");
    return { bytes, file: { path, size: bytes.length, type: TYPES[extname(path)] ?? "text/plain", sha256: createHash("sha256").update(bytes).digest("hex") } };
  }).sort((a, b) => a.file.path.localeCompare(b.file.path));
}

async function existing(name: string): Promise<LibrarySkill | undefined> {
  try {
    return await libraryRepo().get(name);
  } catch (e) {
    if (e instanceof NotFound) return undefined;
    throw e;
  }
}

/**
 * Puts the skills that ship in the repo's `skills-starter/` into the global library. It runs after every deploy, so
 * it is idempotent: a starter skill the library lacks is created, one whose files changed gets a new version (rooms
 * see "Update available"), an unchanged one is left alone, and a skill of the same name that admins approved from a
 * room is never touched.
 */
export async function seedStarterSkills(dir: string): Promise<string[]> {
  const library = libraryRepo();
  const done: string[] = [];
  const folders = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  for (const folder of folders) {
    const files = readFolder(join(dir, folder));
    const skillMd = files.find((f) => f.file.path === "SKILL.md");
    if (!skillMd) throw new Error(`skills-starter/${folder} has no SKILL.md`);
    const { name, description, requires } = parseSkillMd(skillMd.bytes.toString("utf8"));
    if (name !== folder) throw new Error(`skills-starter/${folder}/SKILL.md is named ${name}; the folder and the name must match`);
    const input: GlobalVersionInput = { name, description, requires, files: files.map((f) => f.file), createdBy: STARTER_AUTHOR };
    const put = async (skillId: string, version: number) => {
      await Promise.all(files.map(({ file, bytes }) => objects().send(new PutObjectCommand({
        Bucket: filesBucket(), Key: skillObjectKey(skillId, version, file.path), Body: bytes, ContentType: file.type,
      }))));
    };
    const current = await existing(name);
    if (!current) {
      await library.create(input, put);
      done.push(`${name}: created`);
    } else if (current.createdBy !== STARTER_AUTHOR) {
      done.push(`${name}: left alone (a shared skill has the name)`);
    } else {
      const shipped = new Map((await skillsRepo().versionFiles(current.skillId, current.latest)).map((f) => [f.path, f.sha256]));
      const same = shipped.size === files.length && files.every((f) => shipped.get(f.file.path) === f.file.sha256);
      if (same) done.push(`${name}: unchanged`);
      else done.push(`${name}: v${(await library.addVersion(name, input, put)).latest}`);
    }
  }
  return done;
}

/** The bundle carries `skills-starter/` next to its code (copied in at bundling), in Lambda's task root. */
export const handler = () => seedStarterSkills(join(requiredEnv("LAMBDA_TASK_ROOT"), "skills-starter"));
