/**
 * A skill's folder while it is edited: each file's text by path, plus folders made empty in the editor. S3 keeps no
 * empty folders, so those last only until the version is saved; every other folder is implied by its files' paths.
 */
export type Tree = { files: Record<string, string>; folders: string[] };

export type TreeRow = { path: string; name: string; depth: number; folder: boolean };

const SKILL_MD = "SKILL.md";
const BAD_PATH = "Use a path inside the skill, like docs/notes.md.";

const parentsOf = (path: string) => path.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"));
const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

/** The folders a tree has: the empty ones and every one a file sits in. */
function allFolders(paths: string[], folders: string[]): Set<string> {
  return new Set([...folders, ...folders.flatMap(parentsOf), ...paths.flatMap(parentsOf)]);
}

/** The rows a file tree shows, in order: SKILL.md first, then folders, then files, each folder followed by what it holds. */
export function treeRows(paths: string[], folders: string[] = []): TreeRow[] {
  const dirs = allFolders(paths, folders);
  const rows: TreeRow[] = [];
  const level = (parent: string, depth: number) => {
    const under = (p: string) => (!parent || p.startsWith(`${parent}/`)) && p.split("/").length === depth + 1;
    const row = (folder: boolean) => (path: string) => ({ path, name: path.split("/").pop()!, depth, folder });
    const byName = (a: string, b: string) => a.localeCompare(b);
    const files = paths.filter(under).sort(byName);
    // SKILL.md heads the list even above the folders, since it is what an agent reads first.
    rows.push(...files.filter((p) => p === SKILL_MD).map(row(false)));
    for (const dir of [...dirs].filter(under).sort(byName)) {
      rows.push(row(true)(dir));
      level(dir, depth + 1);
    }
    rows.push(...files.filter((p) => p !== SKILL_MD).map(row(false)));
  };
  level("", 0);
  return rows;
}

/** Why a new or renamed path can't be used, or null when it can. `except` is the path being renamed. */
export function checkPath(path: string, tree: Tree, except?: string): string | null {
  const p = path.trim();
  if (!p) return "Give it a name.";
  if (p.includes("\\") || p.split("/").some((s) => s === "" || s === "." || s === "..")) return BAD_PATH;
  if (p === except) return null;
  const paths = Object.keys(tree.files);
  if (paths.includes(p) || allFolders(paths, tree.folders).has(p)) return "That name is taken.";
  const file = parentsOf(p).find((dir) => paths.includes(dir));
  return file ? `${file} is a file, not a folder.` : null;
}

export const addFile = (tree: Tree, path: string): Tree => ({
  files: { ...tree.files, [path]: "" },
  folders: tree.folders.filter((f) => !inside(path, f)),
});

export const addFolder = (tree: Tree, path: string): Tree => ({ ...tree, folders: [...tree.folders, path] });

/** Moves a file, or a folder with everything in it. */
export function renamePath(tree: Tree, from: string, to: string): Tree {
  const moved = (p: string) => (inside(p, from) ? to + p.slice(from.length) : p);
  return {
    files: Object.fromEntries(Object.entries(tree.files).map(([p, text]) => [moved(p), text])),
    folders: tree.folders.map(moved),
  };
}

/** Removes a file, or a folder with everything in it. */
export const removePath = (tree: Tree, path: string): Tree => ({
  files: Object.fromEntries(Object.entries(tree.files).filter(([p]) => !inside(p, path))),
  folders: tree.folders.filter((f) => !inside(f, path)),
});

/** Whether two trees hold the same files with the same text and the same empty folders, in whatever order. */
export function sameTree(a: Tree, b: Tree): boolean {
  const paths = Object.keys(a.files);
  const folders = (t: Tree) => [...t.folders].sort().join("\n");
  return paths.length === Object.keys(b.files).length && paths.every((p) => b.files[p] === a.files[p]) && folders(a) === folders(b);
}
