"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, RotateCcw } from "lucide-react";
import { bff, errorText } from "@/lib/client/bff";
import { timeAgo } from "@/lib/client/format";
import { skillHref, skillsApi } from "@/lib/client/skills";
import { useNow } from "@/lib/client/useNow";
import type { Member, SkillDetail } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { PanelSection } from "@/components/ui/PanelSection";
import { Spinner } from "@/components/ui/Spinner";

const ICON_BUTTON = "grid size-8 place-items-center rounded-lg text-text-3 transition-[background-color,color,scale] hover:bg-surface-3 hover:text-text active:scale-90 disabled:opacity-50";

/**
 * A skill's versions, newest first. Versions never change, so going back is choosing which one the room uses; any
 * version's files can be looked at first. Only a room's own skill goes back here.
 */
export function SkillVersions({ roomId, detail, shown, members, canRollBack }: {
  roomId: string; detail: SkillDetail; shown: number; members: Member[]; canRollBack: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const now = useNow(false);
  const [using, setUsing] = useState<number | null>(null);
  const { skill } = detail;
  const href = skillHref(roomId, skill.name);
  const who = (userId: string) => members.find((m) => m.userId === userId)?.username ?? userId;

  async function use(version: number) {
    setUsing(version);
    try {
      await bff(`${skillsApi(roomId)}/${skill.name}/rollback`, { body: { version } });
      toast(`${skill.name} now uses v${version}`);
      router.refresh();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setUsing(null);
    }
  }

  return (
    <PanelSection title="Versions">
      <ul className="flex flex-col">
        {[...detail.versions].sort((a, b) => b.version - a.version).map((v) => (
          <li key={v.version} className="flex h-11 items-center gap-3 text-[12.5px]">
            <span className="w-8 font-mono tabular-nums">v{v.version}</span>
            <span className="min-w-0 truncate text-text-3">by {who(v.createdBy)} · {timeAgo(v.createdAt, now)}</span>
            {v.version === skill.pinned && <span className="shrink-0 rounded-md bg-surface-3 px-1.5 py-px text-[11px] text-text-2">in use</span>}
            <span className="ml-auto flex shrink-0 gap-1">
              {v.version !== shown && (
                <Link
                  href={v.version === skill.pinned ? href : `${href}?version=${v.version}`}
                  aria-label={`View v${v.version}`} title={`View v${v.version}`} className={ICON_BUTTON}
                >
                  <Eye aria-hidden="true" size={15} />
                </Link>
              )}
              {canRollBack && v.version !== skill.pinned && (
                <button
                  onClick={() => use(v.version)} disabled={using !== null}
                  aria-label={`Use v${v.version}`} title={`Use v${v.version}`} className={ICON_BUTTON}
                >
                  {using === v.version ? <Spinner /> : <RotateCcw aria-hidden="true" size={15} />}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}
