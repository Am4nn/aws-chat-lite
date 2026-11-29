import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunEvent } from "../threads/types.js";
import { gateOf, requestApproval, settleApproval } from "./approval.js";
import type { RoutedRun } from "./steps.js";

const fake = vi.hoisted(() => ({
  events: [] as RunEvent[], pushed: [] as unknown[], taint: [] as string[], archived: false, cancelled: [] as unknown[][], woken: [] as string[],
  room: {} as Record<string, unknown>, audited: [] as unknown[], opened: [] as Record<string, unknown>[],
}));

vi.mock("../approvals/repo.js", () => ({
  approvalsRepo: () => ({
    open: async (a: Record<string, unknown>) => (fake.opened.push(a), { ...a, status: "pending" }),
    cancel: async (...args: unknown[]) => (fake.cancelled.push(args), "cb"),
    settle: async () => ({ status: "approved", by: "bea", call: { id: "c1", name: "github_comment", input: {} }, title: "Comment?", requestedAt: "now" }),
  }),
}));
vi.mock("../audit/repo.js", () => ({ auditRepo: () => ({ record: async (_roomId: string, entry: unknown) => void fake.audited.push(entry) }) }));
vi.mock("./repo.js", () => ({
  runsRepo: () => ({
    allEvents: async () => fake.events,
    eventWriter: async () => ({
      append: async (body: object) => {
        const event = { ...body, seq: fake.events.length + 1, at: "now" } as RunEvent;
        fake.events.push(event);
        return event;
      },
    }),
    markWaiting: async () => ({ thread: null }),
    doneWaiting: async () => null,
  }),
}));
vi.mock("./notify.js", () => ({ notifyRun: async () => {} }));
vi.mock("../threads/repo.js", () => ({
  threadsRepo: () => ({
    threadById: async () => ({ taint: fake.taint }),
    participants: async (roomId: string, number: number) => (roomId === "R" && number === 7 ? ["u-aman", "u-bea"] : []),
  }),
}));
vi.mock("./steps.js", async (actual) => ({
  ...await actual<object>(), limitsReached: async () => null, models: () => ({ servedBy: () => "fake" }),
  roomConnections: async (roomId: string) => ({
    roomId, github: null, mcp: [], approvalTimeoutSec: 600, approvalMode: "ask", postCap: 10, sandboxInternet: false, ...fake.room,
  }),
}));
vi.mock("../push/enqueue.js", () => ({ enqueuePush: async (job: unknown) => void fake.pushed.push(job) }));
vi.mock("../approvals/decide.js", () => ({ wakeRun: async (callbackId: string) => void fake.woken.push(callbackId) }));
vi.mock("../rooms/repo.js", () => ({
  roomDirectory: async () => ({ chats: [{ chatId: "C1", name: "general", lastSeq: 1, archived: false }], threads: [], agents: [] }),
}));
vi.mock("../agents/repo.js", async () => {
  const { BUILT_IN } = await import("../agents/model.js");
  const scout = { ...BUILT_IN, agentId: "S", name: "scout", builtIn: false, tools: ["room_agents", "web"], delegates: "all", skills: ["pr-review"] };
  return { agentsRepo: () => ({ list: async () => [BUILT_IN, scout], byId: async () => scout }) };
});
// The tool itself is tested on its own; here it is only a call that asks.
vi.mock("../tools/skills/save.js", () => ({
  SKILL_SAVE: {
    spec: { name: "skill_save" }, kind: "skills", write: true, managersApprove: true,
    ask: () => "Add the skill notes to the room?", pinned: async () => ({ name: "notes", draftId: "d1" }),
  },
}));
vi.mock("../skills/repo.js", () => ({ skillsRepo: () => ({ listRoom: async () => [{ name: "pr-review" }] }) }));
vi.mock("../agents/kinds.js", () => ({ requireOffered: async () => {} }));
vi.mock("../budget/repo.js", () => ({ budgetRepo: () => ({ withArchived: async () => ({ archived: fake.archived }) }) }));

