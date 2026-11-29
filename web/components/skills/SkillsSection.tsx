"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useLiveEvent } from "@/lib/client/LiveProvider";
import { skillsApi, skillsHref, SKILLS_PER_ROOM } from "@/lib/client/skills";
import type { RoomSkill } from "@/lib/types";
import { PanelLoading } from "@/components/ui/PanelLoading";
import { PanelSection } from "@/components/ui/PanelSection";
import { useRoomData } from "@/components/rooms/useRoomData";
import { SkillRow } from "./SkillRow";

/**
 * The room's skills beside its agents, each opening its own page; the skills page holds the rest. An agent's change
 * fetches the list again, since deleting an agent takes its skills away.
 */
export function SkillsSection({ roomId }: { roomId: string }) {
  const { data, failed, reload } = useRoomData<{ skills: RoomSkill[] }>(skillsApi(roomId));
  useLiveEvent("agents.changed", (e) => e.roomId === roomId && reload());
  const count = data?.skills.length;

  return (
    <PanelSection
      title="Skills"
      count={count ? `${count} of ${SKILLS_PER_ROOM}` : undefined}
      action={(
        <Link
          href={skillsHref(roomId)} aria-label="Open skills" title="Open skills"
          className="grid size-8 place-items-center rounded-lg text-text-3 transition-[background-color,color,scale] hover:bg-surface-3 hover:text-text active:scale-90"
        >
          <ArrowUpRight aria-hidden="true" size={15} />
        </Link>
      )}
    >
      {!data && <PanelLoading failed={failed} onRetry={reload} rows={1} />}
      {data && data.skills.length === 0 && <p className="text-[12.5px] text-text-3">No skills yet.</p>}
      {data && data.skills.length > 0 && (
        <ul className="-mx-2 flex flex-col gap-1">
          {data.skills.map((s) => <li key={s.name}><SkillRow roomId={roomId} skill={s} /></li>)}
        </ul>
      )}
    </PanelSection>
  );
}
