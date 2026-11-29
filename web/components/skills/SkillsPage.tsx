"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderGit2, Plus, Upload } from "lucide-react";
import { errorText } from "@/lib/client/bff";
import { uploadSkillZip } from "@/lib/client/skills";
import type { Agent, RoomSkill, SkillDraft } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { Button, buttonClass } from "@/components/ui/Button";
import { Hint } from "@/components/ui/Hint";
import { DraftReview } from "./DraftReview";
import { GitHubImportForm } from "./library/GitHubImportForm";
import { LibraryTab } from "./library/LibraryTab";
import { SkillRow } from "./SkillRow";

const ABOUT = "An agent sees the name and line of each skill it's granted, and reads the rest only when a task needs it.";
const TABS = [{ id: "room", label: "In this room" }, { id: "library", label: "Browse library" }] as const;
type Tab = (typeof TABS)[number]["id"];

/**
 * The room's skills, and the global library to install from. Owners and admins add one in the editor, from a .zip or
 * from a GitHub folder; an upload or import opens for review here, since importing alone isn't approval.
 * `isAppAdmin`: in the app's `admins` group, who curate the library.
 */
export function SkillsPage({ roomId, skills, agents, canManage, isAppAdmin }: {
  roomId: string; skills: RoomSkill[]; agents: Agent[]; canManage: boolean; isAppAdmin: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<Tab>("room");
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [draft, setDraft] = useState<SkillDraft | null>(null);
  const taken = skills.map((s) => s.name);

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

  function onTabKey(e: KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const next = tab === "room" ? "library" : "room";
    setTab(next);
    document.getElementById(`skills-tab-${next}`)?.focus();
  }

  if (draft) return <DraftReview roomId={roomId} draft={draft} taken={taken} onClose={() => setDraft(null)} />;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-display text-xl font-bold">Skills</h1>
        <Hint text={ABOUT} />
        {canManage && tab === "room" && !importing && (
          <span className="ml-auto flex flex-wrap gap-2">
            <Button onClick={() => setImporting(true)}><FolderGit2 aria-hidden="true" size={14} />Import from GitHub</Button>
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
      <div role="tablist" aria-label="Skills" onKeyDown={onTabKey} className="flex w-fit rounded-[11px] border border-line bg-surface-2 p-[3px]">
        {TABS.map((t) => (
          <button
            key={t.id} id={`skills-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="skills-tab-panel"
            tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)}
            className={`h-8 rounded-lg px-3 text-[13px] transition-colors ${tab === t.id ? "bg-surface-4 text-text" : "text-text-3 hover:text-text"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="skills-tab-panel" role="tabpanel" aria-labelledby={`skills-tab-${tab}`} className="flex flex-col gap-4">
        {tab === "library"
          ? (
            <LibraryTab
              roomId={roomId} agents={agents} taken={taken} canInstall={canManage} isAdmin={isAppAdmin}
              onInstalled={() => {
                setTab("room");
                router.refresh();
              }}
            />
          )
          : importing
            ? <GitHubImportForm roomId={roomId} onCancel={() => setImporting(false)} onDraft={(d) => { setImporting(false); setDraft(d); }} />
            : skills.length === 0
              ? <p className="text-[13px] text-text-2">{canManage ? "No skills yet." : "No skills yet. Owners and admins add them."}</p>
              : <ul className="-mx-2 flex flex-col gap-1">{skills.map((s) => <li key={s.name}><SkillRow roomId={roomId} skill={s} /></li>)}</ul>}
      </div>
    </>
  );
}
