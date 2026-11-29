import { expect, it, vi } from "vitest";
import { BUILT_IN } from "../agents/model.js";
import type { RoomSkill } from "../skills/model.js";
import type { Agent } from "../threads/types.js";
import type { SkillVersions } from "./skills.js";
import { load } from "./steps.js";

const agent = (agentId: string, over: Partial<Agent> = {}): Agent => ({ ...BUILT_IN, agentId, name: agentId.toLowerCase(), builtIn: false, ...over });
const fake = vi.hoisted(() => ({
  agents: [] as Agent[], granted: [] as RoomSkill[], stored: undefined as SkillVersions | undefined, grantedFor: [] as string[],
}));
vi.mock("./repo.js", () => ({
  runsRepo: () => ({
    getRun: async () => ({ runId: "RUN", roomId: "R", threadId: "T", agentId: "S", status: "running" }),
    fixSkills: async (_runId: string, versions: SkillVersions) => (fake.stored ??= versions),
  }),
}));
vi.mock("../threads/repo.js", () => ({ threadsRepo: () => ({ threadById: async () => ({ name: "ideas" }) }) }));
vi.mock("../agents/repo.js", () => ({
  agentsRepo: () => ({ byId: async (_r: string, id: string) => fake.agents.find((a) => a.agentId === id) ?? null, list: async () => fake.agents }),
}));
vi.mock("../skills/repo.js", () => ({
  skillsRepo: () => ({ grantedTo: async (_roomId: string, agentId: string) => (fake.grantedFor.push(agentId), fake.granted) }),
}));

const roomSkill = (name: string, pinned: number): RoomSkill => ({
  name, skillId: `id-${name}`, source: "room", pinned, latest: pinned, description: `About ${name}`, requires: [], agents: ["S"],
});

it("offers a run only the agents its agent may delegate to", async () => {
  fake.agents = [BUILT_IN, agent("A1"), agent("A2"), agent("S", { delegates: ["A1"] })];
  expect((await load("RUN"))!.others.map((o) => o.agentId)).toEqual(["A1"]);
  fake.agents = [BUILT_IN, agent("A1"), agent("S")];
  expect((await load("RUN"))!.others.map((o) => o.agentId)).toEqual(["agent", "A1"]);
});

it("fixes the versions of its agent's skills on the run, and a retried start keeps the versions fixed first", async () => {
  fake.agents = [agent("S")];
  fake.stored = undefined;
  fake.grantedFor = [];
  fake.granted = [roomSkill("pr-review", 2)];
  const first = (await load("RUN"))!;
  expect(fake.grantedFor).toEqual(["S"]);
  expect(first.run.skillVersions).toEqual({ "pr-review": { skillId: "id-pr-review", version: 2, description: "About pr-review", requires: [] } });
  expect(first.skills).toEqual([{ name: "pr-review", skillId: "id-pr-review", version: 2, description: "About pr-review", requires: [] }]);

  fake.granted = [roomSkill("pr-review", 3), roomSkill("late", 1)];
  const retried = (await load("RUN"))!;
  expect(retried.run.skillVersions).toEqual(first.run.skillVersions);
  expect(retried.skills.map((s) => [s.name, s.version])).toEqual([["pr-review", 2]]);
});
