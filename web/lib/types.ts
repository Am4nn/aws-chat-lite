export type Role = "owner" | "admin" | "member";

/** `isAdmin`: in the app's `admins` group, which curates the global skill library. */
export type Me = { userId: string; username: string; isCreator: boolean; isAdmin: boolean };

/** `mentions`: how many times I was mentioned there since I last read, across its chats. */
export type RoomSummary = { roomId: string; name: string; role: Role; mentions: number };

/**
 * `unread` and `mentions` are mine; a muted chat still counts them, it just doesn't badge unread. `archived`: read-only
 * and out of the sidebar's list, still readable by link and in search.
 */
export type Chat = { chatId: string; name: string; lastSeq: number; unread: number; mentions: number; muted: boolean; archived: boolean };

export type Member = { userId: string; username: string; role: Role; online: boolean; lastSeen?: string };

export type ApprovalMode = "ask" | "auto" | "bypass";

export type RoomView = {
  room: { roomId: string; name: string; ownerId: string; archived: boolean };
  me: { role: Role };
  chats: Chat[];
  members: Member[];
  threads: ThreadSummary[];
  /** My unread mentions per thread, for the threads that have any. */
  threadMentions: Record<string, number>;
  budget: Budget;
  defaultModel: ModelPick;
  models: ModelOption[];
  sandboxInternet: boolean;
  approvalMode: ApprovalMode;
  /** The built-in @agent first. */
  agents: Agent[];
  timeZone: string;
};

export type Reaction = "thumbs" | "heart" | "joy" | "tada" | "eyes" | "check";

export type Attachment = { key: string; name: string; size: number; type: string; url?: string };

export type Message = {
  roomId: string;
  chatId: string;
  seq: number;
  authorId: string;
  authorName: string;
  clientId?: string;
  text: string;
  createdAt: string;
  editedAt?: string;
  deleted?: "self" | "admin";
  replyTo?: { seq: number; authorName: string; excerpt: string };
  attachments: Attachment[];
  reactions: Partial<Record<Reaction, string[]>>;
  mentions: string[];
  everyone: boolean;
  threadRef?: { kind: "started"; threadId: string } | { kind: "delivered"; threads: { threadId: string }[] };
  /** The server's copy, in a thread, of a channel message whose mentions were counted on the original. */
  copy?: true;
  agentPost?: { threadId: string; number: number };
  agent?: { runId: string; status: RunEndStatus; reason?: string; steps: number; costMicros: number; ms: number; model: string; pick: ModelPick; firstSeq: number; images?: GeneratedImage[] };
  /** How many times the message has changed (edit, delete, reaction); absent until the first change. */
  v?: number;
};

export type LiveEvent =
  | { type: "message.new" | "message.updated"; message: Message }
  | { type: "typing"; roomId: string; chatId: string; userId: string; username: string }
  | { type: "presence"; userId: string; online: boolean; lastSeen: string }
  | { type: "read"; roomId: string; chatId: string; lastReadSeq: number }
  | { type: "room.updated"; roomId: string }
  | { type: "run.updated"; roomId: string; thread: ThreadSummary; lastSeq: number; budget: Budget }
  | { type: "thread.updated"; roomId: string; thread: ThreadSummary }
  | { type: "budget.updated"; roomId: string; budget: Budget }
  | { type: "files.updated"; roomId: string; files: RoomFile[]; deleted: string[] }
  | { type: "files.updated"; roomId: string; refetch: true }
  | { type: "agents.changed" | "memory.changed" | "schedules.changed"; roomId: string }
  | { type: "pong" };

export const isAdmin = (role: Role) => role === "owner" || role === "admin";

// Agent threads: mirrors services/src/threads/types.ts.
export type RunEndStatus = "done" | "stopped" | "failed" | "capped";
export type ThreadStatus = "idle" | "running" | "waiting" | RunEndStatus;

