import type { ReactNode } from "react";
import { FileText, Folder } from "lucide-react";
import type { TreeRow } from "@/lib/client/skillTree";
import type { SkillDiffFile } from "@/lib/types";

const MARK_CLASS: Record<SkillDiffFile["change"], string> = { added: "bg-lime", changed: "bg-amber", removed: "bg-danger" };

/**
 * A skill's files as an indented list. Files are picked with a tap; folders only when `pickFolders` (the editor, where
 * a picked folder is where a new file goes). `actions` draws a row's own buttons, shown on hover or focus. `marks`
 * names how each file changed, for a review against another version.
 */
export function FileTree({ rows, selected, onSelect, pickFolders = false, actions, marks }: {
  rows: TreeRow[]; selected: string; onSelect: (path: string) => void; pickFolders?: boolean; actions?: (row: TreeRow) => ReactNode;
  marks?: Record<string, SkillDiffFile["change"]>;
}) {
  return (
    <ul className="flex flex-col">
      {rows.map((row) => {
        const Icon = row.folder ? Folder : FileText;
        const current = row.path === selected;
        const mark = marks?.[row.path];
        const body = (
          <>
            <Icon aria-hidden="true" size={14} className="shrink-0 text-text-3" />
            <span className="truncate">{row.name}</span>
            {mark && <span aria-hidden="true" title={mark} className={`ml-auto mr-1 size-1.5 shrink-0 rounded-full ${MARK_CLASS[mark]}`} />}
          </>
        );
        const pad = { paddingLeft: 8 + row.depth * 14 };
        return (
          <li key={row.path} className={`group flex items-center gap-0.5 rounded-lg pr-1 transition-colors ${current ? "bg-surface-3" : "hover:bg-surface-2"}`}>
            {row.folder && !pickFolders
              ? <span style={pad} className="flex h-8 min-w-0 flex-1 items-center gap-2 font-mono text-[12.5px] text-text-3">{body}</span>
              : (
                <button
                  type="button" style={pad} aria-current={current || undefined} aria-label={mark ? `${row.name}, ${mark}` : undefined}
                  onClick={() => onSelect(row.path)}
                  className={`flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg text-left font-mono text-[12.5px] transition-colors focus-visible:outline-offset-[-2px] ${current ? "text-text" : "text-text-2 hover:text-text"}`}
                >
                  {body}
                </button>
              )}
            {actions?.(row)}
          </li>
        );
      })}
    </ul>
  );
}
