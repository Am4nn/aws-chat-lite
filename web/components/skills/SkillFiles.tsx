"use client";

import { useState } from "react";
import { fileSize } from "@/lib/client/format";
import { treeRows } from "@/lib/client/skillTree";
import { isMarkdown, isText, splitFrontmatter } from "@/lib/client/skills";
import type { SkillFile } from "@/lib/types";
import { MessageText } from "@/components/chat/MessageText";
import { Bar } from "@/components/ui/Skeleton";
import { useRoomData } from "@/components/rooms/useRoomData";
import { FileTree } from "./FileTree";

const NO_MEMBERS: never[] = [];

/** A skill's file tree beside a preview of the picked file, SKILL.md first. On a phone the tree sits above. */
export function SkillFiles({ files, fileUrl }: { files: SkillFile[]; fileUrl: (path: string) => string }) {
  const [picked, setPicked] = useState("SKILL.md");
  const file = files.find((f) => f.path === picked) ?? files[0];
  return (
    <div className="grid overflow-hidden rounded-xl border border-line-strong sm:grid-cols-[200px_minmax(0,1fr)]">
      <nav aria-label="Files" className="border-b border-line p-1.5 sm:border-b-0 sm:border-r">
        <FileTree rows={treeRows(files.map((f) => f.path))} selected={file?.path ?? ""} onSelect={setPicked} />
      </nav>
      <div className="min-h-[280px] min-w-0 p-4">
        {file && (isText(file.type)
          ? <FilePreview key={file.path} path={file.path} url={fileUrl(file.path)} />
          : <p className="text-[12.5px] text-text-3">Not a text file · {fileSize(file.size)}</p>)}
      </div>
    </div>
  );
}

/** Markdown reads as it will to a person; anything else is shown as the code it is. */
function FilePreview({ path, url }: { path: string; url: string }) {
  const { data } = useRoomData<{ text: string }>(url);
  if (!data) {
    return (
      <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-2 motion-safe:animate-pulse">
        <Bar className="h-3.5 w-2/3" />
        <Bar className="h-3.5 w-1/2" />
      </div>
    );
  }
  if (!isMarkdown(path)) return <pre className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[1.6] text-text-2">{data.text}</pre>;
  const { front, body } = splitFrontmatter(data.text);
  return (
    <div className="flex flex-col gap-3">
      {front && <pre className="whitespace-pre-wrap break-words rounded-lg bg-surface-2 px-3 py-2 font-mono text-[12px] leading-[1.6] text-text-3">{front}</pre>}
      <div className="space-y-3 break-words text-[14px] leading-[1.65] text-text-body">
        <MessageText rich text={body} members={NO_MEMBERS} />
      </div>
    </div>
  );
}