export type ThreadSummary = {
  roomId: string;
  threadId: string;
  number: number;
  name: string;
  agentId: string;
  status: ThreadStatus;
  rev: number;
  runId?: string;
  runFirstSeq?: number;
  startedAt?: string;
  endedAt?: string;
  /** Past this a run still marked running is dead. */
  deadAt?: string;
  steps: number;
  currentStep?: string;
  costMicros: number;
  /** The model the latest run answers on, once it has routed. */
  model?: string;
  summary?: string;
  approval?: { step: number; title: string; expiresAt: string };
  createdBy: string;
  lastActivityAt: string;
  archived: boolean;
  taint: TaintSource[];
};

// Model choice: mirrors services/src/models/catalog.ts and privacy.ts.
export type ModelPick = "auto" | "sonnet" | "haiku" | "opus" | "fable" | "deepseek-flash" | "deepseek-pro" | "fake";
export type ModelOption = { pick: ModelPick; id?: string; label: string; short: string; price: string; privateOk: boolean };
/** MCP output is recorded per server, as `mcp:<name>`. */
export type TaintSource = "attachment" | "github" | "sandbox" | "room" | `mcp:${string}`;

export type Budget = { spentMicros: number; capMicros: number; capRev: number; month: string; resetsAt: string };

export type Aspect = "1:1" | "3:4" | "4:3" | "9:16" | "16:9";
/** An image a run generated, saved at `path` in the room's files. */
export type GeneratedImage = { path: string; aspect: Aspect };

type RunEventBody =
  | { type: "run.started"; pick: ModelPick; startedBy: string; agentName: string }
  | { type: "routed"; model: string; by: "pick" | "default" | "auto" }
  | { type: "model.turn"; model: string; content: unknown; turn: number }
  | { type: "steer"; messageSeq: number; authorName: string; text: string; attachments?: Attachment[] }
  | { type: "text"; text: string; turn: number }
  | { type: "text.reset"; turn: number }
  | { type: "step.started"; step: number; call: { id: string; name: string; input: Record<string, unknown> }; detail: string }
  | { type: "step.finished"; step: number; output: string; ms: number; ok: boolean; sources?: Source[]; image?: GeneratedImage }
  | ({ type: "files.synced"; step: number } & FilesSynced)
  | { type: "approval.requested"; step: number; call: { id: string; name: string; input: Record<string, unknown> }; title: string; expiresAt: string }
  | { type: "approval.settled"; step: number; decision: Exclude<ApprovalStatus, "pending">; by?: string }
  | { type: "usage"; model: string; job: "route" | "name" | "run" | "sandbox" | "image"; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costMicros: number; ms?: number; step?: number }
  | { type: "helper.started"; step: number; agentId: string; agentName: string; task: string; model: string }
  | { type: "helper.finished"; step: number; status: RunEndStatus; summary: string; steps: number; ms: number; costMicros: number }
  | { type: "run.finished"; status: RunEndStatus; reason?: string; ms: number; steps: number; costMicros: number };

/** `lane` is absent (0) for the thread's own agent and n for the nth helper it delegated to. */
export type RunEvent = RunEventBody & { seq: number; at: string; lane?: number };

// Tools and approvals: mirrors services/src/threads/types.ts.
export type Source = { title: string; url: string };
export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "cancelled";
export type GitHubConnection = { installationId: number; account: string; repos: string[]; addedBy: string; addedAt: string };
export type Scope = "rooms:read" | "rooms:write";
export type McpToolInfo = { name: string; description: string; inputSchema: object; readOnly: boolean; destructive?: boolean };
export type McpConnection = {
  name: string;
  url: string;
  auth: "oauth" | "none";
  status: "connected" | "needs_auth";
  tools: McpToolInfo[];
  /** How many tools the server listed, before the snapshot was capped. */
  toolCount: number;
  toolsAt: string;
  addedBy: string;
  addedAt: string;
};
export type McpApp = { grantId: string; clientName: string; scopes: Scope[]; createdAt: string; lastUsedAt: string };
export type AuditKind = "asked" | "tool" | "approved" | "denied" | "expired" | "cancelled" | "connected" | "disconnected" | "timeout" | "mode" | "cap" | "skill";
export type AuditEntry = {
  id: string; at: string; actor: string; kind: AuditKind; threadNumber?: number; tool?: string; detail: string; agent?: string;
};