const run = { runId: "RUN", roomId: "R", threadId: "T", number: 7 } as RoutedRun;
const call = { id: "c1", name: "github_comment", input: { number: 1 } };
const gate = { timeoutSec: 600, title: "Comment on #1 in fake-org/playground?", input: { number: 1, repo: "fake-org/playground" } };

beforeEach(() => {
  fake.events = [];
  fake.pushed = [];
  fake.taint = [];
  fake.archived = false;
  fake.cancelled = [];
  fake.woken = [];
  fake.room = {};
  fake.audited = [];
  fake.opened = [];
});

describe("gateOf", () => {
  const drawing = { ...run, model: "claude-sonnet-5-5", agent: { tools: ["images"] } } as RoutedRun;
  const image = { id: "c2", name: "image_generate", input: { prompt: "the launch plan" } };

  it("lets an image go without asking in a clean thread", async () => {
    expect(await gateOf(drawing, image, [])).toEqual({ asks: false });
  });

  it("asks before an image in a private thread, as it would before a web call", async () => {
    fake.taint = ["attachment"];
    expect(await gateOf(drawing, image, [])).toEqual({
      asks: true, timeoutSec: 600, title: 'Send "the launch plan" to Gemini for an image?', input: image.input,
    });
    fake.taint = [];
    expect(await gateOf(drawing, image, ["sandbox"])).toMatchObject({ asks: true });
  });

  it("asks a helper lane's web call in Bypass once the thread read room chat", async () => {
    const helper = { ...run, model: "claude-sonnet-5-5", agent: { tools: ["web"] }, helper: { lane: 1, step: 2, task: "t", parent: "agent" } } as RoutedRun;
    const fetchCall = { id: "c3", name: "web_fetch", input: { url: "https://example.com/" } };
    fake.room = { approvalMode: "bypass" };
    expect(await gateOf(helper, fetchCall, [])).toEqual({ asks: false });
    fake.taint = ["room"];
    expect(await gateOf(helper, fetchCall, [])).toMatchObject({ asks: true, title: "Fetch https://example.com/?" });
  });

  it("asks before sandbox code while the sandbox reaches the internet in a thread that read room chat", async () => {
    const coding = { ...run, model: "claude-sonnet-5-5", agent: { tools: ["sandbox"] } } as RoutedRun;
    const code = { id: "c4", name: "sandbox_run", input: { language: "python", code: "print(1)" } };
    fake.taint = ["room"];
    expect(await gateOf(coding, code, [])).toEqual({ asks: false });
    fake.room = { sandboxInternet: true };
    expect(await gateOf(coding, code, [])).toEqual({
      asks: true, timeoutSec: 600, title: "Run python in the sandbox with internet access?", input: code.input,
    });
  });

  it("asks before a post from a private thread in Auto but not in Bypass, its whole text on the card", async () => {
    const posting = { ...run, model: "claude-sonnet-5-5", agent: { tools: ["room_post"] } } as RoutedRun;
    const text = `Release notes: ${"x".repeat(200)}`;
    const post = { id: "c6", name: "room_post", input: { chat: "general", text } };
    fake.room = { approvalMode: "auto" };
    fake.taint = ["room"];
    expect(await gateOf(posting, post, [])).toEqual({ asks: false });
    fake.taint = ["github"];
    fake.room = { approvalMode: "bypass" };
    expect(await gateOf(posting, post, [])).toEqual({ asks: false });
    fake.room = { approvalMode: "auto" };
    expect(await gateOf(posting, post, [])).toEqual({
      asks: true, timeoutSec: 600, title: `Post in #general: "${text.slice(0, 80)}"?`, input: { chat: "general", text },
    });
  });

  it("shows on an agent's setup card what the call will make, delegates and model spelled out", async () => {
    const making = { ...run, model: "claude-sonnet-5-5", agent: { agentId: "S", name: "scout", tools: ["room_agents"] } } as RoutedRun;
    const create = { id: "c7", name: "agent_create", input: { name: "helper", tools: ["web"] } };
    expect(await gateOf(making, create, [])).toEqual({
      asks: true, timeoutSec: 600, title: "Create @helper (web)?",
      input: { name: "helper", instructions: "", tools: ["web"], model: "room", delegates: "all" },
    });
  });

  it("asks for an owner's or admin's approval of an agent's setup that grants skills, in any mode", async () => {
    const making = { ...run, model: "claude-sonnet-5-5", agent: { agentId: "S", name: "scout", tools: ["room_agents"] } } as RoutedRun;
    fake.room = { approvalMode: "bypass" };
    const create = { id: "c9", name: "agent_create", input: { name: "helper", tools: ["web"], skills: ["pr-review"] } };
    expect(await gateOf(making, create, [])).toMatchObject({ asks: true, title: "Create @helper (web)?", managersOnly: true });
    expect(await gateOf(making, { ...create, input: { name: "helper", tools: ["web"] } }, [])).toEqual({ asks: false });
  });

  it("asks for an owner's or admin's approval of an agent's skill draft, in any mode", async () => {
    const drafting = { ...run, model: "claude-sonnet-5-5", agent: { tools: ["skills"] } } as RoutedRun;
    fake.room = { approvalMode: "bypass" };
    expect(await gateOf(drafting, { id: "c8", name: "skill_save", input: { name: "notes", files: {} } }, [])).toEqual({
      asks: true, timeoutSec: 600, title: "Add the skill notes to the room?", input: { name: "notes", draftId: "d1" }, managersOnly: true,
    });
  });

  it("names a GitHub read that has no approval title of its own by its tool", async () => {
    const reading = { ...run, model: "claude-sonnet-5-5", agent: { tools: ["github"] } } as RoutedRun;
    fake.room = { github: { installationId: 1, account: "fake-org", repos: ["fake-org/playground"], addedBy: "aman", addedAt: "now" } };
    fake.taint = ["room"];
    expect(await gateOf(reading, { id: "c5", name: "github_get", input: { number: 1 } }, [])).toMatchObject({
      asks: true, title: "Run github_get?", input: { number: 1, repo: "fake-org/playground" },
    });
  });
});

