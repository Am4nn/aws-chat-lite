"use client";

import { useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import type { LibrarySkillDetail, RoomSkill } from "@/lib/skills";
import type { Agent } from "@/lib/types";
import { TOOL_KINDS } from "@/components/rooms/AgentForm";
import { useRoomData } from "@/components/rooms/useRoomData";
import { Button } from "@/components/ui/Button";
import { panelInput } from "@/components/ui/Field";
import { PanelLoading } from "@/components/ui/PanelLoading";
import { DeprecatedBadge } from "@/components/skills/shared/DeprecatedBadge";
import { SkillFileTree } from "@/components/skills/shared/SkillFileTree";
import { SkillPreview } from "@/components/skills/shared/SkillPreview";
import { useSkillText } from "@/components/skills/shared/useSkillText";
import { InstallDialog } from "./InstallDialog";

/**
 * One library skill: what it needs, its files at a chosen version (the latest at first), and Install for the room's
 * owners and admins. A deprecated skill can't be installed any more, though rooms that have it keep it.
 */
export function LibrarySkillPage({ roomId, name, agents, taken, canInstall, onBack, onInstalled }: {
  roomId: string; name: string; agents: Agent[]; taken: string[]; canInstall: boolean;
  onBack: () => void; onInstalled: (skill: RoomSkill) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [path, setPath] = useState("SKILL.md");
  const [installing, setInstalling] = useState(false);
  const base = `/bff/api/skills/library/${name}`;
  const { data: fetched, failed, reload } = useRoomData<LibrarySkillDetail>(picked === null ? base : `${base}?version=${picked}`);
  // The version on screen stays until the picked one arrives, so the page doesn't drop to a skeleton in between.
  const [data, setData] = useState(fetched);
  if (fetched && fetched !== data) setData(fetched);
  const version = picked ?? data?.skill.latest;
  const text = useSkillText(data && version ? `${base}/file?${new URLSearchParams({ path, version: String(version) })}` : null);

  function pick(v: number) {
    setPicked(v);
    setPath("SKILL.md");
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex h-8 items-center gap-2">
        <button
          onClick={onBack} aria-label="Back to library" title="Back to library"
          className="-ml-1.5 grid size-7 shrink-0 place-items-center rounded-md text-text-3 transition-colors hover:bg-surface-3 hover:text-text"
        >
          <ArrowLeft aria-hidden="true" size={14} />
        </button>
        <h2 className="truncate font-mono text-[13.5px] font-medium">{name}</h2>
        {data?.skill.deprecated && <DeprecatedBadge />}
      </div>
      {!data ? <PanelLoading failed={failed} onRetry={reload} /> : (
        <>
          <p className="text-[13px] leading-relaxed text-text-2">{data.skill.description}</p>
          {data.skill.deprecated && <p className="text-[12.5px] text-amber-muted">Deprecated. Rooms that have it keep it.</p>}
          {data.skill.requires.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
              <span className="text-text-3">Needs</span>
              {data.skill.requires.map((kind) => {
                const tool = TOOL_KINDS.find((t) => t.kind === kind);
                const Icon = tool?.icon;
                return (
                  <span key={kind} className="flex h-6 items-center gap-1 rounded-full border border-line-strong px-2 text-text-2">
                    {Icon && <Icon aria-hidden="true" size={12} className="text-text-3" />}
                    {tool?.label ?? kind}
                  </span>
                );
              })}
            </div>
          )}
          <div className="flex items-end gap-2">
            <div className="flex flex-1 flex-col gap-1.5">
              <label htmlFor="library-version" className="text-xs font-medium text-text-3">Version</label>
              <select id="library-version" value={version} onChange={(e) => pick(Number(e.target.value))} className={`${panelInput} h-9 font-mono`}>
                {data.versions.map((v) => (
                  <option key={v.version} value={v.version}>v{v.version}{v.version === data.skill.latest ? " · latest" : ""} · {v.createdBy}</option>
                ))}
              </select>
            </div>
            {canInstall && !data.skill.deprecated && (
              <Button variant="primary" onClick={() => setInstalling(true)}><Download aria-hidden="true" size={14} />Install</Button>
            )}
          </div>
          <SkillFileTree paths={data.files.map((f) => f.path)} selected={path} onSelect={setPath} />
          <SkillPreview path={path} text={text} />
          <InstallDialog
            open={installing} roomId={roomId} name={name} versions={data.versions.map((v) => v.version)} version={version!}
            agents={agents} taken={taken} onClose={() => setInstalling(false)}
            onInstalled={(skill) => {
              setInstalling(false);
              onInstalled(skill);
            }}
          />
        </>
      )}
    </div>
  );
}
