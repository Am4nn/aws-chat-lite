"use client";

import { useRef, useState } from "react";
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
  const countThreadMention = (chatId: string) =>
    setThreadMentions((m) => (openChatIds.includes(chatId) ? m : { ...m, [chatId]: (m[chatId] ?? 0) + 1 }));

  // The messages whose mention of me is in a count, so an edit that adds or drops one moves the count by exactly one.
  // A mention counted by a fetch isn't known here; dropping that one waits for the next fetch.
  const counted = useRef(new Set<string>());
  const mentionsMe = (m: Message) => !m.copy && !m.deleted && m.authorId !== meId && (m.everyone || m.mentions.includes(meId));

  useLiveEvent("message.new", ({ message: m }) => {
    const key = `${m.chatId}:${m.seq}`;
    if (m.roomId === roomId && !chats.some((c) => c.chatId === m.chatId)) {
      if (mentionsMe(m)) {
        counted.current.add(key);
        countThreadMention(m.chatId);
      }
      return;
    }
    if (m.roomId === roomId) {
      if (mentionsMe(m)) counted.current.add(key);
      return update(m.chatId, (c) => ({ ...c, ...countMessage(c, m, meId) }));
    }
    if (m.authorId !== meId && (m.everyone || m.mentions.includes(meId))) setMentionedRooms((s) => new Set(s).add(m.roomId));
  });
  useLiveEvent("message.updated", ({ message: m }) => {
    const key = `${m.chatId}:${m.seq}`;
    if (m.roomId !== roomId || mentionsMe(m) === counted.current.has(key)) return;
    const delta = mentionsMe(m) ? 1 : -1;
    if (delta > 0) counted.current.add(key);
    else counted.current.delete(key);
    if (chats.some((c) => c.chatId === m.chatId)) {
      return update(m.chatId, (c) => (delta > 0 && m.seq <= c.lastSeq - c.unread ? c : { ...c, mentions: Math.max(0, c.mentions + delta) }));
    }
    setThreadMentions((t) => {
      if (delta > 0) return openChatIds.includes(m.chatId) ? t : { ...t, [m.chatId]: (t[m.chatId] ?? 0) + 1 };
      return withoutOpen({ ...t, [m.chatId]: (t[m.chatId] ?? 0) - 1 }, []);
    });
  });
  useLiveEvent("read", (e) => {
    if (e.roomId !== roomId) return;
    for (const key of counted.current) if (key.startsWith(`${e.chatId}:`)) counted.current.delete(key);
    update(e.chatId, (c) => ({ ...c, ...countRead(c, e.lastReadSeq) }));
    setThreadMentions((m) => withoutOpen(m, [e.chatId]));
  });

  const hasMentions = (id: string) => (id === roomId ? chats.some((c) => c.mentions > 0) || Object.keys(threadMentions).length > 0 : mentionedRooms.has(id));
  const setMuted = (chatId: string, muted: boolean) => update(chatId, (c) => ({ ...c, muted }));
  const setArchived = (chatId: string, archived: boolean) => update(chatId, (c) => ({ ...c, archived }));
  return { chats, threadMentions, hasMentions, setMuted, setArchived };
}
