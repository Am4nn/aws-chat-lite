"use client";

import { skillsApi } from "@/lib/client/skills";
import type { SkillFile } from "@/lib/types";
import { SkillFiles } from "@/components/skills/SkillFiles";

/**
 * What an agent's skill_save card asks to save: every file of its draft, open to read before deciding. The draft's
 * files are readable only by the room's owners and admins, who alone may approve it, so anyone else sees their paths.
 */
export function SkillDraftCard({ roomId, input, canReview }: { roomId: string; input: Record<string, unknown>; canReview: boolean }) {
  const files = input.files as SkillFile[];
  const draft = `${skillsApi(roomId)}/drafts/${String(input.draftId)}`;
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      {typeof input.change === "string" && <p className="break-words text-[13px] text-text-2">{input.change}</p>}
      {input.private === true && (
        <p className="text-[12.5px] text-amber-muted">Drafted in a thread with private content: models kept from private content won&apos;t get it.</p>
      )}
      {canReview
        ? <SkillFiles paths={files.map((f) => f.path)} fileUrl={(path) => `${draft}/file?path=${encodeURIComponent(path)}`} />
        : <p className="break-words font-mono text-[12px] text-amber-muted">{files.map((f) => f.path).join(", ")}</p>}
    </div>
  );
}
