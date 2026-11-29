"use client";

import { useState } from "react";
import { treeRows } from "@/lib/client/skillTree";
import { isMarkdown, splitFrontmatter } from "@/lib/client/skills";
import type { SkillDiffFile } from "@/lib/types";
import { MessageText } from "@/components/chat/MessageText";
import { useRoomData } from "@/components/rooms/useRoomData";
import { PanelLoading } from "@/components/ui/PanelLoading";
import { SkillDiff, type DiffUrls } from "./shared/SkillDiff";
import { FileTree } from "./FileTree";

const NO_MEMBERS: never[] = [];

/**
 * A skill's file tree beside the picked file, SKILL.md first; on a phone the tree sits above. With `diff`, the files
 * that changed against another version are marked in the tree and show as their diff.
 */
export function SkillFiles({ paths, fileUrl, diff }: {
  paths: string[]; fileUrl: (path: string) => string; diff?: { files: SkillDiffFile[]; urls: DiffUrls };
}) {
  const [picked, setPicked] = useState("SKILL.md");
  const path = paths.includes(picked) ? picked : paths[0];
  const change = diff?.files.find((f) => f.path === path);
  const marks = diff && Object.fromEntries(diff.files.map((f) => [f.path, f.change]));
  return (
    <div className="grid overflow-hidden rounded-xl border border-line-strong sm:grid-cols-[200px_minmax(0,1fr)]">
      <nav aria-label="Files" className="border-b border-line p-1.5 sm:border-b-0 sm:border-r">
        <FileTree rows={treeRows(paths)} selected={path ?? ""} onSelect={setPicked} marks={marks} />
      </nav>
      <div className="min-h-[280px] min-w-0 p-4">
        {change && diff ? <SkillDiff files={[change]} urls={diff.urls} /> : path && <FilePreview key={path} path={path} url={fileUrl(path)} />}
      </div>
    </div>
  );
}

/** Markdown reads as it will to a person; anything else is shown as the code it is. */
function FilePreview({ path, url }: { path: string; url: string }) {
  const { data, failed, reload } = useRoomData<{ text: string }>(url);
  if (!data) return <div aria-busy={!failed} aria-label={`Loading ${path}`}><PanelLoading failed={failed} onRetry={reload} rows={2} /></div>;
  if (!isMarkdown(path)) {
    return <pre aria-label={`Contents of ${path}`} className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[1.6] text-text-2">{data.text}</pre>;
  }
  const { front, body } = splitFrontmatter(data.text);
  return (
    <div aria-label={`Contents of ${path}`} role="document" className="flex flex-col gap-3">
      {front && <pre className="whitespace-pre-wrap break-words rounded-lg bg-surface-2 px-3 py-2 font-mono text-[12px] leading-[1.6] text-text-3">{front}</pre>}
      <div className="space-y-3 break-words text-[14px] leading-[1.65] text-text-body">
        <MessageText rich text={body} members={NO_MEMBERS} />
      </div>
    </div>
  );
}
