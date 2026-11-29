"use client";

import { useState } from "react";
import { bff, errorText } from "@/lib/client/bff";
import type { PublishRequest, SkillDiffFile } from "@/lib/types";
import { Modal } from "@/components/overlays/Modal";
import { useToast } from "@/components/overlays/Toast";
import { useRoomData } from "@/components/rooms/useRoomData";
import { Button } from "@/components/ui/Button";
import { panelInput } from "@/components/ui/Field";
import { PanelLoading } from "@/components/ui/PanelLoading";
import { isSkillName } from "@/lib/client/skills";
import { SkillFiles } from "@/components/skills/SkillFiles";

const REASON_MAX = 500;

/**
 * One publish request under review: its files, the changed ones as a diff against the library's previous version, and
 * the name it goes in under. `clash`: a different library skill already has the requested name, so it needs another.
 */
export function RequestReview({ request, clash, onDone }: { request: PublishRequest; clash: boolean; onDone: () => void }) {
  const toast = useToast();
  const base = `/bff/api/skills/requests/${request.requestId}`;
  const { data: diff, failed, reload } = useRoomData<{ files: SkillDiffFile[] }>(`${base}/diff`);
  const [asName, setAsName] = useState(request.name);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const paths = [...request.files.map((f) => f.path), ...(diff?.files.filter((f) => f.change === "removed").map((f) => f.path) ?? [])];
  const fileUrl = (path: string) => `${base}/file?${new URLSearchParams({ path })}`;
  const { globalName, globalLatest } = request;
  const before = (path: string) => (globalName && globalLatest
    ? `/bff/api/skills/library/${globalName}/file?${new URLSearchParams({ path, version: String(globalLatest) })}`
    : null);
  const taken = clash && asName === request.name;

  async function approve() {
    setBusy(true);
    try {
      await bff(`${base}/approve`, { body: asName === request.name ? {} : { asName } });
      toast(`${asName} is in the library`);
      onDone();
    } catch (e) {
      toast(errorText(e), "error");
      setBusy(false);
    }
  }

  return (
    <section aria-label={`Review ${request.name}`} className="flex flex-col gap-3 pt-2">
      {!diff ? <PanelLoading failed={failed} onRetry={reload} rows={2} /> : (
        <SkillFiles paths={paths} fileUrl={fileUrl} diff={{ files: diff.files, urls: (path) => ({ before: before(path), after: fileUrl(path) }) }} />
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <label htmlFor={`publish-as-${request.requestId}`} className="text-xs font-medium text-text-3">Publish as</label>
          <input
            id={`publish-as-${request.requestId}`} value={asName} maxLength={64} spellCheck={false}
            onChange={(e) => setAsName(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-"))}
            className={`${panelInput} h-9 font-mono`}
          />
        </div>
        <Button onClick={() => setRejecting(true)}>Reject</Button>
        <Button variant="primary" busy={busy} disabled={taken || !isSkillName(asName)} onClick={approve}>Approve</Button>
      </div>
      <p className="h-4 text-[12px] text-amber-muted">{taken && "Taken in the library"}</p>
      <Modal open={rejecting} onClose={() => setRejecting(false)} title={`Reject ${request.name}?`}>
        <RejectForm url={`${base}/reject`} onCancel={() => setRejecting(false)} onRejected={onDone} />
      </Modal>
    </section>
  );
}

function RejectForm({ url, onCancel, onRejected }: { url: string; onCancel: () => void; onRejected: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function reject() {
    setBusy(true);
    try {
      await bff(url, { body: { reason: reason.trim() } });
      onRejected();
    } catch (e) {
      toast(errorText(e), "error");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <textarea
        autoFocus aria-label="Reason" rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)}
        placeholder="The room sees this" className={`${panelInput} resize-none py-2 leading-snug`}
      />
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="danger" busy={busy} disabled={!reason.trim()} onClick={reject}>Reject</Button>
      </div>
    </div>
  );
}
