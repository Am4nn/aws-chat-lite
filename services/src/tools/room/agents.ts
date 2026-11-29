import { requireOffered } from "../../agents/kinds.js";
import { KINDS, agentModel, agentName, canAgentEdit, grantRefusal, instructionsText, skillList, toolKinds } from "../../agents/model.js";
import { agentsRepo, type AgentInput } from "../../agents/repo.js";
import { Forbidden, NotFound, ValidationError } from "../../lib/errors.js";
import { skillsRepo } from "../../skills/repo.js";
import type { Agent, Delegates } from "../../threads/types.js";
import { answer, refusal } from "../answer.js";
import type { Tool, ToolEnv } from "../types.js";

type Creator = Parameters<typeof grantRefusal>[0];

const stage = () => process.env.STAGE ?? "";
const nameOf = (raw: unknown) => String(raw ?? "").trim().replace(/^@/, "").toLowerCase();
const noSuchAgent = (name: string) => `There's no @${name} in this room.`;

/**
 * The agents the model named, as ids, or "all" as an approval card spells out a creator's own "all". Only the room's
 * live agents can be named.
 */
function delegatesOf(raw: unknown, agents: Agent[]): Delegates {
  if (raw === "all") return "all";
  if (!Array.isArray(raw)) throw new ValidationError("delegates is a list of agent names.");
  return [...new Set(raw.map((n) => {
    const found = agents.find((a) => a.name === nameOf(n));
    if (!found) throw new ValidationError(noSuchAgent(nameOf(n)));
    return found.agentId;
  }))];
}

/**
 * A new agent hands work to the same agents as the one making it unless it says otherwise: those still in the room,
 * since the creator's stored list keeps agents deleted since.
 */
const newAgent = (input: Record<string, unknown>, agents: Agent[], creator: Creator): AgentInput => ({
  name: agentName(input.name), instructions: instructionsText(input.instructions), tools: toolKinds(input.tools),
  model: agentModel(input.model, stage()),
  delegates: input.delegates !== undefined ? delegatesOf(input.delegates, agents)
    : creator.delegates === "all" ? "all" : creator.delegates.filter((id) => agents.some((a) => a.agentId === id)),
  ...(input.skills !== undefined && { skills: skillList(input.skills) }),
});

const changes = (input: Record<string, unknown>, agents: Agent[]): Partial<AgentInput> => ({
  ...(input.name !== undefined && { name: agentName(input.name) }),
  ...(input.instructions !== undefined && { instructions: instructionsText(input.instructions) }),
  ...(input.tools !== undefined && { tools: toolKinds(input.tools) }),
  ...(input.model !== undefined && { model: agentModel(input.model, stage()) }),
  ...(input.delegates !== undefined && { delegates: delegatesOf(input.delegates, agents) }),
  ...(input.skills !== undefined && { skills: skillList(input.skills) }),
});

/**
 * The agent making the call as it is stored now, not the copy its run started with: an admin may have taken a kind
 * from it while a member's approval card waited, and it gives only what it has when the call runs.
 */
async function creatorNow(env: ToolEnv): Promise<Creator> {
  const creator = await agentsRepo().byId(env.room.roomId, env.room.agentId);
  if (!creator || creator.deleted) throw new NotFound(`@${env.room.agentName} was deleted, so it can't set up agents.`);
  return { name: creator.name, tools: creator.tools, delegates: creator.delegates ?? "all", skills: creator.skills ?? [] };
}

/** The model is free: the room's budget caps what any model costs. */
function overBound(creator: Creator, asked: Pick<AgentInput, "tools" | "delegates" | "skills">, agents: Agent[]): string | null {
  const names = (id: string) => agents.find((a) => a.agentId === id)?.name ?? id;
  return grantRefusal(creator, { tools: asked.tools, delegates: asked.delegates ?? [], skills: asked.skills }, names);
}

/**
 * Only the room's own skills can be given: one deleted since the creator was granted it is gone. The write checks
 * again, for a skill deleted after this read.
 */
async function requireSkills(roomId: string, names: string[] = []): Promise<void> {
  if (!names.length) return;
  const skills = await skillsRepo().listRoom(roomId);
  const missing = names.find((n) => !skills.some((s) => s.name === n));
  if (missing) throw new ValidationError(`There's no skill ${missing} in this room.`);
}

/** Fields as a member reads them on the card, delegates by name, in the form the call reads back to the same fields. */
const shown = (fields: Partial<AgentInput>, agents: Agent[]) => ({
  ...fields,
  ...(Array.isArray(fields.delegates) && { delegates: fields.delegates.map((id) => agents.find((a) => a.agentId === id)?.name ?? id) }),
});

/** A skill reaches an agent only by an owner's or admin's choice, so an agent's setup that grants one waits for theirs. */
const grantsSkills = (input: Record<string, unknown>) => Array.isArray(input.skills) && input.skills.length > 0;

function requireManagerApproval(input: Record<string, unknown>, env: ToolEnv) {
  if (grantsSkills(input) && !env.approver) throw new Forbidden("Giving an agent skills needs an owner's or admin's approval.");
}

