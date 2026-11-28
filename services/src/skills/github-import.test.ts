import { describe, expect, it, vi } from "vitest";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../lib/db.js";
import { Forbidden, Upstream, ValidationError } from "../lib/errors.js";
import { fetchFolder, importFromGitHub, parseFolderUrl } from "./github-import.js";

const createDraft = vi.fn(async (..._args: unknown[]) => ({ draftId: "d1", files: [], name: "pdf", description: "PDFs." }));
vi.mock("./repo.js", () => ({ skillsRepo: () => ({ createDraft }) }));

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1" });

const blob = (path: string, size = 5, mode = "100644") => ({ path, mode, type: "blob", size });
const TREE = {
  truncated: false,
  tree: [
    { path: "skills", mode: "040000", type: "tree" }, blob("README.md"), blob("skills/pdf/SKILL.md"), blob("skills/pdf/scripts/fill form.py"),
    blob("skills/pdfx/SKILL.md"),
  ],
};

/** GitHub as fetch sees it: the tree API, and raw files whose text is their path. */
function github(opts: { tree?: object; treeStatus?: number; failFirstRaw?: boolean } = {}) {
  let failed = false;
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith("https://api.github.com/")) {
      return new Response(JSON.stringify(opts.tree ?? TREE), { status: opts.treeStatus ?? 200 });
    }
    if (opts.failFirstRaw && !failed) {
      failed = true;
      return new Response("busy", { status: 503 });
    }
    return new Response(decodeURIComponent(url.split("/main/")[1]!));
  });
}

describe("parseFolderUrl", () => {
  it("reads owner, repo, ref and folder from a github.com tree URL", () => {
    expect(parseFolderUrl("https://github.com/acme/skills/tree/main/skills/pdf")).toEqual({ owner: "acme", repo: "skills", ref: "main", path: "skills/pdf" });
    expect(parseFolderUrl("https://github.com/acme/my.skill/tree/v1.2/")).toEqual({ owner: "acme", repo: "my.skill", ref: "v1.2", path: "" });
  });

  it("refuses anything else in a plain sentence", () => {
    for (const bad of ["https://gitlab.com/a/b/tree/main/x", "http://github.com/a/b/tree/main", "https://github.com/a/b", "https://github.com/a/b/blob/main/x.md", 7]) {
      expect(() => parseFolderUrl(bad), String(bad)).toThrow(new ValidationError("Paste a link to a folder in a public GitHub repo, like https://github.com/owner/repo/tree/main/path."));
    }
  });
});

describe("fetchFolder", () => {
  it("fetches the folder's files, with paths relative to it, from one tree call and raw downloads", async () => {
    const fetch = github();
    const files = await fetchFolder("https://github.com/acme/skills/tree/main/skills/pdf", fetch);
    expect(files.map((f) => [f.path, Buffer.from(f.bytes).toString()])).toEqual([
      ["scripts/fill form.py", "skills/pdf/scripts/fill form.py"], ["SKILL.md", "skills/pdf/SKILL.md"],
    ]);
    expect(String(fetch.mock.calls[0]![0])).toBe("https://api.github.com/repos/acme/skills/git/trees/main?recursive=1");
    expect(fetch.mock.calls.map(([u]) => String(u))).toContain("https://raw.githubusercontent.com/acme/skills/main/skills/pdf/scripts/fill%20form.py");
  });

  it("tries a failed download again", async () => {
    const files = await fetchFolder("https://github.com/acme/skills/tree/main/skills/pdf", github({ failFirstRaw: true }));
    expect(files).toHaveLength(2);
  });

  it("refuses links, submodules, empty folders and folders over the limits before downloading", async () => {
    const url = "https://github.com/acme/skills/tree/main/skills/pdf";
    const tree = (...entries: object[]) => github({ tree: { truncated: false, tree: entries } });
    await expect(fetchFolder(url, tree(blob("skills/pdf/SKILL.md"), blob("skills/pdf/x", 5, "120000")))).rejects.toThrow("The folder has a symbolic link (x); a skill can't hold links.");
    await expect(fetchFolder(url, tree({ path: "skills/pdf/lib", type: "commit", mode: "160000" }))).rejects.toThrow(ValidationError);
    await expect(fetchFolder(url, tree(blob("other/SKILL.md")))).rejects.toThrow("That folder is empty or isn't in the repo.");
    await expect(fetchFolder(url, tree(blob("skills/pdf/big.bin", 1_000_001)))).rejects.toThrow("big.bin is over 1 MB; each file of a skill must be 1 MB or less.");
    const many = Array.from({ length: 101 }, (_, i) => blob(`skills/pdf/f${i}.md`));
    await expect(fetchFolder(url, tree(...many))).rejects.toThrow("A skill holds at most 100 files; that folder has 101.");
  });

  it("a missing repo, GitHub's rate limit and a cut-off tree are told apart", async () => {
    const url = "https://github.com/acme/skills/tree/main/skills/pdf";
    await expect(fetchFolder(url, github({ treeStatus: 404 }))).rejects.toThrow(new ValidationError("GitHub has no public repo or ref at that link."));
    await expect(fetchFolder(url, github({ treeStatus: 403 }))).rejects.toThrow(Upstream);
    await expect(fetchFolder(url, github({ tree: { truncated: true, tree: [] } }))).rejects.toThrow(ValidationError);
  });
});

describe("importFromGitHub", () => {
  it("makes a draft from the folder, for an owner or admin only", async () => {
    const send = vi.spyOn(docClient(), "send").mockResolvedValue({ Item: { role: "admin" } } as never);
    const ann = { userId: "u1", username: "ann" };
    const fetch = github();
    expect(await importFromGitHub(ann, "r", "https://github.com/acme/skills/tree/main/skills/pdf", fetch)).toMatchObject({ draftId: "d1" });
    expect(createDraft).toHaveBeenCalledWith(ann, "r", expect.arrayContaining([expect.objectContaining({ path: "SKILL.md" })]), "github");
    send.mockResolvedValue({ Item: { role: "member" } } as never);
    fetch.mockClear();
    await expect(importFromGitHub(ann, "r", "https://github.com/acme/skills/tree/main/skills/pdf", fetch)).rejects.toThrow(Forbidden);
    expect(fetch).not.toHaveBeenCalled();
    expect(send.mock.calls[0]![0]).toBeInstanceOf(GetCommand);
  });
});
