"use client";

import { useState } from "react";
import type { RoomSkill } from "@/lib/skills";
import type { Agent } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { BrowseLibrary } from "./BrowseLibrary";
import { LibrarySkillPage } from "./LibrarySkillPage";

/** The room panel's Browse library tab: the list, or the skill picked from it, which returns to the list once installed. */
export function LibraryTab({ roomId, agents, taken, canInstall, isAdmin, onInstalled }: {
  roomId: string; agents: Agent[]; taken: string[]; canInstall: boolean; isAdmin: boolean; onInstalled: (skill: RoomSkill) => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  if (!open) return <BrowseLibrary onOpen={setOpen} isAdmin={isAdmin} />;
  return (
    <LibrarySkillPage
      key={open} roomId={roomId} name={open} agents={agents} taken={taken} canInstall={canInstall} onBack={() => setOpen(null)}
      onInstalled={(skill) => {
        toast(`${skill.name} installed`);
        setOpen(null);
        onInstalled(skill);
      }}
    />
  );
}
