"use client";

import { useContext, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Mentionable } from "@/lib/client/mentions";
import { RoomTagsContext } from "@/lib/client/roomTags";
import { dur, easeOut, instant } from "@/lib/motion";
import { MessageText } from "@/components/chat/MessageText";

const BODY = "space-y-3 break-words text-[15px] leading-[1.65] text-text-body";

// A trailing partial word would flash and then change, so it waits for its space unless the text is final.
const wholeWords = (text: string, final: boolean) => (final ? text : text.slice(0, text.search(/\S*$/)));

/**
 * The agent's answer as markdown, re-rendered as each batch streams in so no markdown symbol shows on its way to
 * becoming formatting. An answer that arrives in view fades in once; one already there when the page opened doesn't.
 * Its `#tags` link only chats: the server turns a member's thread tag into the thread's number, but an agent writes
 * `#12` for a GitHub issue or PR as often as for a thread, so a bare number in an answer is left as text.
 */
export function AnswerText({ text, streaming, members }: { text: string; streaming: boolean; members: Mentionable[] }) {
  const reduced = useReducedMotion();
  const [arrived] = useState(streaming);
  const tags = useContext(RoomTagsContext);
  const chatTags = useMemo(() => tags && { ...tags, threads: [] }, [tags]);
  return (
    <RoomTagsContext value={chatTags}>
      <motion.div
        initial={arrived && !reduced ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={reduced ? instant : { duration: dur.slow, ease: easeOut }}
        className={BODY}
      >
        <MessageText rich text={wholeWords(text, !streaming)} members={members} />
      </motion.div>
    </RoomTagsContext>
  );
}
