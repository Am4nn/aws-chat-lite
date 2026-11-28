import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLive, useLiveStatus } from "@/lib/client/LiveProvider";

const READ_DEBOUNCE_MS = 1000;
const READ_RETRY_MS = 5000;

const subscribeVisibility = (fn: () => void) => {
  document.addEventListener("visibilitychange", fn);
  return () => document.removeEventListener("visibilitychange", fn);
};

/**
 * Tells the server I've read a chat (or thread) up to `newest` while it is on screen and I'm at its newest message.
 * Only a confirmed read counts, so one sent before the socket opened (or lost in a drop) is sent again once it's up,
 * and a refused or timed-out one is tried again after a pause rather than waiting for the next message.
 */
export function useMarkRead({ roomId, chatId, newest, atNewest }: { roomId: string; chatId: string; newest: number; atNewest: boolean }) {
  const live = useLive();
  const status = useLiveStatus();
  const visible = useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "visible", () => true);
  const lastRead = useRef(0);
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    if (status !== "open" || !atNewest || !visible || newest <= lastRead.current) return;
    const timer = setTimeout(() => {
      live.request("read", { roomId, chatId, seq: newest })
        .then(() => { lastRead.current = Math.max(lastRead.current, newest); }, () => setFailures((n) => n + 1));
    }, failures ? READ_RETRY_MS : READ_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [status, atNewest, visible, newest, live, roomId, chatId, failures]);
}
