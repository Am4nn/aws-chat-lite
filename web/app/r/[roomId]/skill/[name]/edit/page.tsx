import { notFound, redirect } from "next/navigation";
import { serverApi, serverApiOrNull } from "@/lib/server/api";
import { isText, skillHref } from "@/lib/client/skills";
import { isAdmin, type RoomView, type SkillDetail } from "@/lib/types";
import { PageColumn } from "@/components/skills/PageColumn";
import { SkillEditor } from "@/components/skills/SkillEditor";

/** Every file's text is read here, so the editor opens whole. Only a room's own all-text skill is edited in the browser. */
export default async function EditSkillRoute({ params }: { params: Promise<{ roomId: string; name: string }> }) {
  const { roomId, name } = await params;
  const api = `/rooms/${roomId}/skills/${encodeURIComponent(name)}`;
  const [view, detail] = await Promise.all([serverApi<RoomView>(`/rooms/${roomId}`), serverApiOrNull<SkillDetail>(api)]);
  if (!detail) notFound();
  const { skill, files } = detail;
  const editable = isAdmin(view.me.role) && !view.room.archived && skill.source === "room" && files.every((f) => isText(f.type));
  if (!editable) redirect(skillHref(roomId, name));
  const texts = await Promise.all(files.map((f) =>
    serverApi<{ text: string }>(`${api}/file?path=${encodeURIComponent(f.path)}&version=${skill.pinned}`).then(({ text }) => [f.path, text] as const)));
  return (
    <PageColumn>
      <SkillEditor roomId={roomId} name={skill.name} base={skill.pinned} initial={Object.fromEntries(texts)} />
    </PageColumn>
  );
}