// Agents, memory and schedules: mirrors services/src/threads/types.ts.
export type ToolKind = "sandbox" | "web" | "github" | "mcp" | "images" | "room_read" | "room_post" | "room_agents" | "skills";
export type Delegates = "all" | string[];
export type AgentModel = ModelPick | "room";
export type Agent = {
  agentId: string; name: string; instructions: string; tools: ToolKind[]; model: AgentModel;
  builtIn: boolean; createdBy: string; createdByName: string; createdAt: string; updatedAt: string;
  madeBy?: { agentId: string; name: string };
  delegates?: Delegates;
};
export type MemoryEntry = {
  memoryId: string; text: string; private: boolean;
  source: { kind: "agent"; agent: string; threadNumber: number } | { kind: "member"; username: string };
  createdAt: string; updatedAt: string; updatedBy: string;
};
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type Cadence =
  | { kind: "hours"; every: 1 | 2 | 3 | 4 | 6 | 8 | 12; minute: number }
  | { kind: "daily" | "weekdays"; time: string }
  | { kind: "weekly"; day: Weekday; time: string };
export type Schedule = {
  scheduleId: string; agentId: string; title: string; prompt: string; cadence: Cadence; chatId: string;
  enabled: boolean; createdBy: string; createdByName: string; createdAt: string;
  /** For an enabled schedule only. */
  nextAt?: string;
  lastRun?: { at: string; threadNumber?: number; skipped?: string };
};

// Room files: mirrors services/src/workspace/types.ts.
export type FileAuthor = { kind: "member"; userId: string; name: string } | { kind: "thread"; threadId: string; number: number };
export type RoomFile = { path: string; size: number; contentType: string; v: number; updatedAt: string; updatedBy: FileAuthor };
/** A long list ends with an "…and N more" entry. */
export type FilesSynced = { written: string[]; deleted: string[]; notes: string[] };

// Skills: mirrors services/src/skills/model.ts.
export type SkillFile = { path: string; size: number; type: string; sha256: string };
export type SkillVersion = {
  skillId: string; version: number; files: SkillFile[]; createdBy: string; createdAt: string; approvedBy?: string; private?: boolean;
};
/** A room's view of one skill: its own, or an install of a global skill pinned at a version. `agents`: the agentIds granted it. */
export type RoomSkill = {
  name: string; skillId: string; source: "room" | "global"; pinned: number; latest: number;
  description: string; requires: ToolKind[]; agents: string[];
  /** The pinned version was drafted from a thread holding private content. */
  private?: boolean;
};
export type SkillVersionInfo = { version: number; createdBy: string; createdAt: string };
/** One skill's page: its versions, and the files of the version asked for (the pinned one by default). */
export type SkillDetail = { skill: RoomSkill; versions: SkillVersionInfo[]; files: SkillFile[] };
/** A skill folder waiting for an owner or admin to look through it: an uploaded zip or a GitHub import. */
export type SkillDraft = { draftId: string; files: SkillFile[]; name: string; description: string };

// The global skill library.
export type SkillMeta = {
  skillId: string; name: string; description: string; requires: ToolKind[]; scope: "room" | "global";
  roomId?: string; latest: number; createdBy: string; createdAt: string; deprecated?: boolean;
};
export type LibrarySkill = SkillMeta & { versions: SkillVersionInfo[] };
/** One library skill at one version: its files, with every version it has. */
export type LibrarySkillDetail = { skill: SkillMeta; versions: SkillVersionInfo[]; files: SkillFile[] };
/** `omitted`: too big to come with the diff; each side is read from its version's `/file` route. */
export type SkillDiffFile = { path: string; change: "added" | "removed" | "changed"; before?: string; after?: string; omitted?: true };
/**
 * A room skill version sent to the library, waiting for an admin. `globalName` and `globalLatest` are set when it is a
 * new version of a global skill this room published before; without them, a catalog skill of the same name is a clash
 * to rename.
 */
export type PublishRequest = {
  requestId: string; roomId: string; skillId: string; name: string; description: string; version: number;
  by: string; createdAt: string; files: SkillFile[]; globalName?: string; globalLatest?: number;
};
