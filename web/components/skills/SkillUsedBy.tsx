"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { bff, errorText } from "@/lib/client/bff";
import { missingTools } from "@/lib/client/skills";
import type { Agent, RoomSkill } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { TOOL_KINDS } from "@/components/rooms/AgentForm";
import { AgentAvatar } from "@/components/ui/AgentAvatar";
import { Hint } from "@/components/ui/Hint";
import { PanelSection } from "@/components/ui/PanelSection";
import { Switch } from "@/components/ui/Switch";

const toolLabel = (kind: string) => TOOL_KINDS.find((k) => k.kind === kind)?.label ?? kind;

/** The tools a skill expects. A skill never grants them: an agent without one can only say it can't do that part. */
export function SkillNeeds({ skill }: { skill: RoomSkill }) {
  if (skill.requires.length === 0) return null;
  return (
    <PanelSection title="Needs">
      <ul className="flex flex-wrap gap-1.5">
        {TOOL_KINDS.filter((k) => skill.requires.includes(k.kind)).map(({ kind, label, icon: Icon }) => (
          <li key={kind} className="flex h-7 items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 text-[12.5px] text-text-2">
            <Icon aria-hidden="true" size={13} className="text-text-3" />
            {label}
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

/**
 * The agents that may use the skill. Owners and admins switch each one, shown at once and put back if the server
 * refuses; members see only who has it. An agent missing a tool the skill needs is marked.
 */
export function SkillUsedBy({ roomId, skill, agents, canManage }: { roomId: string; skill: RoomSkill; agents: Agent[]; canManage: boolean }) {
  const toast = useToast();
  const [granted, setGranted] = useState(skill.agents);
  // A refresh after a change elsewhere brings new grants; they replace what this page last showed.
  const [seen, setSeen] = useState(skill.agents);
  if (seen !== skill.agents) {
    setSeen(skill.agents);
    setGranted(skill.agents);
  }

  async function toggle(agentId: string) {
    const before = granted;
    const next = granted.includes(agentId) ? granted.filter((a) => a !== agentId) : [...granted, agentId];
    setGranted(next);
    try {
      await bff(`/bff/api/rooms/${roomId}/skills/${skill.name}/agents`, { method: "PUT", body: { agentIds: next } });
    } catch (e) {
      setGranted(before);
      toast(errorText(e), "error");
    }
  }

  const shown = canManage ? agents : agents.filter((a) => granted.includes(a.agentId));
  return (
    <PanelSection title="Used by">
      {shown.length === 0 && <p className="text-[12.5px] text-text-3">No agents use it.</p>}
      <ul className="flex flex-col">
        {shown.map((a) => {
          const on = granted.includes(a.agentId);
          const missing = on ? missingTools(skill.requires, a.tools) : [];
          return (
            <li key={a.agentId} className="flex h-11 items-center gap-2.5">
              <AgentAvatar size={24} />
              <span className="truncate font-mono text-[13px]">@{a.name}</span>
              {missing.length > 0 && (
                <Hint
                  text={`@${a.name} doesn't have ${missing.map(toolLabel).join(", ")}.`}
                  mark={<TriangleAlert aria-hidden="true" size={14} className="text-amber" />}
                />
              )}
              {canManage && <Switch on={on} label={`@${a.name}`} onToggle={() => toggle(a.agentId)} className="ml-auto" />}
            </li>
          );
        })}
      </ul>
    </PanelSection>
  );
}
