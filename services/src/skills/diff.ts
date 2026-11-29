import { skillObjectKey, type SkillFile } from "./model.js";
import { skillsRepo } from "./repo.js";
import { findText } from "./storage.js";

/** `omitted`: the file's text was left out (too big to send here); the reviewer loads it through the file route. */
export type FileChange = { path: string; change: "added" | "removed" | "changed"; before?: string; after?: string; omitted?: true };
type VersionRef = { skillId: string; version: number };

/** Larger files, and texts past the budget, are listed without their text: a Lambda's response stops at 6 MB. */
const TEXT_FILE_MAX = 100_000;
const TEXT_BUDGET = 1_000_000;

/** What changed from one skill version to another, compared by each file's sha256. `from` null means nothing before. */
export async function diffVersions(from: VersionRef | null, to: VersionRef): Promise<FileChange[]> {
  const repo = skillsRepo();
  const [before, after] = await Promise.all([from ? repo.versionFiles(from.skillId, from.version) : [], repo.versionFiles(to.skillId, to.version)]);
  const old = new Map(before.map((f) => [f.path, f]));
  const now = new Map(after.map((f) => [f.path, f]));
  const changed = [
    ...after.filter((f) => old.get(f.path)?.sha256 !== f.sha256).map((f) => ({ path: f.path, change: old.has(f.path) ? "changed" as const : "added" as const })),
    ...before.filter((f) => !now.has(f.path)).map((f) => ({ path: f.path, change: "removed" as const })),
  ].sort((a, b) => a.path.localeCompare(b.path));

  let budget = TEXT_BUDGET;
  const omitted = new Set<string>();
  const text = async (ref: VersionRef | null, file: SkillFile | undefined) => {
    if (!ref || !file) return undefined;
    if (file.size > TEXT_FILE_MAX || file.size > budget) {
      omitted.add(file.path);
      return undefined;
    }
    budget -= file.size;
    return (await findText(skillObjectKey(ref.skillId, ref.version, file.path))) ?? undefined;
  };
  const result: FileChange[] = [];
  for (const c of changed) {
    const [b, a] = [await text(from, old.get(c.path)), await text(to, now.get(c.path))];
    result.push({ ...c, ...(b !== undefined && { before: b }), ...(a !== undefined && { after: a }), ...(omitted.has(c.path) && { omitted: true as const }) });
  }
  return result;
}
