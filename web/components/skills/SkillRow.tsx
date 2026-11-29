import Link from "next/link";
import { ArrowUpCircle, Bot, BookOpen, Globe, Lock } from "lucide-react";
import { PRIVATE_SKILL, skillHref } from "@/lib/client/skills";
import type { RoomSkill } from "@/lib/types";

/**
 * One skill in a list: its name and line, the version the room uses, whether the library has a newer one, and how many
 * agents have it. The row is a link, so its marks are images with a title rather than buttons.
 */
export function SkillRow({ roomId, skill }: { roomId: string; skill: RoomSkill }) {
  const used = skill.agents.length;
  const update = skill.source === "global" && skill.latest > skill.pinned;
  return (
    <Link
      href={skillHref(roomId, skill.name)}
      className="flex min-h-12 items-center gap-2.5 rounded-[10px] px-2 py-1.5 transition-colors hover:bg-surface-2 active:bg-surface-3"
    >
      <BookOpen aria-hidden="true" size={15} className="shrink-0 text-text-3" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-mono text-[13px] font-medium">{skill.name}</span>
          {skill.source === "global" && <Globe role="img" aria-label="From the library" size={12} className="shrink-0 text-text-3" />}
          {skill.private && <Lock role="img" aria-label={PRIVATE_SKILL} size={12} className="shrink-0 text-text-3"><title>{PRIVATE_SKILL}</title></Lock>}
        </span>
        <span className="truncate text-[11.5px] text-text-3">{skill.description}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2 font-mono text-[11.5px] tabular-nums text-text-3">
        {update && (
          <ArrowUpCircle role="img" aria-label={`Update available: v${skill.latest}`} size={12} className="text-sky">
            <title>{`Update available: v${skill.latest}`}</title>
          </ArrowUpCircle>
        )}
        <span>v{skill.pinned}</span>
        <span role="img" aria-label={`Used by ${used} ${used === 1 ? "agent" : "agents"}`} className="flex items-center gap-0.5">
          <Bot aria-hidden="true" size={12} />
          {used}
        </span>
      </span>
    </Link>
  );
}
