import { redirect } from "next/navigation";
import { serverApi } from "@/lib/server/api";
import { NEW_SKILL_MD, skillsHref } from "@/lib/client/skills";
import { isAdmin, type RoomView } from "@/lib/types";
import { PageColumn } from "@/components/skills/PageColumn";
import { SkillEditor } from "@/components/skills/SkillEditor";

export default async function NewSkillRoute({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  const view = await serverApi<RoomView>(`/rooms/${roomId}`);
  if (!isAdmin(view.me.role) || view.room.archived) redirect(skillsHref(roomId));
  return (
    <PageColumn>
      <SkillEditor roomId={roomId} base={0} initial={{ "SKILL.md": NEW_SKILL_MD }} />
    </PageColumn>
  );
}
