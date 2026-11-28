// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Chat, RoomView } from "@/lib/types";
import { useBadges } from "./useBadges";

const handlers: Record<string, (e: unknown) => void> = {};
vi.mock("@/lib/client/LiveProvider", () => ({ useLiveEvent: (type: string, fn: (e: unknown) => void) => { handlers[type] = fn; } }));

const chat = (chatId: string, unread: number): Chat => ({ chatId, name: chatId, lastSeq: 0, unread, mentions: 0, muted: false, archived: false });
const ROOMS: never[] = [];
const view = { room: { roomId: "r1" }, chats: [chat("c1", 0), chat("c2", 4), chat("c3", 2)], threadMentions: { t1: 2 } } as unknown as RoomView;
const mention = (chatId: string) => ({ message: { roomId: "r1", chatId, seq: 3, authorId: "u2", mentions: ["u1"], everyone: false } });

describe("useBadges", () => {
  it("holds no count on the open chat, nor on the one a tap is opening", () => {
    const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: ["c1", "c2"] }));
    expect(result.current.chats.map((c) => c.unread)).toEqual([0, 0, 2]);
  });

  it("archives and unarchives a chat in place, before the server answers", () => {
    const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: ["c1"] }));
    act(() => result.current.setArchived("c3", true));
    expect(result.current.chats.find((c) => c.chatId === "c3")?.archived).toBe(true);
    act(() => result.current.setArchived("c3", false));
    expect(result.current.chats.find((c) => c.chatId === "c3")?.archived).toBe(false);
  });

  it("counts a thread's mentions until it is read, and the room has mentions meanwhile", () => {
    const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: [] }));
    expect(result.current.threadMentions).toEqual({ t1: 2 });
    expect(result.current.hasMentions("r1")).toBe(true);
    act(() => handlers["message.new"](mention("t2")));
    expect(result.current.threadMentions).toEqual({ t1: 2, t2: 1 });
    act(() => handlers.read({ roomId: "r1", chatId: "t1", lastReadSeq: 9 }));
    act(() => handlers.read({ roomId: "r1", chatId: "t2", lastReadSeq: 9 }));
    expect(result.current.threadMentions).toEqual({});
    expect(result.current.hasMentions("r1")).toBe(false);
  });

  it("counts no mention for a channel message's copy in a thread, which the server counted once on the original", () => {
    const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: [] }));
    act(() => handlers["message.new"]({ message: { ...mention("t2").message, copy: true } }));
    expect(result.current.threadMentions).toEqual({ t1: 2 });
  });

  it("holds no mention on the thread that is open", () => {
    const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: ["t1"] }));
    expect(result.current.threadMentions).toEqual({});
    act(() => handlers["message.new"](mention("t1")));
    expect(result.current.threadMentions).toEqual({});
  });

  describe("a message edited to add or drop a mention of me", () => {
    const edited = (chatId: string, mentions: string[], seq = 3) => ({ message: { ...mention(chatId).message, seq, mentions } });
    const counted = (result: { current: ReturnType<typeof useBadges> }, id: string) => result.current.chats.find((c) => c.chatId === id)?.mentions;

    it("counts it once on a chat I'm not in, and takes it back when the mention is removed", () => {
      const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: [] }));
      act(() => handlers["message.updated"](edited("c2", ["u1"], 5)));
      act(() => handlers["message.updated"](edited("c2", ["u1"], 5)));
      expect(counted(result, "c2")).toBe(1);
      act(() => handlers["message.updated"](edited("c2", [], 5)));
      expect(counted(result, "c2")).toBe(0);
      act(() => handlers["message.updated"](edited("c2", [], 5)));
      expect(counted(result, "c2")).toBe(0);
    });

    it("counts it on a thread, and never goes below none", () => {
      const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: [] }));
      act(() => handlers["message.updated"](edited("t2", ["u1"])));
      expect(result.current.threadMentions).toEqual({ t1: 2, t2: 1 });
      act(() => handlers["message.updated"](edited("t2", [])));
      expect(result.current.threadMentions).toEqual({ t1: 2 });
    });

    it("leaves a mention counted by a fetch alone when an unrelated edit arrives", () => {
      const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: [] }));
      act(() => handlers["message.updated"](edited("t1", [])));
      expect(result.current.threadMentions).toEqual({ t1: 2 });
    });

    it("forgets what was counted once the chat is read", () => {
      const { result } = renderHook(() => useBadges({ view, rooms: ROOMS, meId: "u1", openChatIds: [] }));
      act(() => handlers["message.updated"](edited("c2", ["u1"], 5)));
      act(() => handlers.read({ roomId: "r1", chatId: "c2", lastReadSeq: 9 }));
      act(() => handlers["message.updated"](edited("c2", [], 5)));
      expect(counted(result, "c2")).toBe(0);
    });
  });
});
