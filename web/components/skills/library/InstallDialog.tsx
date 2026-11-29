"use client";

import { useState, type FormEvent } from "react";
import { bff, errorText } from "@/lib/client/bff";
import { isSkillName } from "@/lib/client/skills";
import type { Agent, RoomSkill } from "@/lib/types";
import { Modal } from "@/components/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { panelInput } from "@/components/ui/Field";

const asSlug = (typed: string) => typed.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

type Props = {
  open: boolean; roomId: string; name: string; versions: number[]; version: number; agents: Agent[];
  /** The skill names the room already uses: a clash asks for a name of its own in this room. */
  taken: string[];
  onClose: () => void; onInstalled: (skill: RoomSkill) => void;
};

/** Installs a library skill into the room, pinned at a version, for the agents ticked here (none unless ticked). */
export function InstallDialog({ open, onClose, name, ...form }: Props) {
  return (
    <Modal open={open} onClose={onClose} title={`Install ${name}`}>
      <InstallForm name={name} onClose={onClose} {...form} />
    </Modal>
  );
}

function InstallForm({ roomId, name, versions, version: initial, agents, taken, onClose, onInstalled }: Omit<Props, "open">) {
  const [version, setVersion] = useState(initial);
  const [agentIds, setAgentIds] = useState<string[]>([]);
  const clash = taken.includes(name);
  const [asName, setAsName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nameOk = !clash || (isSkillName(asName) && !taken.includes(asName));
  const latest = Math.max(...versions);

  const toggle = (agentId: string) =>
    setAgentIds((ids) => (ids.includes(agentId) ? ids.filter((id) => id !== agentId) : [...ids, agentId]));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = { name, version, ...(clash ? { asName } : {}), agentIds };
      onInstalled((await bff<{ skill: RoomSkill }>(`/bff/api/rooms/${roomId}/skills/install`, { body })).skill);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="install-version" className="text-xs font-medium text-text-3">Version</label>
        <select id="install-version" value={version} onChange={(e) => setVersion(Number(e.target.value))} className={`${panelInput} h-10 font-mono`}>
          {versions.map((v) => <option key={v} value={v}>v{v}{v === latest ? " · latest" : ""}</option>)}
        </select>
      </div>
      {clash && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="install-name" className="text-xs font-medium text-text-3">Name in this room</label>
          <input
            id="install-name" value={asName} onChange={(e) => setAsName(asSlug(e.target.value))} maxLength={64} autoFocus
            placeholder={`${name}-2`} className={`${panelInput} h-10 font-mono`}
          />
          <p className="text-[12px] text-text-3">This room already has a skill named {name}.</p>
        </div>
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-xs font-medium text-text-3">Agents that use it</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {agents.map((a) => (
            <div key={a.agentId} className="flex h-8 min-w-0 items-center gap-2 text-[13px]">
              <input
                id={`install-agent-${a.agentId}`} type="checkbox" checked={agentIds.includes(a.agentId)}
                onChange={() => toggle(a.agentId)} className="size-4 shrink-0 accent-lime"
              />
              <label htmlFor={`install-agent-${a.agentId}`} className="truncate font-mono text-text-2">@{a.name}</label>
            </div>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" busy={busy} disabled={!nameOk}>Install</Button>
      </div>
    </form>
  );
}
