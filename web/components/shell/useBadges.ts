"use client";

import { useEffect, useRef, useState } from "react";
import { countMessage, countRead } from "@/lib/client/badges";
import { useLiveEvent } from "@/lib/client/LiveProvider";
import type { Chat, Message, RoomSummary, RoomView } from "@/lib/types";

/** `mentions` without the chats in `ids`, and without zero counts. */
const withoutOpen = (mentions: Record<string, number> | undefined, ids: string[]) =>
  Object.fromEntries(Object.entries(mentions ?? {}).filter(([id, n]) => n > 0 && !ids.includes(id)));

/**
 * The sidebar's unread and mention counts, and which rooms have mentions waiting. The room view and the room list
 * are the truth whenever they're fetched (on load, and after every `room.updated`); in between, live events keep the
 * counts moving. The open chat is read as it arrives, so it never holds a count; nor does the one a tap is opening.
 */
export function useBadges({ view, rooms, meId, openChatIds }: { view: RoomView; rooms: RoomSummary[]; meId: string; openChatIds: string[] }) {
  const roomId = view.room.roomId;
  const open = openChatIds.join(" ");
  const seen = (c: Chat): Chat => (openChatIds.includes(c.chatId) ? { ...c, unread: 0, mentions: 0 } : c);

  const [source, setSource] = useState({ chats: view.chats, threadMentions: view.threadMentions, rooms, open });
  const [chats, setChats] = useState(() => view.chats.map(seen));
  const [threadMentions, setThreadMentions] = useState(() => withoutOpen(view.threadMentions, openChatIds));
  const [mentionedRooms, setMentionedRooms] = useState(() => new Set(rooms.filter((r) => r.mentions > 0).map((r) => r.roomId)));
  // Adjusted during render rather than in an effect, so a fresh fetch never paints one frame of stale counts.
  if (source.chats !== view.chats || source.threadMentions !== view.threadMentions || source.rooms !== rooms || source.open !== open) {
    setSource({ chats: view.chats, threadMentions: view.threadMentions, rooms, open });
    setThreadMentions((m) => withoutOpen(source.threadMentions !== view.threadMentions ? view.threadMentions : m, openChatIds));
    setChats((list) => (source.chats !== view.chats ? view.chats : list).map(seen));
    if (source.rooms !== rooms) setMentionedRooms(new Set(rooms.filter((r) => r.mentions > 0).map((r) => r.roomId)));
  }

  const update = (chatId: string, change: (c: Chat) => Chat) =>
    setChats((list) => list.map((c) => (c.chatId === chatId ? seen(change(c)) : c)));

  // A thread isn't a sidebar chat, so only its mentions are counted; a repeat delivery is put right by the next fetch.
  const moveThreadMentions = (chatId: string, by: number) =>
    setThreadMentions((t) => withoutOpen({ ...t, [chatId]: (t[chatId] ?? 0) + by }, openChatIds));

  // Each message seen arriving here and not read yet, by chat and seq, with whether its mention of me is in a count.
  // Reactions and thread links arrive as `message.updated` too, so an update moves a count only when that changes.
  // A message from a fetch, or one already read, isn't tracked: the next fetch puts its count right.
  const unread = useRef(new Map<string, Map<number, boolean>>());
  const mentionsMe = (m: Message) => !m.copy && !m.deleted && m.authorId !== meId && (m.everyone || m.mentions.includes(meId));
  useEffect(() => {
    for (const chatId of open.split(" ")) unread.current.delete(chatId);
  }, [open]);

  useLiveEvent("message.new", ({ message: m }) => {
    if (m.roomId !== roomId) {
      if (m.authorId !== meId && (m.everyone || m.mentions.includes(meId))) setMentionedRooms((s) => new Set(s).add(m.roomId));
      return;
    }
    const chat = chats.find((c) => c.chatId === m.chatId);
    if (!openChatIds.includes(m.chatId)) {
      const seqs = unread.current.get(m.chatId) ?? new Map<number, boolean>();
      // A repeat delivery isn't counted again, so it mustn't overwrite what the first one counted.
      if (!seqs.has(m.seq)) seqs.set(m.seq, mentionsMe(m) && (!chat || countMessage(chat, m, meId).mentions > chat.mentions));
      unread.current.set(m.chatId, seqs);
    }
    if (chat) return update(m.chatId, (c) => ({ ...c, ...countMessage(c, m, meId) }));
    if (mentionsMe(m)) moveThreadMentions(m.chatId, 1);
  });
  useLiveEvent("message.updated", ({ message: m }) => {
    const seqs = unread.current.get(m.chatId);
    const wasCounted = seqs?.get(m.seq);
    if (m.roomId !== roomId || wasCounted === undefined || wasCounted === mentionsMe(m)) return;
    seqs!.set(m.seq, !wasCounted);
    const delta = wasCounted ? -1 : 1;
    if (chats.some((c) => c.chatId === m.chatId)) return update(m.chatId, (c) => ({ ...c, mentions: Math.max(0, c.mentions + delta) }));
    moveThreadMentions(m.chatId, delta);
  });
  useLiveEvent("read", (e) => {
    if (e.roomId !== roomId) return;
    unread.current.delete(e.chatId);
    update(e.chatId, (c) => ({ ...c, ...countRead(c, e.lastReadSeq) }));
    setThreadMentions((m) => withoutOpen(m, [e.chatId]));
  });

  const hasMentions = (id: string) => (id === roomId ? chats.some((c) => c.mentions > 0) || Object.keys(threadMentions).length > 0 : mentionedRooms.has(id));
  const setMuted = (chatId: string, muted: boolean) => update(chatId, (c) => ({ ...c, muted }));
  const setArchived = (chatId: string, archived: boolean) => update(chatId, (c) => ({ ...c, archived }));
  return { chats, threadMentions, hasMentions, setMuted, setArchived };
}
