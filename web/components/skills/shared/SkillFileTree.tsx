import { FileText, Folder } from "lucide-react";
import { fileRows } from "@/lib/client/skillFiles";
import type { SkillDiffFile } from "@/lib/skills";

const MARK_CLASS: Record<SkillDiffFile["change"], string> = { added: "bg-lime", changed: "bg-amber", removed: "bg-danger" };

/** A read-only tree of a skill's files. `marks` names how each file changed, for a review against another version. */
export function SkillFileTree({ paths, selected, onSelect, marks }: {
  paths: string[]; selected: string; onSelect: (path: string) => void; marks?: Record<string, SkillDiffFile["change"]>;
}) {
  return (
    <ul aria-label="Files" className="flex flex-col">
      {fileRows(paths).map((row) => {
        const indent = { paddingLeft: 8 + row.depth * 14 };
        if (row.kind === "folder") {
          return (
            <li key={row.path} style={indent} className="flex h-7 items-center gap-1.5 text-[12.5px] text-text-3">
              <Folder aria-hidden="true" size={13} className="shrink-0" />
              <span className="truncate">{row.name}</span>
            </li>
          );
        }
        const mark = marks?.[row.path];
        const current = row.path === selected;
        return (
          <li key={row.path}>
            <button
              onClick={() => onSelect(row.path)} aria-current={current || undefined} aria-label={mark ? `${row.name}, ${mark}` : row.name}
              style={indent}
              className={`flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left font-mono text-[12px] transition-colors ${
                current ? "bg-surface-3 text-text" : "text-text-2 hover:bg-surface-2 hover:text-text"
              }`}
            >
              <FileText aria-hidden="true" size={13} className="shrink-0 text-text-3" />
              <span className="truncate">{row.name}</span>
              {mark && <span aria-hidden="true" title={mark} className={`ml-auto size-1.5 shrink-0 rounded-full ${MARK_CLASS[mark]}`} />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
