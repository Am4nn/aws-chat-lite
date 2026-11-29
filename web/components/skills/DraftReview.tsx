"use client";

import { useState } from "react";
import { bff, BffError, errorText } from "@/lib/client/bff";
import { isSkillName, skillHref, skillsApi } from "@/lib/client/skills";
import type { RoomSkill, SkillDraft } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { useNavigate } from "@/components/shell/NavPending";
import { Button } from "@/components/ui/Button";
import { panelInput } from "@/components/ui/Field";
import { SkillFiles } from "./SkillFiles";

/**
 * An uploaded skill, every file open to read before it becomes a version agents can use. A room's skill names are
 * unique, so a name already taken here (or one the server says is) asks for a name of its own.
 */
export function DraftReview({ roomId, draft, taken, onClose }: { roomId: string; draft: SkillDraft; taken: string[]; onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [asName, setAsName] = useState<string | null>(taken.includes(draft.name) ? `${draft.name}-2` : null);
  const [busy, setBusy] = useState<"approve" | "discard" | null>(null);
  const base = `${skillsApi(roomId)}/drafts/${draft.draftId}`;

  async function approve() {
    setBusy("approve");
    try {
      const { skill } = await bff<{ skill: RoomSkill }>(`${base}/approve`, { body: asName === null ? {} : { asName: asName.trim() } });
      navigate(skillHref(roomId, skill.name));
    } catch (e) {
      toast(errorText(e), "error");
      if (e instanceof BffError && e.status === 409 && asName === null) setAsName(`${draft.name}-2`);
      setBusy(null);
    }
  }

  async function discard() {
    setBusy("discard");
    try {
      await bff(base, { method: "DELETE", body: {} });
      onClose();
    } catch (e) {
      toast(errorText(e), "error");
      setBusy(null);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-xl font-bold">Review <span className="font-mono">{draft.name}</span></h1>
        <p className="text-[13px] text-text-2">{draft.description}</p>
        <p className="text-[12.5px] text-text-3">Agents can use it only once you approve. Read every file first.</p>
      </div>
      <SkillFiles paths={draft.files.map((f) => f.path)} fileUrl={(path) => `${base}/file?path=${encodeURIComponent(path)}`} />
      <div className="flex flex-wrap items-end gap-3">
        {asName !== null && (
          <label className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="text-xs font-medium text-text-3">Name in this room</span>
            <input
              value={asName} onChange={(e) => setAsName(e.target.value.toLowerCase())} maxLength={64}
              autoComplete="off" autoCapitalize="none" spellCheck={false} className={`${panelInput} h-10 max-w-80 font-mono`}
            />
          </label>
        )}
        <span className="ml-auto flex gap-2">
          <Button onClick={discard} busy={busy === "discard"} disabled={!!busy}>Discard</Button>
          <Button variant="primary" onClick={approve} busy={busy === "approve"} disabled={!!busy || (asName !== null && !isSkillName(asName.trim()))}>Approve</Button>
        </span>
      </div>
    </>
  );
}
