import { serverApi } from "@/lib/server/api";
import { isAdmin, type RoomSkill, type RoomView } from "@/lib/types";
import { PageColumn } from "@/components/skills/PageColumn";
import { SkillsPage } from "@/components/skills/SkillsPage";

export default async function SkillsRoute({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  const [view, { skills }] = await Promise.all([
    serverApi<RoomView>(`/rooms/${roomId}`),
    serverApi<{ skills: RoomSkill[] }>(`/rooms/${roomId}/skills`),
  ]);
  return (
    <PageColumn>
      <SkillsPage roomId={roomId} skills={skills} canManage={isAdmin(view.me.role) && !view.room.archived} />
    </PageColumn>
  );
}
