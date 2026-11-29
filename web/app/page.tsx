import { Mail } from "lucide-react";
import { redirect } from "next/navigation";
import { serverApi } from "@/lib/server/api";
import { keepQuery } from "@/lib/server/keep-query";
import type { Me, RoomSummary } from "@/lib/types";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { GameCard } from "@/components/home/GameCard";
import { RoomList } from "@/components/home/RoomList";
import { CreateRoom } from "@/components/rooms/CreateRoom";
import { buttonClass } from "@/components/ui/Button";

/** Who creates rooms for people the creator allowlist doesn't include yet; it is shown publicly, so it is no secret. */
const ADMIN_EMAIL = "admin@amanarya.com";

const roomRequest = (username: string) => `mailto:${ADMIN_EMAIL}?${new URLSearchParams({
  subject: `Room request from ${username}`,
  body: `Hi, I'm ${username} on chat-lite. Could I get a room of my own?`,
}).toString().replaceAll("+", "%20")}`;

/**
 * Home lists your rooms and the game. A sign-in result (such as a failed MCP connection) still lands in a room,
 * where it is shown.
 */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [me, { rooms }, params] = await Promise.all([serverApi<Me>("/me"), serverApi<{ rooms: RoomSummary[] }>("/rooms"), searchParams]);
  if (rooms.length > 0 && (params.mcpError || params.githubError)) redirect(keepQuery(`/r/${rooms[0].roomId}`, params));
  const canCreate = me.isCreator || me.isAdmin;
  return (
    <main className="relative min-h-dvh bg-ink px-4 py-16">
      <div className="absolute top-4 right-4"><SignOutButton /></div>
      <div className="mx-auto flex w-full max-w-[460px] flex-col gap-6">
        <h1 className="font-display text-2xl font-bold">Hi {me.username}</h1>
        {rooms.length > 0 && <RoomList rooms={rooms} />}
        {canCreate && <CreateRoom />}
        {rooms.length === 0 && !me.isCreator && (
          <div>
            <p className="mb-4 text-sm text-text-2">Ask someone for an invite link to join their room, or ask the admin for a room of your own.</p>
            <a href={roomRequest(me.username)} className={buttonClass()}>
              <Mail aria-hidden size={14} />Request a room
            </a>
          </div>
        )}
        <GameCard />
      </div>
    </main>
  );
}
