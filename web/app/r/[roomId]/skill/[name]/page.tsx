import { notFound } from "next/navigation";
import { serverApi, serverApiOrNull } from "@/lib/server/api";
import { isAdmin, type RoomView, type SkillDetail } from "@/lib/types";
import { PageColumn } from "@/components/skills/PageColumn";
import { SkillView } from "@/components/skills/SkillView";

export default async function SkillRoute({ params, searchParams }: {
  params: Promise<{ roomId: string; name: string }>; searchParams: Promise<{ version?: string }>;
}) {
  const [{ roomId, name }, { version }] = await Promise.all([params, searchParams]);
  const viewing = version && /^\d+$/.test(version) ? Number(version) : undefined;
  const [view, detail] = await Promise.all([
    serverApi<RoomView>(`/rooms/${roomId}`),
    serverApiOrNull<SkillDetail>(`/rooms/${roomId}/skills/${encodeURIComponent(name)}${viewing ? `?version=${viewing}` : ""}`),
  ]);
  if (!detail) notFound();
  return (
    <PageColumn>
      <SkillView
        roomId={roomId} detail={detail} viewing={viewing} agents={view.agents} members={view.members}
        canManage={isAdmin(view.me.role) && !view.room.archived}
      />
    </PageColumn>
  );
}
