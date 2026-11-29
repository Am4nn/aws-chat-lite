import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { NotFound } from "../lib/errors.js";
import { objects } from "../lib/s3.js";
import { SKILL_LIMITS } from "./model.js";
import { seedStarterSkills } from "./seed.js";

const library = {
  get: vi.fn(async (name: string): Promise<any> => { throw new NotFound(`No library skill is called ${name}.`); }),
  create: vi.fn(async (input: any, writeFiles: any) => { await writeFiles("g-new", 1); return { name: input.name }; }),
  addVersion: vi.fn(async (name: string, _input: any, writeFiles: any) => { await writeFiles("g1", 2); return { name, latest: 2 }; }),
};
vi.mock("./library.js", async (original) => ({ ...await original<object>(), libraryRepo: () => library }));
const versionFiles = vi.fn(async (..._args: unknown[]): Promise<any[]> => []);
vi.mock("./repo.js", async (original) => ({ ...await original<object>(), skillsRepo: () => ({ versionFiles }) }));

Object.assign(process.env, { TABLE_NAME: "t", AWS_REGION: "us-east-1", FILES_BUCKET: "files" });

const STARTER = fileURLToPath(new URL("../../../skills-starter", import.meta.url));
const sha = (path: string) => createHash("sha256").update(readFileSync(`${STARTER}/${path}`)).digest("hex");

let puts: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  puts = vi.spyOn(objects(), "send").mockResolvedValue({} as never) as never;
});
afterEach(() => vi.restoreAllMocks());

describe("seedStarterSkills", () => {
  it("creates each starter skill the library lacks, by chat-lite, with its files under v1", async () => {
    expect(await seedStarterSkills(STARTER)).toEqual(["csv-summary: created", "meeting-notes-to-tasks: created", "pr-review: created"]);
    const pr = library.create.mock.calls.map(([input]) => input).find((i) => i.name === "pr-review");
    expect(pr).toMatchObject({ createdBy: "chat-lite", requires: ["github"], description: expect.stringMatching(/^Review a GitHub pull request/) });
    expect(pr.files).toEqual([
      { path: "checklist.md", size: expect.any(Number), type: "text/markdown", sha256: sha("pr-review/checklist.md") },
      { path: "SKILL.md", size: expect.any(Number), type: "text/markdown", sha256: sha("pr-review/SKILL.md") },
    ]);
    const keys = puts.mock.calls.map(([c]: any) => c).filter((c: unknown) => c instanceof PutObjectCommand).map((c: any) => c.input.Key);
    expect(keys).toContain("skills/g-new/v1/scripts/summarize.py");
  });

  it("leaves an unchanged starter skill alone, and adds a version when its files changed", async () => {
    library.get.mockImplementation(async (name: string) => ({ name, skillId: "g1", latest: 1, createdBy: "chat-lite" }));
    versionFiles.mockImplementation(async () => [
      { path: "checklist.md", sha256: sha("pr-review/checklist.md") }, { path: "SKILL.md", sha256: sha("pr-review/SKILL.md") },
    ]);
    expect(await seedStarterSkills(STARTER)).toEqual(["csv-summary: v2", "meeting-notes-to-tasks: v2", "pr-review: unchanged"]);
    expect(library.create).not.toHaveBeenCalled();
  });

  it("never touches a library skill of the same name that admins approved", async () => {
    library.get.mockImplementation(async (name: string) => ({ name, skillId: "g1", latest: 1, createdBy: "ann" }));
    expect(await seedStarterSkills(STARTER)).toEqual([
      "csv-summary: left alone (a shared skill has the name)", "meeting-notes-to-tasks: left alone (a shared skill has the name)",
      "pr-review: left alone (a shared skill has the name)",
    ]);
    expect(puts).not.toHaveBeenCalled();
  });

  it("every starter skill fits the skill limits", async () => {
    library.get.mockImplementation(async (name: string) => { throw new NotFound(name); });
    await seedStarterSkills(STARTER);
    for (const [input] of library.create.mock.calls) {
      expect(input.description.length).toBeLessThanOrEqual(SKILL_LIMITS.descriptionMax);
      expect(input.files.length).toBeLessThanOrEqual(SKILL_LIMITS.files);
    }
  });
});
