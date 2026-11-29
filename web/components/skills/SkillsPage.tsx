"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Plus, Upload } from "lucide-react";
import { errorText } from "@/lib/client/bff";
import { uploadSkillZip } from "@/lib/client/skills";
import type { RoomSkill, SkillDraft } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { Button, buttonClass } from "@/components/ui/Button";
import { Hint } from "@/components/ui/Hint";
import { DraftReview } from "./DraftReview";
import { SkillRow } from "./SkillRow";

const ABOUT = "An agent sees the name and line of each skill it's granted, and reads the rest only when a task needs it.";

/**
 * The room's skills. Owners and admins add one in the editor or from a .zip; an uploaded zip opens for review here,
 * since importing alone isn't approval.
 */
export function SkillsPage({ roomId, skills, canManage }: { roomId: string; skills: RoomSkill[]; canManage: boolean }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [draft, setDraft] = useState<SkillDraft | null>(null);

  async function upload(file: File) {
    setUploading(true);
    try {
      setDraft(await uploadSkillZip(roomId, file));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setUploading(false);
    }
  }

  if (draft) return <DraftReview roomId={roomId} draft={draft} taken={skills.map((s) => s.name)} onClose={() => setDraft(null)} />;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-display text-xl font-bold">Skills</h1>
        <Hint text={ABOUT} />
        {canManage && (
          <span className="ml-auto flex gap-2">
            <Button onClick={() => input.current?.click()} busy={uploading}><Upload aria-hidden="true" size={14} />Upload .zip</Button>
            <input
              ref={input} type="file" accept=".zip,application/zip" aria-label="Skill zip" hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void upload(file);
              }}
            />
            <Link href={`/r/${roomId}/skills/new`} className={buttonClass({ variant: "primary" })}><Plus aria-hidden="true" size={14} />New skill</Link>
          </span>
        )}
      </div>
      {skills.length === 0
        ? <p className="text-[13px] text-text-2">{canManage ? "No skills yet." : "No skills yet. Owners and admins add them."}</p>
        : <ul className="-mx-2 flex flex-col gap-1">{skills.map((s) => <li key={s.name}><SkillRow roomId={roomId} skill={s} /></li>)}</ul>}
    </>
  );
}
