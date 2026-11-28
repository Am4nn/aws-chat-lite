import { Mail } from "lucide-react";
import { redirect } from "next/navigation";
import { serverApi } from "@/lib/server/api";
import { keepQuery } from "@/lib/server/keep-query";
import type { Me, RoomSummary } from "@/lib/types";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { CreateRoom } from "@/components/rooms/CreateRoom";
import { buttonClass } from "@/components/ui/Button";

/** Who creates rooms for people the creator allowlist doesn't include yet; it is shown publicly, so it is no secret. */
const ADMIN_EMAIL = "admin@amanarya.com";

const roomRequest = (username: string) => `mailto:${ADMIN_EMAIL}?${new URLSearchParams({
  subject: `Room request from ${username}`,
  body: `Hi, I'm ${username} on chat-lite. Could I get a room of my own?`,
}).toString().replaceAll("+", "%20")}`;

/** Home sends you into your first room; with no rooms yet it shows what to do next. */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [me, { rooms }] = await Promise.all([serverApi<Me>("/me"), serverApi<{ rooms: RoomSummary[] }>("/rooms")]);
  if (rooms.length > 0) redirect(keepQuery(`/r/${rooms[0].roomId}`, await searchParams));
  return (
    <main className="relative grid min-h-dvh place-items-center bg-ink px-4">
      <div className="absolute top-4 right-4"><SignOutButton /></div>
      <div className="w-full max-w-[380px]">
        <h1 className="font-display text-2xl font-bold">No rooms yet</h1>
        <p className="mt-2 mb-6 text-sm text-text-2">
          {me.isCreator
            ? "Create your first room. It starts with a #general chat."
            : `Hi ${me.username}. Ask someone for an invite link to join their room, or ask the admin for a room of your own.`}
        </p>
        {me.isCreator ? <CreateRoom /> : (
          <a href={roomRequest(me.username)} className={buttonClass()}>
            <Mail aria-hidden size={14} />Request a room
          </a>
        )}
      </div>
    </main>
  );
}
