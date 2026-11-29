// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { bff } from "./bff";
import { isMarkdown, isSkillName, missingTools, readSkillDraft, saveSkillDraft, splitFrontmatter, uploadSkillZip } from "./skills";

vi.mock("./bff", () => ({ bff: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(bff).mockReset();
  localStorage.clear();
});

describe("splitFrontmatter", () => {
  it("takes the frontmatter off the top of SKILL.md", () => {
    expect(splitFrontmatter("---\nname: pr-review\ndescription: Review a PR\n---\n\n# Steps\n")).toEqual({
      front: "name: pr-review\ndescription: Review a PR", body: "\n# Steps\n",
    });
  });
  it("leaves text without frontmatter alone", () => {
    expect(splitFrontmatter("# Notes\n---\n")).toEqual({ front: "", body: "# Notes\n---\n" });
  });
});

describe("file kinds", () => {
  it("knows markdown by its extension", () => {
    expect(isMarkdown("SKILL.md")).toBe(true);
    expect(isMarkdown("docs/Guide.MARKDOWN")).toBe(true);
    expect(isMarkdown("run.py")).toBe(false);
  });
});

describe("isSkillName", () => {
  it("takes the server's slug rule: runs of a-z and 0-9 joined by single dashes, up to 64", () => {
    for (const ok of ["pr-review", "a", "v2-notes", "x".repeat(64)]) expect(isSkillName(ok), ok).toBe(true);
    for (const bad of ["", "-a", "a-", "a--b", "A", "a_b", "x".repeat(65)]) expect(isSkillName(bad), bad).toBe(false);
  });
});

describe("missingTools", () => {
  it("is the required tools an agent doesn't have, in the skill's order", () => {
    expect(missingTools(["sandbox", "github", "web"], ["web"])).toEqual(["sandbox", "github"]);
    expect(missingTools([], ["web"])).toEqual([]);
  });
});

describe("skill drafts", () => {
  it("keeps unsaved edits per room and skill until cleared", () => {
    const draft = { base: 2, files: { "SKILL.md": "hi" }, folders: ["docs"] };
    saveSkillDraft("r1", "pr-review", draft);
    expect(readSkillDraft("r1", "pr-review")).toEqual(draft);
    expect(readSkillDraft("r1", "other")).toBeNull();
    expect(readSkillDraft("r2", "pr-review")).toBeNull();
    saveSkillDraft("r1", "pr-review", null);
    expect(readSkillDraft("r1", "pr-review")).toBeNull();
  });

  it("ignores storage that is blocked or holds something unreadable", () => {
    localStorage.setItem("skill-draft:r1:new", "{not json");
    expect(readSkillDraft("r1", undefined)).toBeNull();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(() => saveSkillDraft("r1", undefined, { base: 0, files: {}, folders: [] })).not.toThrow();
  });
});

describe("uploadSkillZip", () => {
  const zip = (name = "pr-review.zip", size = 2000) => new File([new Uint8Array(size)], name, { type: "application/zip" });

  it("sends the zip straight to S3 with a presigned POST, then has it checked into a draft", async () => {
    const draft = { draftId: "d1", files: [], name: "pr-review", description: "Review a PR" };
    vi.mocked(bff)
      .mockResolvedValueOnce({ url: "https://s3/bucket", fields: { key: "staging/skills/u1.zip", policy: "p" }, uploadId: "u1" })
      .mockResolvedValueOnce(draft);
    const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    await expect(uploadSkillZip("r1", zip())).resolves.toEqual(draft);
    expect(bff).toHaveBeenNthCalledWith(1, "/bff/api/rooms/r1/skills/uploads", { body: {} });
    const [url, init] = sent.mock.calls[0];
    expect(url).toBe("https://s3/bucket");
    const form = init!.body as FormData;
    expect([...form.keys()]).toEqual(["key", "policy", "file"]);
    expect(bff).toHaveBeenNthCalledWith(2, "/bff/api/rooms/r1/skills/uploads/u1", { body: {} });
  });

  it("refuses what isn't a zip, or is too big, before uploading anything", async () => {
    await expect(uploadSkillZip("r1", zip("notes.txt"))).rejects.toThrow("Pick a .zip file.");
    await expect(uploadSkillZip("r1", zip("big.zip", 5_000_001))).rejects.toThrow("big.zip is over 5 MB.");
    expect(bff).not.toHaveBeenCalled();
  });

  it("says so when S3 refuses the file", async () => {
    vi.mocked(bff).mockResolvedValueOnce({ url: "https://s3/bucket", fields: {}, uploadId: "u1" });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 403 }));
    await expect(uploadSkillZip("r1", zip())).rejects.toThrow("pr-review.zip didn't upload.");
  });
});