describe("requestApproval", () => {
  it("tells the thread's people once, the first time the approval is logged", async () => {
    await requestApproval(run, call, 3, gate, "cb");
    await requestApproval(run, call, 3, gate, "cb");
    expect(fake.events.filter((e) => e.type === "approval.requested")).toHaveLength(1);
    expect(fake.pushed).toEqual([{
      kind: "approval", roomId: "R", threadId: "T", number: 7, runId: "RUN", step: 3, title: gate.title, userIds: ["u-aman", "u-bea"],
    }]);
    expect(fake.woken).toEqual([]);
    expect(fake.opened[0]).not.toHaveProperty("managersOnly");
  });

  it("stores that only owners and admins may decide a call whose gate says so", async () => {
    await requestApproval(run, call, 3, { ...gate, managersOnly: true }, "cb");
    expect(fake.opened[0]).toMatchObject({ managersOnly: true });
  });

  it("wakes itself when the room was archived before it showed as waiting, which an archive's sweep would miss", async () => {
    fake.archived = true;
    await requestApproval(run, call, 3, gate, "cb");
    expect(fake.cancelled).toEqual([["RUN", 3, undefined]]);
    expect(fake.woken).toEqual(["cb"]);
  });
});

describe("settleApproval", () => {
  it("audits the decision in the name of the agent whose call it was", async () => {
    await settleApproval({ ...run, agent: { name: "scout" } } as RoutedRun, 3);
    expect(fake.audited).toEqual([expect.objectContaining({ kind: "approved", actor: "bea", tool: "github_comment", agent: "scout" })]);
  });
});
