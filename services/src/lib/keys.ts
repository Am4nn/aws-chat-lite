import { seqKey } from "../chat/model.js";
import { threadSk } from "../threads/model.js";

/** Single-table keys that more than one module reads or writes. */
export const roomKey = (roomId: string) => `ROOM#${roomId}`;

/** The room's own item: its name, owner, settings and counters. */
export const roomMetaKey = (roomId: string) => ({ pk: roomKey(roomId), sk: "META" });

export const memberKey = (roomId: string, userId: string) => ({ pk: roomKey(roomId), sk: `MEMBER#${userId}` });

/** A chat's message counter, in the chat's own partition next to its messages. */
export const counterKey = (chatId: string) => ({ pk: `CHAT#${chatId}`, sk: "META" });

export const messageKey = (chatId: string, seq: number) => ({ pk: `CHAT#${chatId}`, sk: seqKey(seq) });

/** A thread's item in the room partition, by its number, which carries its name and run status. */
export const threadKey = (roomId: string, number: number) => ({ pk: roomKey(roomId), sk: threadSk(number) });

/**
 * How many live agents, across all rooms, have this name. Sign-up reads it, so nobody takes a name an agent has, and
 * it is the only key sign-up may read.
 */
export const agentNameCountKey = (name: string) => ({ pk: `AGENTNAME#${name}`, sk: "META" });

/**
 * A username, lowercased, written at sign-up so no agent takes it: Cognito's names are case-sensitive and mentions
 * aren't, so `Goat` must keep `@goat` from any agent. It is the only key sign-up may write.
 */
export const usernameKey = (username: string) => ({ pk: `USERNAME#${username.toLowerCase()}`, sk: "META" });

export const runKey = (runId: string) => ({ pk: `RUN#${runId}`, sk: "META" });

/** A skill's identity and latest version; each version is an item of its own beside it, numbered for sorting. */
export const skillMetaKey = (skillId: string) => ({ pk: `SKILL#${skillId}`, sk: "META" });
export const skillVersionKey = (skillId: string, version: number) => ({ pk: `SKILL#${skillId}`, sk: `VER#${String(version).padStart(6, "0")}` });

/** A skill in a room, by its name, which the key keeps unique in the room. */
export const roomSkillKey = (roomId: string, name: string) => ({ pk: roomKey(roomId), sk: `SKILL#${name}` });

export const skillDraftKey = (draftId: string) => ({ pk: `SKILLDRAFT#${draftId}`, sk: "META" });

export const agentKey = (roomId: string, agentId: string) => ({ pk: roomKey(roomId), sk: `AGENT#${agentId}` });

/** The global library's name index, which keeps global names unique. */
export const globalSkillNameKey = (name: string) => ({ pk: `GLOBALSKILL#${name}`, sk: "META" });

/** The global library's catalog: one small partition, so browsing it is one Query. */
export const GLOBAL_SKILLS = "GLOBALSKILLS";
export const catalogKey = (name: string) => ({ pk: GLOBAL_SKILLS, sk: `SKILL#${name}` });

/** The admins' queue of requests to share a room skill to the library, oldest first. */
export const PUBLISH_REQUESTS = "PUBLISHREQ";
export const publishRequestKey = (createdAt: string, requestId: string) => ({ pk: PUBLISH_REQUESTS, sk: `${createdAt}#${requestId}` });
