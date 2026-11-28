import type { User } from "../lib/auth.js";
import { Upstream, ValidationError } from "../lib/errors.js";
import { sleep } from "../lib/sleep.js";
import { SKILL_LIMITS } from "./model.js";
import { skillsRepo } from "./repo.js";
import { requireSkillManager } from "./room-writes.js";

type Fetch = typeof fetch;
type TreeEntry = { path: string; mode: string; type: "blob" | "tree" | "commit"; size?: number };

const BAD_URL = "Paste a link to a folder in a public GitHub repo, like https://github.com/owner/repo/tree/main/path.";
const OWNER = /^[A-Za-z0-9-]+$/;
const REPO = /^[A-Za-z0-9._-]+$/;
const SYMLINK = "120000";
const TRIES = 3;
const PARALLEL = 8;
const TIMEOUT_MS = 10_000;
const MB = 1_000_000;

/**
 * A github.com folder link. The ref is the segment after `tree/`, so a branch whose name has a slash can't be told
 * apart from its folders; such a link needs a tag or commit instead.
 */
export function parseFolderUrl(url: unknown): { owner: string; repo: string; ref: string; path: string } {
  let parsed: URL;
  try {
    parsed = new URL(String(url));
  } catch {
    throw new ValidationError(BAD_URL);
  }
  const [owner = "", repo = "", tree, ref, ...folder] = parsed.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (typeof url !== "string" || parsed.protocol !== "https:" || parsed.hostname !== "github.com" || tree !== "tree" || !ref
    || !OWNER.test(owner) || !REPO.test(repo)) throw new ValidationError(BAD_URL);
  return { owner, repo, ref, path: folder.join("/") };
}

/** A read, tried again when the connection fails or GitHub has a passing problem: reads are safe to repeat. */
async function get(fetchImpl: Fetch, url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetchImpl(url, { headers: { "User-Agent": "chat-lite" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status < 500 || attempt === TRIES) return res;
    } catch (e) {
      if (attempt === TRIES) {
        console.error("GitHub fetch failed", url, e);
        throw new Upstream("GitHub couldn't be reached; try again later.");
      }
    }
    await sleep(200 * attempt);
  }
}

/** Every file of the folder, before any download checked against the skill limits by the sizes the tree lists. */
async function folderEntries(fetchImpl: Fetch, owner: string, repo: string, ref: string, path: string): Promise<TreeEntry[]> {
  const res = await get(fetchImpl, `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
  if (res.status === 404 || res.status === 422) throw new ValidationError("GitHub has no public repo or ref at that link.");
  if (res.status === 403 || res.status === 429) throw new Upstream("GitHub is limiting requests right now; try again later.");
  if (!res.ok) throw new Upstream("GitHub couldn't be reached; try again later.");
  const { tree, truncated } = await res.json() as { tree: TreeEntry[]; truncated: boolean };
  if (truncated) throw new ValidationError("That repo is too big to list in one go; copy the folder into a smaller repo and import it from there.");
  const prefix = path ? `${path}/` : "";
  const entries = tree.filter((e) => e.path.startsWith(prefix) && e.type !== "tree").map((e) => ({ ...e, path: e.path.slice(prefix.length) }));
  for (const e of entries) {
    if (e.mode === SYMLINK) throw new ValidationError(`The folder has a symbolic link (${e.path}); a skill can't hold links.`);
    if (e.type === "commit") throw new ValidationError(`The folder has a submodule (${e.path}); a skill can't hold other repos.`);
    if ((e.size ?? 0) > SKILL_LIMITS.fileBytes) throw new ValidationError(`${e.path} is over ${SKILL_LIMITS.fileBytes / MB} MB; each file of a skill must be ${SKILL_LIMITS.fileBytes / MB} MB or less.`);
  }
  if (!entries.length) throw new ValidationError("That folder is empty or isn't in the repo.");
  if (entries.length > SKILL_LIMITS.files) throw new ValidationError(`A skill holds at most ${SKILL_LIMITS.files} files; that folder has ${entries.length}.`);
  if (entries.reduce((sum, e) => sum + (e.size ?? 0), 0) > SKILL_LIMITS.totalBytes) {
    throw new ValidationError(`That folder holds over ${SKILL_LIMITS.totalBytes / MB} MB; a skill must be ${SKILL_LIMITS.totalBytes / MB} MB or less.`);
  }
  return entries;
}

/**
 * The files of a public GitHub folder: one tree call to the API, whose unauthenticated allowance is 60 calls an hour,
 * then the files from raw.githubusercontent.com, which that allowance doesn't count, a few at a time.
 */
export async function fetchFolder(url: unknown, fetchImpl: Fetch = fetch): Promise<{ path: string; bytes: Uint8Array }[]> {
  const { owner, repo, ref, path } = parseFolderUrl(url);
  const entries = await folderEntries(fetchImpl, owner, repo, ref, path);
  const encode = (p: string) => p.split("/").map(encodeURIComponent).join("/");
  const files: { path: string; bytes: Uint8Array }[] = [];
  const queue = [...entries];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      const res = await get(fetchImpl, `https://raw.githubusercontent.com/${owner}/${repo}/${encode(ref)}/${encode(path ? `${path}/${e.path}` : e.path)}`);
      if (!res.ok) throw new Upstream(`GitHub didn't send ${e.path}; try again later.`);
      files.push({ path: e.path, bytes: new Uint8Array(await res.arrayBuffer()) });
    }
  }));
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Imports a public GitHub folder as a draft, which an owner or admin then reviews and approves like an uploaded zip:
 * importing alone puts nothing into a prompt. The role is checked first, so no one else makes the Lambda fetch.
 */
export async function importFromGitHub(user: User, roomId: string, url: unknown, fetchImpl: Fetch = fetch) {
  await requireSkillManager(roomId, user.userId);
  return skillsRepo().createDraft(user, roomId, await fetchFolder(url, fetchImpl), "github");
}
