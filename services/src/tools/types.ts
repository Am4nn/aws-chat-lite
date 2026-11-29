import type { User } from "../lib/auth.js";
import type { ToolSpec } from "../models/gateway.js";
import type { GitHubConnection, Source, ToolKind } from "../threads/types.js";

export type ToolKeys = {
  tavilyKey?: string; githubAppId?: string; githubAppSlug?: string; githubPrivateKey?: string; githubClientId?: string; githubClientSecret?: string;
};
export type Page = { url: string; status: number; contentType: string; body: string };
export type ToolResult = { ok: boolean; output: string; sources?: Source[] };
export type ToolEnv = {
  fetch: typeof fetch;
  fetchPage: (url: string) => Promise<Page>;
  keys: ToolKeys;
  github?: GitHubConnection;
  mcpCall: (target: { roomId: string; name: string }, tool: string, input: Record<string, unknown>) => Promise<ToolResult>;
  /**
   * The run and thread the call is made for, and the agent making it. `tainted`: the thread holds private content.
   * `postCap`: how many chat posts the room lets one run make.
   */
  room: {
    roomId: string; threadId: string; threadNumber: number; runId: string; agentId: string; agentName: string;
    tainted: boolean; postCap: number;
  };
  /** The member who approved the call; absent when it ran without asking. */
  approver?: User;
};

export type Tool = {
  spec: ToolSpec;
  kind: "github" | "mcp" | "memory" | "web" | "room_read" | "room_post" | "room_agents" | "skills";
  write: boolean;
  /** Deletes something, so it asks first in every approval mode. */
  destructive?: boolean;
  /**
   * Only the room's owner and admins may approve it, as only they may make the change by hand, so it asks in every
   * approval mode: always, or for the inputs a function picks.
   */
  managersApprove?: boolean | ((input: Record<string, unknown>) => boolean);
  /** The step row line. */
  detail(input: Record<string, unknown>): string;
  /** An error before any approval is asked, or null. */
  check?(input: Record<string, unknown>, env: ToolEnv): string | null | Promise<string | null>;
  /** The approval title, for a call that waits on one: in Ask every write, and a web call in a thread with private content. */
  ask?(input: Record<string, unknown>, env: ToolEnv): string;
  /**
   * The input a member approves, with what the call would fill in on its own spelled out, so the card shows all of
   * it; an approved call runs with this input. The call's own input when absent.
   */
  pinned?(input: Record<string, unknown>, env: ToolEnv): Promise<Record<string, unknown>>;
  run(input: Record<string, unknown>, env: ToolEnv): Promise<ToolResult>;
};
