import type { Role } from "../rooms/access.js";
import { ValidationError } from "../lib/errors.js";
import type { ModelPick } from "../models/catalog.js";
import type { GeneratedImage, RunEndStatus } from "../threads/types.js";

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
  /**
   * Set on a people-chat message that started a thread (its card) or was delivered into up to three (a chip each).
   * Each `seq` is the message's copy in that thread, which a deletion also removes; a schedule's card has none, since
   * its thread opens with the schedule's prompt rather than the card.
   */
  threadRef?: { kind: "started"; threadId: string; seq?: number } | { kind: "delivered"; threads: { threadId: string; seq: number }[] };
  /**
   * Set on the server's copy of a people-chat message in a thread it was delivered to or started. Its mentions still
   * mark it for the people named, but were counted (and sounded) once, on the original.
   */
  copy?: true;
  /** Set on a message an agent posted into a chat from a thread. */
  agentPost?: { threadId: string; number: number };
  /** Set on an agent's answer (`authorId: "agent"`): how the run that wrote it ended. */
  agent?: {
    runId: string; status: RunEndStatus; reason?: string; steps: number; costMicros: number; ms: number;
    /** The model id that answered, and the pick it answered for. */
    model: string; pick: ModelPick; firstSeq: number;
    /** Every image the run made, in step order. */
    images?: GeneratedImage[];
  };
  /** How many times the message has changed (edit, delete, reaction); absent until the first change. */
  v?: number;
};
/**
 * One line of a chat's transcript, as an MCP client or an agent reads it. An agent's post into a chat is marked, so it
 * isn't taken for a person's message; a thread's own answers (also authored `agent`) are not posts and stay unmarked.
 */
export function transcriptLine(m: Message): string {
  const files = m.attachments.length ? ` [${m.attachments.length} file${m.attachments.length === 1 ? "" : "s"}]` : "";
  const author = m.agentPost ? `${m.authorName} (agent)` : m.authorName;
  return `[${m.seq}] ${author} · ${m.createdAt}: ${m.deleted ? "(deleted)" : m.text}${files}`;
}

/**
 * The server posts an agent's answers and posts as `agent` and a schedule's cards as `schedule`; a person's id is their
 * Cognito sub, so it is never either.
 */
const PSEUDO_AUTHORS = new Set(["agent", "schedule"]);
export const byPerson = (m: { authorId: string }) => !PSEUDO_AUTHORS.has(m.authorId);

/** `textLower` backs search; it never leaves the server. */
export type StoredMessage = Message & { textLower: string };

export const REACTIONS: readonly Reaction[] = ["thumbs", "heart", "joy", "tada", "eyes", "check"];
export const EDIT_WINDOW_SEC = 900;
const MAX_TEXT = 4000;
export const MAX_ATTACHMENTS = 5;
export const MAX_FILE_BYTES = 10_485_760;
export const RATE_PER_MIN = 30;
export const CHANGES_PER_MIN = 60;
export const PAGE = 50;

const MAX_NAME = 200;
const MAX_TYPE = 100;
const EXCERPT_LENGTH = 140;

/** The highest seq the 10-digit sort key can hold. */
export const LAST_SEQ = 9_999_999_999;

const padded = (seq: number) => String(seq).padStart(10, "0");

/** Zero-padded so DynamoDB's string sort order matches numeric order. */
export function seqKey(seq: number): string {
  return `MSG#${padded(seq)}`;
}

/** An earlier text of message `seq`, replaced at `editedAt`. */
export function versionKey(seq: number, editedAt: string): string {
  return `VER#${padded(seq)}#${editedAt}`;
}

/** A message number from a client: a whole number that fits the sort key. */
export function seqNumber(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0 || raw > LAST_SEQ) {
    throw new ValidationError("seq must be a whole number.");
  }
  return raw;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** An id from a client (room, chat or client id): a short plain token, safe in a key or a path. */
export function idOf(raw: unknown, name: string): string {
  if (typeof raw !== "string" || !ID.test(raw)) throw new ValidationError(`${name} is missing or invalid.`);
  return raw;
}

export function messageText(raw: unknown): string {
  if (typeof raw !== "string") throw new ValidationError("text must be a string");
  const text = raw.trim();
  if (text.length > MAX_TEXT) throw new ValidationError(`text must be at most ${MAX_TEXT} characters`);
  return text;
}

type Authored = { authorId: string; createdAt: string; deleted?: "self" | "admin" };

function withinWindow(msg: Authored, nowMs: number): boolean {
  return nowMs - Date.parse(msg.createdAt) <= EDIT_WINDOW_SEC * 1000;
}

export function canEdit(msg: Authored, userId: string, nowMs: number): boolean {
  return !msg.deleted && msg.authorId === userId && withinWindow(msg, nowMs);
}

export function deleteMode(msg: Authored, userId: string, role: Role, nowMs: number): "self" | "admin" | null {
  if (msg.authorId === userId && withinWindow(msg, nowMs)) return "self";
  return role === "owner" || role === "admin" ? "admin" : null;
}

/** Cut by code point, not UTF-16 unit, so an emoji at the cut is never split into half a surrogate pair. */
export function excerpt(text: string): string {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  return chars.length > EXCERPT_LENGTH ? `${chars.slice(0, EXCERPT_LENGTH).join("")}…` : chars.join("");
}

/** A deleted message keeps its text and files in the table; readers get neither. */
export function forReaders({ textLower: _textLower, ...stored }: StoredMessage): Message {
  const message = { ...stored, threadRef: threadRefOf(stored.threadRef) };
  return message.deleted ? { ...message, text: "", attachments: [] } : message;
}

/**
 * Before a message could go to several threads, a delivery was stored as one thread's `{ kind, threadId, seq }`.
 * Those items stay in the table, so they are read as a one-thread list.
 */
export function threadRefOf(raw: unknown): Message["threadRef"] {
  const ref = raw as Message["threadRef"] | { kind: "delivered"; threadId: string; seq: number } | undefined;
  return ref?.kind === "delivered" && "threadId" in ref ? { kind: "delivered", threads: [{ threadId: ref.threadId, seq: ref.seq }] } : ref;
}

export function validAttachment(a: unknown, roomId: string, userId: string): Attachment {
  const { key, name, size, type } = (a ?? {}) as Record<string, unknown>;
  if (
    typeof key !== "string" ||
    !key.startsWith(`rooms/${roomId}/${userId}/`) ||
    typeof name !== "string" ||
    name.length < 1 ||
    name.length > MAX_NAME ||
    typeof size !== "number" ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > MAX_FILE_BYTES ||
    typeof type !== "string" ||
    type.length < 1 ||
    type.length > MAX_TYPE
  ) {
    throw new ValidationError("invalid attachment");
  }
  return { key, name, size, type };
}
