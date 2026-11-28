"use client";

import { useState } from "react";
import { Search, ShieldCheck } from "lucide-react";
import type { LibrarySkill } from "@/lib/skills";
import { panelInput } from "@/components/ui/Field";
import { PanelLoading } from "@/components/ui/PanelLoading";
import { PanelSection } from "@/components/ui/PanelSection";
import { useRoomData } from "@/components/rooms/useRoomData";
import { DeprecatedBadge } from "@/components/skills/shared/DeprecatedBadge";

/** The global library's skills, searchable by name and description. Deprecated skills sink to the end. */
export function BrowseLibrary({ onOpen, isAdmin = false }: { onOpen: (name: string) => void; isAdmin?: boolean }) {
  const { data, failed, reload } = useRoomData<{ skills: LibrarySkill[] }>("/bff/api/skills/library");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const skills = (data?.skills ?? [])
    .filter((s) => !q || s.name.includes(q) || s.description.toLowerCase().includes(q))
    .sort((a, b) => Number(!!a.deprecated) - Number(!!b.deprecated));

  const admin = isAdmin && (
    <a href="/admin/skills" aria-label="Library admin" title="Library admin" className="grid size-7 place-items-center rounded-md text-text-3 transition-colors hover:bg-surface-3 hover:text-text">
      <ShieldCheck aria-hidden="true" size={14} />
    </a>
  );

  return (
    <PanelSection title="Library" count={data?.skills.length ? String(data.skills.length) : undefined} action={admin}>
      <label className="relative flex">
        <Search aria-hidden="true" size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-3" />
        <input
          type="search" aria-label="Search the library" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)}
          className={`${panelInput} h-9 w-full pl-8`}
        />
      </label>
      {!data ? <PanelLoading failed={failed} onRetry={reload} /> : (
        <>
          {data.skills.length === 0 && <p className="text-[12.5px] text-text-3">No skills in the library yet.</p>}
          {data.skills.length > 0 && skills.length === 0 && <p className="text-[12.5px] text-text-3">No match.</p>}
          <ul className="-mx-2 flex flex-col gap-1 empty:hidden">
            {skills.map((s) => (
              <li key={s.skillId}>
                <button
                  onClick={() => onOpen(s.name)} aria-label={`Open ${s.name}`}
                  className="flex w-full flex-col gap-0.5 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-surface-2 focus-visible:bg-surface-2"
                >
                  <span className="flex w-full items-center gap-2">
                    <span className={`truncate font-mono text-[13px] ${s.deprecated ? "text-text-3" : ""}`}>{s.name}</span>
                    {s.deprecated && <DeprecatedBadge />}
                    <span className="ml-auto shrink-0 font-mono text-[11.5px] tabular-nums text-text-3">v{s.latest}</span>
                  </span>
                  <span className="w-full truncate text-[12px] text-text-3">{s.description}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </PanelSection>
  );
}