const kindsOf = (input: Record<string, unknown>) => (Array.isArray(input.tools) ? input.tools.map(String) : []);

const AGENT_FIELDS = {
  instructions: { type: "string", description: "Its role and how it works; the first line is what other agents read about it." },
  tools: { type: "array", items: { type: "string", enum: KINDS }, description: "Its tool kinds, only ones you have yourself." },
  model: { type: "string", description: "A model pick, or room for the room's default." },
  delegates: { type: "array", items: { type: "string" }, description: "Names of the agents it may hand work to, only ones you may hand work to." },
  skills: { type: "array", items: { type: "string" }, description: "Names of the room skills it may use, only ones you have yourself." },
};

/**
 * An agent sets up agents in its own room, never more capable than itself: the kinds and delegates it gives are ones
 * it has, so "Manage agents" passes on only from an agent that has it. So are the skills: room skills an owner or admin
 * granted it, so every skill an agent holds goes back to their choice, and a call that grants any waits for an owner's
 * or admin's approval in every mode. It edits only the agents it made. The agent it
 * makes records it as the maker and the member who approved it, if any, as its owner.
 */
export const AGENT_TOOLS: Tool[] = [
  {
    spec: {
      name: "agent_create",
      description: "Create an agent in this room. It can have only the tools, delegates and skills you have yourself; if it "
        + "needs more, tell people what to add by hand. It hands work to the agents you do unless you list others, and has "
        + "no skills unless you list them.",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string", description: "Its @name: a-z, 0-9 and dashes." }, ...AGENT_FIELDS },
        required: ["name", "tools"],
      },
    },
    kind: "room_agents",
    write: true,
    managersApprove: grantsSkills,
    detail: (input) => `@${nameOf(input.name)}`,
    check: (input, env) => refusal(async () => {
      const [creator, agents] = await Promise.all([creatorNow(env), agentsRepo().list(env.room.roomId)]);
      const asked = newAgent(input, agents, creator);
      await requireSkills(env.room.roomId, asked.skills);
      const over = overBound(creator, asked, agents);
      if (over) return over;
      await requireOffered(env.room.roomId, asked.tools);
      return null;
    }),
    ask: (input) => `Create @${nameOf(input.name)} (${kindsOf(input).join(", ") || "no tools"})?`,
    pinned: async (input, env) => {
      const [creator, agents] = await Promise.all([creatorNow(env), agentsRepo().list(env.room.roomId)]);
      return shown(newAgent(input, agents, creator), agents);
    },
    run: (input, env) => answer(async () => {
      requireManagerApproval(input, env);
      const { roomId, agentId, agentName: name } = env.room;
      const [creator, agents] = await Promise.all([creatorNow(env), agentsRepo().list(roomId)]);
      const fields = newAgent(input, agents, creator);
      const made = await agentsRepo().createByAgent(roomId, fields, { agentId, name }, env.approver);
      return `Created @${made.name}.`;
    }),
  },
  {
    spec: {
      name: "agent_edit",
      description: "Change an agent you created in this room: give only the fields that change. It can have only the "
        + "tools, delegates and skills you have yourself.",
      inputSchema: {
        type: "object",
        properties: {
          agent: { type: "string", description: "The @name of the agent to change." },
          name: { type: "string", description: "A new @name." }, ...AGENT_FIELDS,
        },
        required: ["agent"],
      },
    },
    kind: "room_agents",
    write: true,
    managersApprove: grantsSkills,
    detail: (input) => `@${nameOf(input.agent)}`,
    check: (input, env) => refusal(async () => {
      const [creator, agents] = await Promise.all([creatorNow(env), agentsRepo().list(env.room.roomId)]);
      const target = agents.find((a) => a.name === nameOf(input.agent));
      if (!target) return noSuchAgent(nameOf(input.agent));
      const patch = changes(input, agents);
      await requireSkills(env.room.roomId, patch.skills);
      const over = overBound(creator, { tools: patch.tools ?? [], delegates: patch.delegates ?? [], skills: patch.skills }, agents);
      if (over) return over;
      if (!canAgentEdit(target, env.room.agentId)) return `@${env.room.agentName} can edit only the agents it created, never itself.`;
      if (patch.tools) await requireOffered(env.room.roomId, patch.tools, target.tools);
      return null;
    }),
    ask: (input) => `Change @${nameOf(input.agent)}?`,
    pinned: async (input, env) => {
      const agents = await agentsRepo().list(env.room.roomId);
      return { agent: nameOf(input.agent), ...shown(changes(input, agents), agents) };
    },
    run: (input, env) => answer(async () => {
      requireManagerApproval(input, env);
      const { roomId, agentId } = env.room;
      const agents = await agentsRepo().list(roomId);
      const target = agents.find((a) => a.name === nameOf(input.agent));
      if (!target) throw new NotFound(noSuchAgent(nameOf(input.agent)));
      const changed = await agentsRepo().updateByAgent(roomId, target.agentId, changes(input, agents), agentId);
      return `Changed @${changed.name}.`;
    }),
  },
];
