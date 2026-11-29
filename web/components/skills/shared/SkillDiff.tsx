"use client";

import { useState } from "react";
import { bff, errorText } from "@/lib/client/bff";
import { lineDiff, type DiffLine } from "@/lib/client/lineDiff";
import type { SkillDiffFile } from "@/lib/types";
import { useToast } from "@/components/overlays/Toast";
import { Button } from "@/components/ui/Button";

/** Where each side of a changed file is read in full: its `/file` route at the version before, and at the one after. */
export type DiffUrls = (path: string) => { before: string | null; after: string | null };

/** Unchanged lines kept on each side of a change, so it reads in place. */
const CONTEXT = 2;

type Row = DiffLine | { op: "fold"; count: number };

/** Long runs of unchanged lines fold into one row, keeping a little context next to each change. */
function fold(lines: DiffLine[]): Row[] {
  const rows: Row[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].op !== "same") {
      rows.push(lines[i++]);
      continue;
    }
    let end = i;
    while (end < lines.length && lines[end].op === "same") end++;
    const keepStart = i === 0 ? 0 : CONTEXT;
    const keepEnd = end === lines.length ? 0 : CONTEXT;
    const hidden = end - i - keepStart - keepEnd;
    if (hidden > 1) {
      rows.push(...lines.slice(i, i + keepStart), { op: "fold", count: hidden }, ...lines.slice(end - keepEnd, end));
    } else {
      rows.push(...lines.slice(i, end));
    }
    i = end;
  }
  return rows;
}

// Each line keeps its height when blank, and its +/- gutter is drawn by CSS so copied text stays the file's own.
const LINE = "block min-h-lh whitespace-pre-wrap break-words pr-3 pl-6 -indent-3 no-underline before:inline-block before:w-3";

function Lines({ before, after }: { before?: string; after?: string }) {
  return (
    <div className="max-h-80 overflow-auto py-1.5 font-mono text-[12px] leading-relaxed">
      {fold(lineDiff(before, after)).map((row, i) => {
        if (row.op === "fold") return <span key={i} className={`${LINE} text-text-3`}>{row.count} unchanged lines</span>;
        if (row.op === "add") return <ins key={i} className={`${LINE} bg-lime-wash text-lime-soft before:content-['+']`}>{row.text}</ins>;
        if (row.op === "del") return <del key={i} className={`${LINE} bg-danger-wash text-danger before:content-['-']`}>{row.text}</del>;
        return <span key={i} className={`${LINE} text-output-text`}>{row.text}</span>;
      })}
    </div>
  );
}

/**
 * A file the diff came without, being too big to send with the rest: it says so and loads both sides on request, so
 * nothing is approved unseen.
 */
function OmittedFile({ file, urls }: { file: SkillDiffFile; urls: ReturnType<DiffUrls> }) {
  const toast = useToast();
  const [texts, setTexts] = useState<{ before?: string; after?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const read = (url: string | null) => (url ? bff<{ text: string }>(url).then(({ text }) => text) : Promise.resolve(undefined));

  async function load() {
    setBusy(true);
    try {
      const [before, after] = await Promise.all([
        read(file.change === "added" ? null : urls.before), read(file.change === "removed" ? null : urls.after),
      ]);
      setTexts({ before, after });
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  if (texts) return <Lines {...texts} />;
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
      <span className="text-[12.5px] text-text-3">Too big to show with the other changes.</span>
      <Button size="sm" busy={busy} onClick={load} className="ml-auto">Load {file.path}</Button>
    </div>
  );
}

/** What changed in a skill between two versions, file by file. */
export function SkillDiff({ files, urls }: { files: SkillDiffFile[]; urls: DiffUrls }) {
  if (!files.length) return <p className="text-[12.5px] text-text-3">No changes.</p>;
  return (
    <div className="flex flex-col gap-3">
      {files.map((f) => (
        <section key={f.path} aria-label={`${f.path}, ${f.change}`} className="overflow-hidden rounded-[10px] border border-line bg-output">
          <h3 className="flex h-8 items-center gap-2 border-b border-line px-3 font-mono text-[12px]">
            <span className="truncate">{f.path}</span>
            <span className="ml-auto shrink-0 font-sans text-[11px] text-text-3">{f.change}</span>
          </h3>
          {f.omitted ? <OmittedFile file={f} urls={urls(f.path)} /> : <Lines before={f.before} after={f.after} />}
        </section>
      ))}
    </div>
  );
}
