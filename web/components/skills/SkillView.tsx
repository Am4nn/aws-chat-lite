"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Globe, Lock, Pencil, Trash2 } from "lucide-react";
import { bff, errorText } from "@/lib/client/bff";
import { PRIVATE_SKILL, skillHref, skillsApi, skillsHref } from "@/lib/client/skills";
import type { Agent, Member, SkillDetail } from "@/lib/types";
import { Confirm } from "@/components/overlays/Confirm";
import { Modal } from "@/components/overlays/Modal";
import { useToast } from "@/components/overlays/Toast";
import { useNavigate } from "@/components/shell/NavPending";
import { buttonClass } from "@/components/ui/Button";
import { Hint } from "@/components/ui/Hint";
import { ShareToLibraryButton } from "./library/ShareToLibraryButton";
import { UpdateBanner } from "./library/UpdateBanner";
import { SkillFiles } from "./SkillFiles";
import { SkillNeeds, SkillUsedBy } from "./SkillUsedBy";
import { SkillVersions } from "./SkillVersions";

/**
 * One skill's page: its files at the version in use (or the one being looked at), what it needs, which agents use it,
 * and its versions. Owners and admins edit a room's own skill, share it to the library, switch agents, go back a
 * version and delete it; an installed library skill offers its newer versions instead, and can be uninstalled.
 */
export function SkillView({ roomId, detail, viewing, agents, members, canManage }: {
  roomId: string; detail: SkillDetail; viewing?: number; agents: Agent[]; members: Member[]; canManage: boolean;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const { skill, files } = detail;
  const shown = viewing ?? skill.pinned;
  const own = skill.source === "room";
  const removal = own ? "Delete skill" : "Uninstall";
  const api = `${skillsApi(roomId)}/${skill.name}`;
  const losing = skill.agents.length;

  async function remove() {
    try {
      await bff(api, { method: "DELETE", body: {} });
      toast(own ? `${skill.name} deleted` : `${skill.name} uninstalled`);
      navigate(skillsHref(roomId), { replace: true });
    } catch (e) {
      toast(errorText(e), "error");
      setDeleting(false);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <Link href={skillsHref(roomId)} className="-ml-1 flex w-fit items-center gap-0.5 rounded-md pr-1 text-[12.5px] text-text-3 transition-colors hover:text-text">
          <ChevronLeft aria-hidden="true" size={15} />Skills
        </Link>
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="break-words font-mono text-xl font-bold">{skill.name}</h1>
            <p className="text-[13px] text-text-2">{skill.description}</p>
            <p className="flex items-center gap-2 font-mono text-[11.5px] text-text-3">
              v{skill.pinned}
              {skill.source === "global" && <Globe role="img" aria-label="From the library" size={12} />}
              {skill.private && <Hint text={PRIVATE_SKILL} mark={<Lock aria-hidden="true" size={12} className="text-text-3" />} />}
              {shown !== skill.pinned && <span className="rounded-md bg-surface-3 px-1.5 py-px font-sans text-text-2">Viewing v{shown}</span>}
            </p>
          </div>
          {canManage && (
            <span className="flex items-center gap-1">
              {own && (
                <>
                  <ShareToLibraryButton roomId={roomId} name={skill.name} />
                  <Link href={`${skillHref(roomId, skill.name)}/edit`} className={buttonClass()}><Pencil aria-hidden="true" size={14} />Edit</Link>
                </>
              )}
              <button
                onClick={() => setDeleting(true)} aria-label={removal} title={removal}
                className="grid size-9 place-items-center rounded-[10px] text-text-3 transition-[background-color,color,scale] hover:bg-danger-wash hover:text-danger active:scale-90"
              >
                <Trash2 aria-hidden="true" size={15} />
              </button>
            </span>
          )}
        </div>
      </div>

      {canManage && <UpdateBanner roomId={roomId} skill={skill} onUpdated={() => router.refresh()} />}
      <SkillFiles key={shown} paths={files.map((f) => f.path)} fileUrl={(path) => `${api}/file?path=${encodeURIComponent(path)}&version=${shown}`} />
      <SkillNeeds skill={skill} />
      <SkillUsedBy roomId={roomId} skill={skill} agents={agents} canManage={canManage} />
      <SkillVersions roomId={roomId} detail={detail} shown={shown} members={members} canRollBack={canManage && own} />

      <Modal open={deleting} onClose={() => setDeleting(false)} title={`${own ? "Delete" : "Uninstall"} ${skill.name}?`}>
        <Confirm action={removal} onCancel={() => setDeleting(false)} onConfirm={remove}>
          {losing > 0 && `${losing} ${losing === 1 ? "agent loses" : "agents lose"} it. `}
          {own ? "Every version is deleted. This can't be undone." : "The library keeps it, so it can be installed again."}
        </Confirm>
      </Modal>
    </>
  );
}
