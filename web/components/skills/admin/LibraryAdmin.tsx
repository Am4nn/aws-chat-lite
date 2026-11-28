"use client";

import { useState } from "react";
import { Archive, ChevronDown } from "lucide-react";
import { bff, errorText } from "@/lib/client/bff";
import type { LibrarySkill, PublishRequest } from "@/lib/skills";
import { Confirm } from "@/components/overlays/Confirm";
import { Modal } from "@/components/overlays/Modal";
import { useToast } from "@/components/overlays/Toast";
import { useRoomData } from "@/components/rooms/useRoomData";
import { PanelLoading } from "@/components/ui/PanelLoading";
import { PanelSection, PanelSections } from "@/components/ui/PanelSection";
import { RowButton } from "@/components/ui/RowButton";
import { DeprecatedBadge } from "@/components/skills/shared/DeprecatedBadge";
import { RequestReview } from "./RequestReview";

/** The app admins' side of the library: publish requests to approve or reject, and the catalog, where skills are deprecated. */
export function LibraryAdmin() {
  const toast = useToast();
  const queue = useRoomData<{ requests: PublishRequest[] }>("/bff/api/skills/requests");
  const library = useRoomData<{ skills: LibrarySkill[] }>("/bff/api/skills/library");
  const [open, setOpen] = useState<string | null>(null);
  const [deprecating, setDeprecating] = useState<string | null>(null);
  const requests = queue.data?.requests;
  const skills = library.data?.skills;

  function settled(requestId: string) {
    queue.setData((d) => d && { requests: d.requests.filter((r) => r.requestId !== requestId) });
    library.reload();
  }

  async function deprecate(name: string) {
    try {
      await bff(`/bff/api/skills/library/${name}/deprecate`, { body: {} });
      library.setData((d) => d && { skills: d.skills.map((s) => (s.name === name ? { ...s, deprecated: true } : s)) });
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setDeprecating(null);
    }
  }

  return (
    <PanelSections>
      <PanelSection title="Waiting for review" count={requests?.length ? `${requests.length} waiting` : undefined}>
        {!requests ? <PanelLoading failed={queue.failed} onRetry={queue.reload} /> : (
          <>
            {requests.length === 0 && <p className="text-[12.5px] text-text-3">Nothing waiting.</p>}
            <ul className="flex flex-col gap-1 empty:hidden">
              {requests.map((r) => (
                <li key={r.requestId} className="rounded-[10px] border border-line px-3 py-2">
                  <button
                    onClick={() => setOpen(open === r.requestId ? null : r.requestId)} aria-expanded={open === r.requestId}
                    aria-label={`Review ${r.name}`} className="flex w-full items-center gap-2 text-left"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-mono text-[13px]">{r.name}</span>
                        <span className="shrink-0 font-mono text-[11.5px] text-text-3">
                          {r.globalLatest ? `v${r.globalLatest} → v${r.globalLatest + 1}` : "new"}
                        </span>
                      </span>
                      <span className="truncate text-[12px] text-text-3">{r.by} · {r.description}</span>
                    </span>
                    <ChevronDown aria-hidden="true" size={14} className={`shrink-0 text-text-3 transition-transform motion-reduce:transition-none ${open === r.requestId ? "rotate-180" : ""}`} />
                  </button>
                  {open === r.requestId && (
                    <RequestReview
                      request={r} onDone={() => settled(r.requestId)}
                      clash={!r.globalLatest && !!skills?.some((s) => s.name === r.name)}
                    />
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </PanelSection>
      <PanelSection title="Catalog" count={skills?.length ? String(skills.length) : undefined}>
        {!skills ? <PanelLoading failed={library.failed} onRetry={library.reload} /> : (
          <ul aria-label="Catalog" className="-mx-2 flex flex-col gap-1">
            {skills.map((s) => (
              <li key={s.skillId} className="group flex min-h-10 items-center gap-2 rounded-[10px] px-2 hover:bg-surface-2">
                <span className={`truncate font-mono text-[13px] ${s.deprecated ? "text-text-3" : ""}`}>{s.name}</span>
                <span className="shrink-0 font-mono text-[11.5px] text-text-3">v{s.latest}</span>
                <span className="ml-auto flex shrink-0 items-center">
                  {s.deprecated ? <DeprecatedBadge /> : (
                    <RowButton label={`Deprecate ${s.name}`} onClick={() => setDeprecating(s.name)}><Archive aria-hidden="true" size={13} /></RowButton>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </PanelSection>
      <Modal open={!!deprecating} onClose={() => setDeprecating(null)} title={`Deprecate ${deprecating}?`}>
        {deprecating && (
          <Confirm action="Deprecate" onCancel={() => setDeprecating(null)} onConfirm={() => deprecate(deprecating)}>
            Rooms that installed it keep it. No new installs.
          </Confirm>
        )}
      </Modal>
    </PanelSections>
  );
}
