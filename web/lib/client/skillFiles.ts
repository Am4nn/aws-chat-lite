export type FileRow = { kind: "file" | "folder"; path: string; name: string; depth: number };

type Folder = { folders: Map<string, Folder>; files: string[] };

/** A skill's paths as tree rows: folders before files at each level, and SKILL.md, the one every agent reads, on top. */
export function fileRows(paths: string[]): FileRow[] {
  const root: Folder = { folders: new Map(), files: [] };
  for (const path of paths) {
    const parts = path.split("/");
    let folder = root;
    for (const part of parts.slice(0, -1)) {
      if (!folder.folders.has(part)) folder.folders.set(part, { folders: new Map(), files: [] });
      folder = folder.folders.get(part)!;
    }
    folder.files.push(parts.at(-1)!);
  }
  const rows: FileRow[] = [];
  const walk = (folder: Folder, prefix: string, depth: number) => {
    for (const name of [...folder.folders.keys()].sort()) {
      rows.push({ kind: "folder", path: prefix + name, name, depth });
      walk(folder.folders.get(name)!, `${prefix}${name}/`, depth + 1);
    }
    for (const name of folder.files.sort()) rows.push({ kind: "file", path: prefix + name, name, depth });
  };
  const skillMd = root.files.includes("SKILL.md");
  root.files = root.files.filter((f) => f !== "SKILL.md");
  if (skillMd) rows.push({ kind: "file", path: "SKILL.md", name: "SKILL.md", depth: 0 });
  walk(root, "", 0);
  return rows;
}

export type DiffLine = { op: "same" | "add" | "del"; text: string };

/** Beyond this many line pairs the table would cost too much memory in the browser, so a file shows as replaced. */
const MAX_CELLS = 4_000_000;

/** A line diff by longest common subsequence: plain and exact, and skill files are small. */
export function lineDiff(before = "", after = ""): DiffLine[] {
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  if (a.length * b.length > MAX_CELLS) {
    return [...a.map((text) => ({ op: "del" as const, text })), ...b.map((text) => ({ op: "add" as const, text }))];
  }
  // lcs[i][j]: the longest common run of a[i..] and b[j..].
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ op: "same", text: a[i] });
      i++;
      j++;
    } else if (j < b.length && (i === a.length || lcs[i][j + 1] > lcs[i + 1][j])) {
      out.push({ op: "add", text: b[j++] });
    } else {
      out.push({ op: "del", text: a[i++] });
    }
  }
  return out;
}
