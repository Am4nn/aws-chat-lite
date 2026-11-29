import { beforeEach, describe, expect, it, vi } from "vitest";
import { Forbidden, Gone, NotFound, ValidationError } from "../lib/errors.js";
import type { RoomSkill } from "./model.js";
import { installsRepo } from "./installs.js";

const repo = {
  get: vi.fn(async (_roomId: string, _name: string): Promise<RoomSkill | null> => null),
  install: vi.fn(async (_u: unknown, _r: string, _g: unknown, pinned: number, name: string, agentIds: string[]): Promise<RoomSkill> => (
    { ...installed, name, pinned, agents: agentIds }
  )),
  update: vi.fn(async (..._args: unknown[]) => {}),
};
const requireManager = vi.fn(async (..._args: unknown[]) => {});
vi.mock("./repo.js", () => ({ skillsRepo: () => repo, requireManager: (...args: unknown[]) => requireManager(...args) }));
const library = { get: vi.fn(async (_name: string): Promise<Record<string, unknown>> => catalog) };
vi.mock("./library.js", async (original) => ({ ...await original<object>(), libraryRepo: () => library }));
const diffVersions = vi.fn(async (..._args: unknown[]) => [{ path: "SKILL.md", change: "changed" }]);
vi.mock("./diff.js", () => ({ diffVersions: (...args: unknown[]) => diffVersions(...args) }));
vi.mock("../rooms/membership.js", () => ({ requireMember: async () => "member" }));

beforeEach(() => vi.clearAllMocks());

const ann = { userId: "u1", username: "ann" };
const catalog = { skillId: "g1", name: "pr-review", description: "Review a PR.", requires: ["github"], scope: "global", latest: 3, versions: [] };
const installed: RoomSkill = { name: "review", skillId: "g1", source: "global", pinned: 1, latest: 3, description: "Review a PR.", requires: [], agents: [] };

describe("install", () => {
  it("pins the chosen version under the room's name for it, granted to the ticked agents in the same write", async () => {
    const skill = await installsRepo().install(ann, "r", { name: "pr-review", version: 2, asName: "review", agentIds: ["a1"] });
    expect(repo.install).toHaveBeenCalledWith(ann, "r", catalog, 2, "review", ["a1"]);
    expect(skill).toMatchObject({ name: "review", pinned: 2, agents: ["a1"] });
  });

  it("defaults to the latest version under its own name, and grants no agent unless ticked", async () => {
    await installsRepo().install(ann, "r", { name: "pr-review" });
    expect(repo.install).toHaveBeenCalledWith(ann, "r", catalog, 3, "pr-review", []);
  });

  it("refuses deprecated skills and bad input", async () => {
    library.get.mockResolvedValueOnce({ ...catalog, deprecated: true });
    await expect(installsRepo().install(ann, "r", { name: "pr-review" })).rejects.toThrow(Gone);
    await expect(installsRepo().install(ann, "r", { name: "pr-review", agentIds: "a1" })).rejects.toThrow(ValidationError);
    await expect(installsRepo().install(ann, "r", { name: "pr-review", asName: "Bad Name" })).rejects.toThrow(ValidationError);
    await expect(installsRepo().install(ann, "r", { name: "pr-review", version: 9 })).rejects.toThrow(ValidationError);
    expect(repo.install).not.toHaveBeenCalled();
  });
});

describe("update", () => {
  it("re-pins an installed skill to a version the library has", async () => {
    repo.get.mockResolvedValue(installed);
    await installsRepo().update(ann, "r", "review", 3);
    expect(repo.update).toHaveBeenCalledWith(ann, "r", "review", 3);
    await expect(installsRepo().update(ann, "r", "review", 9)).rejects.toThrow(ValidationError);
    repo.get.mockResolvedValue(null);
    await expect(installsRepo().update(ann, "r", "nope", 2)).rejects.toThrow(NotFound);
  });

  it("refuses a member before looking the skill up, so a refusal never tells whether it exists", async () => {
    requireManager.mockRejectedValueOnce(new Forbidden("Only the room's owner and admins can change its skills."));
    await expect(installsRepo().update(ann, "r", "nope", 2)).rejects.toThrow(Forbidden);
    expect(repo.get).not.toHaveBeenCalled();
  });
});

describe("diff", () => {
  it("any member compares two versions of a room skill, from the pinned one to the latest by default", async () => {
    repo.get.mockResolvedValue(installed);
    expect(await installsRepo().diff(ann, "r", "review", undefined, undefined)).toEqual([{ path: "SKILL.md", change: "changed" }]);
    expect(diffVersions).toHaveBeenLastCalledWith({ skillId: "g1", version: 1 }, { skillId: "g1", version: 3 });
    await installsRepo().diff(ann, "r", "review", "2", "1");
    expect(diffVersions).toHaveBeenLastCalledWith({ skillId: "g1", version: 2 }, { skillId: "g1", version: 1 });
  });
});
