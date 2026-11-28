import type { ReactNode } from "react";
import { FileText, Folder } from "lucide-react";
import type { TreeRow } from "@/lib/client/skillTree";

/**
 * A skill's files as an indented list. Files are picked with a tap; folders only when `pickFolders` (the editor, where
 * a picked folder is where a new file goes). `actions` draws a row's own buttons, shown on hover or focus.
 */
export function FileTree({ rows, selected, onSelect, pickFolders = false, actions }: {
  rows: TreeRow[]; selected: string; onSelect: (path: string) => void; pickFolders?: boolean; actions?: (row: TreeRow) => ReactNode;
}) {
  return (
    <ul className="flex flex-col">
      {rows.map((row) => {
        const Icon = row.folder ? Folder : FileText;
        const current = row.path === selected;
        const body = (
          <>
            <Icon aria-hidden="true" size={14} className="shrink-0 text-text-3" />
            <span className="truncate">{row.name}</span>
          </>
        );
        const pad = { paddingLeft: 8 + row.depth * 14 };
        return (
          <li key={row.path} className={`group flex items-center gap-0.5 rounded-lg pr-1 transition-colors ${current ? "bg-surface-3" : "hover:bg-surface-2"}`}>
            {row.folder && !pickFolders
              ? <span style={pad} className="flex h-8 min-w-0 flex-1 items-center gap-2 font-mono text-[12.5px] text-text-3">{body}</span>
              : (
                <button
                  type="button" style={pad} aria-current={current || undefined} onClick={() => onSelect(row.path)}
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
