"use client";

import { useState } from "react";
import { ArrowUpCircle } from "lucide-react";
import { bff, errorText } from "@/lib/client/bff";
import type { RoomSkill, SkillDiffFile } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { Button } from "@/components/ui/Button";
import { PanelLoading } from "@/components/ui/PanelLoading";
import { SkillDiff } from "@/components/skills/shared/SkillDiff";

/**
 * "Stay" is remembered per browser for the version it declined, so the banner comes back only for a newer one. Storage
 * can be blocked (a private window), and then the banner simply shows again next time.
 */
const stayKey = (roomId: string, name: string) => `skill-stay:${roomId}:${name}`;

function stayedAt(roomId: string, name: string): number {
  try {
    return Number(localStorage.getItem(stayKey(roomId, name)) ?? 0);
  } catch {
    return 0;
  }
}

/**
 * An installed library skill stays pinned until the room chooses: this offers the newer version, shows what changed
 * since the pinned one, and re-pins on Update.
 */
export function UpdateBanner({ roomId, skill, onUpdated }: { roomId: string; skill: RoomSkill; onUpdated: (version: number) => void }) {
  const toast = useToast();
  const [stayed, setStayed] = useState(() => stayedAt(roomId, skill.name));
  const [diff, setDiff] = useState<SkillDiffFile[] | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = `/bff/api/rooms/${roomId}/skills/${skill.name}`;
  const fileUrl = (path: string, version: number) => `${base}/file?${new URLSearchParams({ path, version: String(version) })}`;

  if (skill.source !== "global" || skill.latest <= skill.pinned || stayed >= skill.latest) return null;

  function toggleDiff() {
    setShowDiff((s) => !s);
    if (diff) return;
    bff<{ files: SkillDiffFile[] }>(`${base}/diff?from=${skill.pinned}&to=${skill.latest}`).then(
      ({ files }) => setDiff(files),
      (e) => {
        setShowDiff(false);
        toast(errorText(e), "error");
      },
    );
  }

  async function update() {
    setBusy(true);
    try {
      await bff(`${base}/update`, { body: { version: skill.latest } });
      onUpdated(skill.latest);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  function stay() {
    try {
      localStorage.setItem(stayKey(roomId, skill.name), String(skill.latest));
    } catch {}
    setStayed(skill.latest);
  }

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-line-strong bg-surface-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <ArrowUpCircle aria-hidden="true" size={14} className="shrink-0 text-sky" />
        <span className="text-[13px]">Update available: v{skill.latest}</span>
        <span className="ml-auto flex gap-1.5">
          <Button size="sm" onClick={toggleDiff} aria-expanded={showDiff}>What changed</Button>
          <Button size="sm" onClick={stay}>Stay</Button>
          <Button size="sm" variant="primary" busy={busy} onClick={update}>Update</Button>
        </span>
      </div>
      {showDiff && (diff ? <SkillDiff files={diff} urls={(path) => ({ before: fileUrl(path, skill.pinned), after: fileUrl(path, skill.latest) })} /> : <PanelLoading rows={2} />)}
    </div>
  );
}
