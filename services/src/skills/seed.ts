import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { requiredEnv } from "../lib/env.js";
import { NotFound } from "../lib/errors.js";
import { libraryRepo, type GlobalVersionInput, type LibrarySkill } from "./library.js";
import { parseSkillMd, skillFile, skillObjectKey, validateTree } from "./model.js";
import { skillsRepo } from "./repo.js";
import { putFiles } from "./storage.js";

/** Who the library shows as the author of the skills that ship with the app. */
const STARTER_AUTHOR = "chat-lite";
/** A starter folder, held to the same rules as any uploaded skill. */
function readFolder(root: string): Record<string, string> {
  return validateTree(readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => ({
    path: relative(root, join(e.parentPath, e.name)).split(sep).join("/"), bytes: readFileSync(join(e.parentPath, e.name)),
  })));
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
    const text = readFolder(join(dir, folder));
    const { name, description, requires } = parseSkillMd(text["SKILL.md"]!);
    if (name !== folder) throw new Error(`skills-starter/${folder}/SKILL.md is named ${name}; the folder and the name must match`);
    const files = Object.entries(text).map(([path, t]) => skillFile(path, t)).sort((a, b) => a.path.localeCompare(b.path));
    const input: GlobalVersionInput = { name, description, requires, files, createdBy: STARTER_AUTHOR };
    const put = async (skillId: string, version: number) => {
      await putFiles((path) => skillObjectKey(skillId, version, path), text, files);
    };
    const current = await existing(name);
    if (!current) {
      await library.create(input, put);
      done.push(`${name}: created`);
    } else if (current.createdBy !== STARTER_AUTHOR) {
      done.push(`${name}: left alone (a shared skill has the name)`);
    } else {
      const shipped = new Map((await skillsRepo().versionFiles(current.skillId, current.latest)).map((f) => [f.path, f.sha256]));
      const same = shipped.size === files.length && files.every((f) => shipped.get(f.path) === f.sha256);
      if (same) done.push(`${name}: unchanged`);
      else done.push(`${name}: v${(await library.addVersion(name, input, put)).latest}`);
    }
  }
  return done;
}

/** The bundle carries `skills-starter/` next to its code (copied in at bundling), in Lambda's task root. */
export const handler = () => seedStarterSkills(join(requiredEnv("LAMBDA_TASK_ROOT"), "skills-starter"));
